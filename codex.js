import { assistantTimeout, wire } from './wire.js'

const nonempty = value => typeof value === 'string' && value.trim().length > 0
const terminal = new Set(['completed', 'interrupted', 'failed'])

function failure(code) {
  return Object.assign(new Error(`Codex: ${code}`), { code })
}

function rpcError({ code, message }) {
  if (!Number.isInteger(code) || typeof message !== 'string') return failure('protocol')
  if (code === -32601) return failure('unsupported')
  if (/not logged in|unauthenticated|login required|authentication required/i.test(message)) return failure('login')
  if (/thread not found|no rollout found|not found for thread/i.test(message)) return failure('history')
  if (code === -32602 || /(?:model|effort).*(?:unavailable|not available|not supported|invalid)/i.test(message)) return failure('rejected')
  return failure('unknown')
}

function checkThread(thread, cwd, nativeId, reading = false) {
  if (!nonempty(thread?.id) || thread.cwd !== cwd || (nativeId && thread.id !== nativeId)) throw failure('history')
  const state = thread.status?.type
  const last = Array.isArray(thread.turns) && thread.turns.at(-1)
  if (state === 'active' || last?.status === 'inProgress') throw failure('busy')
  // A fresh app-server may not have loaded the persisted thread yet.
  if (state !== 'idle' && !(reading && state === 'notLoaded')) throw failure('unknown')
  if (nativeId && (!terminal.has(last?.status) || !nonempty(last.id))) throw failure('unknown')
  return last?.id
}

export async function connect({ open, cwd, emit, signal }) {
  if (signal?.aborted) throw failure('unknown')
  const pending = new Map()
  let next = 0
  let threadId, selection, current
  const child = open(['app-server'])
  const { send, close } = wire(child.then ? await child : child, {
    signal,
    onMessage({ id, result, error, method, params }) {
      if (method && id != null) return approval(id, method, params)
      if (method) return notify(method, params)
      const call = pending.get(id)
      if (!call) return
      pending.delete(id)
      clearTimeout(call.timer)
      if (error) call.reject(rpcError(error))
      else call.resolve(result)
    },
    onClose(error) {
      for (const call of pending.values()) {
        clearTimeout(call.timer)
        call.reject(error)
      }
      pending.clear()
      current?.done?.reject(error)
    },
  })

  function request(method, params) {
    const id = ++next
    if (!send({ method, id, params })) return Promise.reject(failure('unknown'))
    const call = Promise.withResolvers()
    call.timer = setTimeout(() => close(assistantTimeout()), 30_000)
    pending.set(id, call)
    return call.promise
  }

  try {
    await request('initialize', { clientInfo: { name: 'dsh_nexus', version: '1' }, capabilities: { experimentalApi: false } })
    send({ method: 'initialized' })
    const auth = await request('account/read', { refreshToken: false })
    if (auth?.account === null && auth.requiresOpenaiAuth === true) throw failure('login')
    if (!auth?.account?.type && auth?.requiresOpenaiAuth !== false) throw failure('unknown')
  } catch (error) {
    close()
    throw error
  }

  async function catalog() {
    const models = []
    const seen = new Set()
    let cursor
    do {
      if (seen.has(cursor)) throw failure('protocol')
      seen.add(cursor)
      const page = await request('model/list', { cursor })
      if (!Array.isArray(page?.data)) throw failure('unsupported')
      for (const entry of page.data) {
        if (entry?.hidden) continue
        const id = entry?.model
        const options = entry?.supportedReasoningEfforts ?? []
        if (!nonempty(id) || !Array.isArray(options)) throw failure('protocol')
        const efforts = options.map(option => option?.reasoningEffort)
        if (!efforts.every(nonempty)) throw failure('protocol')
        const name = nonempty(entry.displayName) ? entry.displayName : id
        models.push({ id, name, ...(efforts.length && { efforts }) })
      }
      cursor = page.nextCursor
      if (cursor != null && typeof cursor !== 'string') throw failure('protocol')
    } while (cursor)
    // An empty allowlist is not a protocol without model enumeration.
    if (!models.length) throw failure('rejected')
    return { models }
  }

  async function start({ nativeId, model, effort } = {}) {
    if (threadId || pending.size) throw failure('busy')
    if (!cwd || (nativeId !== undefined && !nativeId)) throw failure('history')
    let previous
    if (nativeId) {
      const read = await request('thread/read', { threadId: nativeId, includeTurns: true })
      previous = checkThread(read?.thread, cwd, nativeId, true)
    }
    const result = await request(nativeId ? 'thread/resume' : 'thread/start', {
      threadId: nativeId, cwd, model, config: effort ? { model_reasoning_effort: effort } : undefined,
    })
    const latest = checkThread(result?.thread, cwd, nativeId)
    if (nativeId && latest !== previous) throw failure('busy')
    if (result.cwd !== cwd) throw failure('history')
    if (!result.model || (model && model !== result.model) || (effort && effort !== result.reasoningEffort)) {
      throw failure('rejected')
    }
    threadId = result.thread.id
    selection = { model: result.model, ...(result.reasoningEffort && { effort: result.reasoningEffort }) }
    return { nativeId: threadId, ...selection }
  }

  async function inspect(nativeId, turnId) {
    if (!nonempty(nativeId) || !nonempty(turnId)) throw failure('unknown')
    const {thread} = await request('thread/read', {threadId:nativeId,includeTurns:true})
    if (checkThread(thread,cwd,nativeId,true) !== turnId) throw failure('unknown')
    const status = thread.turns.at(-1).status
    return status === 'interrupted' ? 'stopped' : status
  }

  async function turn({ text, model, effort, onId }) {
    if (!threadId) throw failure('history')
    if (current) throw failure('busy')
    current = { streamed: new Set(), requests: new Map(), patches: new Map(), finishedItems: new Set() }
    try {
      current.ready = request('turn/start', {
        threadId, input: [{ type: 'text', text, text_elements: [] }], model, effort,
      })
      const result = await current.ready
      if (!result?.turn?.id) throw failure('unknown')
      current.id = result.turn.id
      onId?.(current.id)
      current.done = Promise.withResolvers()
      const status = await current.done.promise
      if (model && model !== selection.model) selection = { model }
      if (effort) selection.effort = effort
      return { status, ...selection }
    } catch (error) {
      if (error.code !== 'rejected') close()
      throw error
    } finally {
      clearTimeout(current.deadline)
      current = null
    }
  }

  async function interrupt() {
    const owner = current
    if (!owner || owner.stopping) return
    owner.stopping = true
    owner.requests.clear()
    await owner.ready
    if (current !== owner) return
    owner.deadline = setTimeout(() => close(), 10_000)
    await request('turn/interrupt', { threadId, turnId: owner.id })
  }

  function approval(id, method, params) {
    const owner = current
    if ((!nonempty(id) && !Number.isSafeInteger(id)) || owner?.requests.has(id)) throw failure('protocol')
    const matches = owner?.id && owner.id === params?.turnId && threadId === params.threadId
    const command = method === 'item/commandExecution/requestApproval'
    const patch = method === 'item/fileChange/requestApproval'
    let text
    if (matches && !owner.stopping && nonempty(params.itemId) && !owner.finishedItems.has(params.itemId)) {
      // The app-server command is a complete command line, not an executable
      // to combine with a second, unreviewed argument or permission payload.
      if (command && params.networkApprovalContext == null && params.additionalPermissions == null &&
          params.args == null && params.argv == null && params.cwd === cwd && nonempty(params.command)) {
        text = `${cwd}\n${params.command}`
      }
      if (patch && params.grantRoot == null) text = owner.patches.get(params.itemId)
    }
    if (!text) {
      if (command || patch) send({ id, result: { decision: 'decline' } })
      else if (method === 'item/permissions/requestApproval') send({ id, result: { permissions: {} } })
      else send({ id, error: { code: -32601, message: 'Unsupported client method' } })
      if (matches) emit({ type: 'tool', text: 'Codex: declined request; cannot verify the full command, file diff or permission scope' })
      return
    }
    function answer(allow) {
      if (current !== owner || owner.requests.get(id)?.answer !== answer) return
      owner.requests.delete(id)
      const valid = !patch || text === owner.patches.get(params.itemId)
      send({ id, result: { decision: allow === true && valid ? 'accept' : 'decline' } })
    }
    owner.requests.set(id, { answer, itemId: params.itemId })
    emit({ type: 'approval', text, answer })
  }

  function notify(method, params) {
    if (!current?.id || params?.threadId !== threadId) return
    if (params.turnId != null && params.turnId !== current.id) return
    if (method === 'serverRequest/resolved') {
      const answer = current.requests.get(params.requestId)?.answer
      if (current.requests.delete(params.requestId)) emit({ type: 'revoked', answer })
      return
    }
    if (method === 'turn/completed') {
      if (params.turn?.id !== current.id) return
      if (!terminal.has(params.turn.status)) current.done.reject(failure('unknown'))
      else if (current.rerouted) current.done.reject(failure('rejected'))
      else if (params.turn.status === 'completed') current.done.resolve('completed')
      else if (params.turn.status === 'interrupted') current.done.resolve('stopped')
      else current.done.reject(failure('rejected'))
      return
    }
    if (params.turnId !== current.id) return
    const { item, itemId, delta, tokenUsage } = params
    if (method === 'model/rerouted') {
      current.rerouted = true
      emit({ type: 'tool', text: `Codex: model rerouted to ${params.toModel}; interrupt requested` })
      interrupt().catch(() => close())
    } else if (method === 'item/agentMessage/delta') {
      current.streamed.add(itemId)
      emit({ type: 'text', text: delta })
    } else if (method === 'turn/diff/updated') {
      emit({ type: 'tool', text: params.diff })
    } else if (method === 'item/started' || method === 'item/completed') {
      if (method === 'item/completed') {
        current.finishedItems.add(item.id)
        for (const [id, request] of current.requests) {
          if (request.itemId !== item.id) continue
          current.requests.delete(id)
          emit({ type: 'revoked', answer: request.answer })
        }
      }
      if (item.type === 'agentMessage' && item.text && !current.streamed.has(item.id)) {
        emit({ type: 'text', text: item.text })
      } else if (item.type === 'commandExecution') {
        emit({ type: 'tool', text: [item.command, item.status, item.aggregatedOutput].filter(Boolean).join('\n') })
      } else if (item.type === 'fileChange') {
        current.patches.delete(item.id)
        const changes = item.changes
        if (Array.isArray(changes) && changes.length && changes.every(change => nonempty(change?.path) &&
            ['add', 'update', 'delete'].includes(change.kind?.type) && nonempty(change.diff))) {
          const text = changes.map(({ path, kind, diff }) => `${JSON.stringify({ path, kind })}\n${diff}`).join('\n')
          if (method === 'item/started') current.patches.set(item.id, `${cwd}\n${text}`)
          emit({ type: 'tool', text: `${item.status}\n${text}` })
        }
      } else if (item.type === 'mcpToolCall') {
        const content = item.result?.content?.map(part => part.text).filter(Boolean) ?? []
        emit({ type: 'tool', text: [`${item.server}/${item.tool}: ${item.status}`, ...content].join('\n') })
      }
    } else if (method === 'thread/tokenUsage/updated' && Number.isFinite(tokenUsage?.last?.totalTokens)) {
      emit({ type: 'usage', text: `Codex: ${tokenUsage.last.totalTokens} tokens` })
    }
  }

  return { catalog, start, turn, interrupt, inspect, close }
}
