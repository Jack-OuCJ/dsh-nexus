import { isDeepStrictEqual } from 'node:util'
import { assistantTimeout, wire } from './wire.js'

const nonempty = value => typeof value === 'string' && value.trim().length > 0
const failure = code => Object.assign(new Error(`agy: ${code}`), { code })
const terminal = new Set(['completed', 'failed', 'cancelled', 'canceled', 'error'])

// ACP titles and descriptions are free text. Only accept operations whose
// complete arguments can be reviewed; decline mixed or opaque payloads.
function reviewable({ title, kind, rawInput: input, content }) {
  if (content !== undefined || !input || typeof input !== 'object' || Array.isArray(input)) return false
  if (title === 'Write file' && (kind === undefined || kind === 'edit')) {
    return Object.keys(input).length === 2 && nonempty(input.path) && typeof input.content === 'string'
  }
  if (title === 'Run command' && kind === 'execute') {
    return Object.keys(input).every(key => ['command', 'args'].includes(key)) && nonempty(input.command) &&
      (input.args === undefined || (Array.isArray(input.args) && input.args.every(arg => typeof arg === 'string')))
  }
  return false
}

function rpcError({ code, message }) {
  if (!Number.isInteger(code) || typeof message !== 'string') return failure('protocol')
  if (code === -32601) return failure('unsupported')
  if (code === -32000 || /auth_required|authentication required|not logged in|invalid_grant/i.test(message)) return failure('login')
  if (code === -32002 || /session (?:not found|expired)/i.test(message)) return failure('history')
  if (/session (?:is )?(?:active|busy|already in use)/i.test(message)) return failure('busy')
  if (code === -32602 || /(?:model|thought_level).*(?:unsupported|unavailable|invalid)/i.test(message)) return failure('rejected')
  return failure('unknown')
}

function configuration({ configOptions = [], models: native }) {
  if (!Array.isArray(configOptions)) throw failure('protocol')
  function select(id) {
    const entry = configOptions.find(o => o?.id === id && o.type === 'select')
    if (!entry) return { options: [] }
    if (!Array.isArray(entry.options)) throw failure('protocol')
    const options = entry.options.flatMap(o => o?.options ?? o)
    if (options.some(o => !nonempty(o?.value))) throw failure('protocol')
    return { current: entry.currentValue, options }
  }
  const model = select('model'), level = select('thought_level')
  const legacy = !model.options.length && native != null
  if (legacy) {
    if (!Array.isArray(native.availableModels)) throw failure('protocol')
    model.current = native.currentModelId
    model.options = native.availableModels.map(item => {
      const value = typeof item === 'string' ? item : item?.modelId ?? item?.id
      if (!nonempty(value)) throw failure('protocol')
      return { value, name: item.name ?? item.displayName }
    })
  }
  const efforts = level.options.map(o => o.value)
  const models = model.options.map(({ value: id, name }) => ({
    id, name: nonempty(name) ? name : id,
    // A thought_level option belongs to the current model, not every model.
    ...(id === model.current && efforts.length && { efforts }),
  }))
  return { models, model: model.current, effort: level.current, legacy }
}

export async function connect({ open, cwd, emit, signal }) {
  if (signal?.aborted) throw failure('unknown')
  let next = 0, pending, capabilities, sessionId, selection, replayed = false
  const child = open(['acp'])
  const { send, close } = wire(child.then ? await child : child, {
    signal,
    onMessage({ jsonrpc, method, id, result, error, params }) {
      if (jsonrpc !== '2.0') throw failure('protocol')
      if (method && id != null) {
        if (!nonempty(id) && !Number.isSafeInteger(id)) throw failure('protocol')
        if (pending?.requests?.has(id)) throw failure('protocol')
        if (method === 'session/request_permission') return permission(id, params)
        send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unsupported client method' } })
        if (pending?.requests && params?.sessionId === sessionId) {
          emit({ type: 'tool', text: `agy: declined unsupported client method ${method}` })
        }
        return
      }
      if (method === 'session/update' && sessionId && params?.sessionId === sessionId) {
        if (pending?.method === 'session/prompt') return update(params.update)
        if (pending?.method === 'session/load') {
          const { sessionUpdate, content, toolCallId } = params.update
          if (['user_message_chunk', 'agent_message_chunk'].includes(sessionUpdate) && nonempty(content?.text)) replayed = true
          if (sessionUpdate === 'tool_call' && nonempty(toolCallId)) replayed = true
        }
      }
      if (method || !pending || pending.id !== id) return
      const call = pending
      pending = undefined
      clearTimeout(call.timer)
      if (error) call.reject(rpcError(error))
      else if (!result || typeof result !== 'object' || Array.isArray(result)) call.reject(failure('protocol'))
      else call.resolve(result)
    },
    onClose(error) {
      clearTimeout(pending?.timer)
      pending?.reject(error)
      pending = undefined
    },
  })

  function request(method, params) {
    if (pending) throw failure('busy')
    const id = ++next
    if (!send({ jsonrpc: '2.0', id, method, params })) throw failure('unknown')
    pending = { ...Promise.withResolvers(), id, method }
    if (method === 'session/prompt') {
      pending.requests = new Map()
      pending.finishedCalls = new Set()
    } else pending.timer = setTimeout(() => close(assistantTimeout()), 30_000)
    return pending.promise
  }

  try {
    const init = await request('initialize', { protocolVersion: 1, clientCapabilities: {} })
    if (init.protocolVersion !== 1) throw failure('unsupported')
    capabilities = init.agentCapabilities ?? {}
  } catch (error) {
    close()
    throw error
  }

  async function catalog({ forModel } = {}) {
    // ACP v1 exposes the catalog on sessions, not initialize. Never probe by
    // loading someone else's history or by sending a prompt.
    const result = await request('session/new', { cwd, mcpServers: [] })
    if (!nonempty(result.sessionId)) throw failure('protocol')
    if (capabilities.sessionCapabilities?.close) await request('session/close', { sessionId: result.sessionId })
    checkSession(result, result.sessionId)
    const { models, model, effort } = configuration(result)
    // Only a fresh session for this exact model can supply its default. The
    // resumed session's currentValue may be a previous explicit override.
    if (forModel && forModel === model && models.find(m => m.id === model)?.efforts?.includes(effort)) {
      return { models, defaultEffort: effort }
    }
    return { models }
  }

  function checkSession(info, expected = sessionId) {
    if ((info.sessionId != null && info.sessionId !== expected) || (info.cwd != null && info.cwd !== cwd)) throw failure('history')
    const status = info.status?.type ?? info.status
    if (status === 'active' || status === 'busy' || status === 'running') throw failure('busy')
    if (status != null && status !== 'idle') throw failure('unknown')
  }

  async function checkListing() {
    const seen = new Set()
    let cursor
    do {
      if (seen.has(cursor)) throw failure('protocol')
      seen.add(cursor)
      const page = await request('session/list', { cwd, cursor })
      if (!Array.isArray(page.sessions)) throw failure('protocol')
      const match = page.sessions.find(s => s?.sessionId === sessionId)
      if (match) {
        if (match.cwd !== cwd) throw failure('history')
        return checkSession(match)
      }
      cursor = page.nextCursor
      if (cursor != null && !nonempty(cursor)) throw failure('protocol')
    } while (cursor)
    throw failure('history')
  }

  async function restore() {
    const caps = capabilities.sessionCapabilities
    if (!caps?.resume && !capabilities.loadSession) throw failure('unsupported')
    if (caps?.list) await checkListing()
    const params = { sessionId, cwd, mcpServers: [] }
    let result
    if (caps?.resume) {
      try { result = await request('session/resume', params) }
      catch (error) {
        if (error.code !== 'unsupported' || !capabilities.loadSession) throw error
      }
    }
    if (!result) {
      result = await request('session/load', params)
      if (!replayed) throw failure('history')
    }
    if (!caps?.list && result.cwd !== cwd) throw failure('history')
    return result
  }

  async function start({ nativeId, model, effort } = {}) {
    if (sessionId || pending) throw failure('busy')
    if (!nonempty(cwd) || (nativeId !== undefined && !nonempty(nativeId))) throw failure('history')
    sessionId = nativeId
    const result = nativeId ? await restore() : await request('session/new', { cwd, mcpServers: [] })
    sessionId ??= result.sessionId
    if (!nonempty(sessionId)) throw failure('protocol')
    checkSession(result)
    async function change(method, params) {
      try { return await request(method, params) }
      catch (error) {
        if (error.code !== 'unsupported') throw error
        throw failure(nativeId ? 'new-session' : 'rejected')
      }
    }
    let state = configuration(result)
    if (model && model !== state.model) {
      if (!state.models.some(m => m.id === model)) throw failure('rejected')
      if (state.legacy) {
        // set_model acknowledges the exact advertised ID with an empty result.
        const ack = await change('session/set_model', { sessionId, modelId: model })
        state = configuration(ack)
        state.model ??= model
      } else {
        state = configuration(await change('session/set_config_option', { sessionId, configId: 'model', value: model }))
      }
    }
    if (effort && effort !== state.effort) {
      if (!state.models.find(m => m.id === model)?.efforts?.includes(effort)) throw failure('rejected')
      state = configuration(await change('session/set_config_option', { sessionId, configId: 'thought_level', value: effort }))
    }
    if ((model && model !== state.model) || (effort && effort !== state.effort)) throw failure('rejected')
    selection = { ...(state.model && { model: state.model }), ...(state.effort && { effort: state.effort }) }
    return { nativeId: sessionId, ...selection }
  }

  function permission(id, params) {
    const owner = pending
    const { toolCall, options } = params ?? {}
    const once = kind => {
      if (!Array.isArray(options)) return
      const matches = options.filter(o => o?.kind === kind)
      if (matches.length !== 1) return
      const { optionId } = matches[0]
      if (options.filter(o => o?.optionId === optionId).length === 1) return optionId
    }
    const yes = once('allow_once'), no = once('reject_once')
    const reply = optionId => {
      const outcome = nonempty(optionId) ? { outcome: 'selected', optionId } : { outcome: 'cancelled' }
      send({ jsonrpc: '2.0', id, result: { outcome } })
    }
    if (!owner?.requests || owner.stopping || params?.sessionId !== sessionId) return reply()
    if (terminal.has(toolCall?.status)) invalidate(toolCall.toolCallId, true)
    if (owner.finishedCalls.has(toolCall?.toolCallId)) return reply()
    if (!nonempty(yes) || !nonempty(toolCall?.toolCallId) || !reviewable(toolCall)) {
      emit({ type: 'tool', text: 'agy: declined unverifiable or non-single-use permission' })
      return reply()
    }
    function answer(allow) {
      if (pending !== owner || owner.requests.get(id)?.answer !== answer) return
      owner.requests.delete(id)
      reply(allow === true ? yes : no)
    }
    owner.requests.set(id, { toolCallId: toolCall.toolCallId, rawInput: toolCall.rawInput, answer })
    emit({ type: 'approval', text: `${cwd}\n${JSON.stringify(toolCall)}`, answer })
  }

  function invalidate(toolCallId, finished, rawInput) {
    if (finished) pending.finishedCalls.add(toolCallId)
    for (const [id, request] of pending.requests) {
      if (request.toolCallId !== toolCallId) continue
      if (!finished && (rawInput === undefined || isDeepStrictEqual(rawInput, request.rawInput))) continue
      pending.requests.delete(id)
      emit({ type: 'revoked', answer: request.answer })
      if (!finished) send({ jsonrpc: '2.0', id, result: { outcome: { outcome: 'cancelled' } } })
    }
  }

  function update({ sessionUpdate, content, toolCallId, title, status, rawInput, rawOutput, configOptions }) {
    if (sessionUpdate === 'config_option_update') {
      const { model, effort } = configuration({ configOptions })
      if ((model && model !== selection.model) || (effort && effort !== selection.effort)) {
        pending.rerouted = true
        emit({ type: 'tool', text: `agy: unexpected selection ${model ?? ''} ${effort ?? ''}; interrupt requested` })
        return interrupt()
      }
    } else if (sessionUpdate === 'agent_message_chunk' && content?.type === 'text' && typeof content.text === 'string') {
      emit({ type: 'text', text: content.text })
    } else if (sessionUpdate === 'tool_call' || sessionUpdate === 'tool_call_update') {
      invalidate(toolCallId, terminal.has(status), rawInput)
      const parts = [toolCallId, title, status, JSON.stringify(rawInput), JSON.stringify(rawOutput)]
      for (const item of content ?? []) {
        if (item.type === 'content') parts.push(item.content?.text)
        if (item.type === 'diff') parts.push(`${item.path}\n---\n${item.oldText ?? ''}\n+++\n${item.newText}`)
      }
      emit({ type: 'tool', text: parts.filter(Boolean).join('\n') })
    }
  }

  async function turn({ text, model, effort }) {
    if (!selection) throw failure('history')
    if ((model && model !== selection.model) || (effort && effort !== selection.effort)) throw failure('rejected')
    const prompt = request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
    const owner = pending
    const result = await prompt.catch(error => {
      if (error.code !== 'rejected') close()
      throw error
    })
    const total = result.usage?.totalTokens ?? result.usage?.total_tokens
    if (Number.isFinite(total)) emit({ type: 'usage', text: `agy: ${total} tokens` })
    const stopped = ['cancelled', 'canceled'].includes(result.stopReason)
    const failed = ['refusal', 'max_tokens', 'max_turn_requests'].includes(result.stopReason)
    if ((!stopped && !failed && result.stopReason !== 'end_turn') || result.error) {
      close()
      throw failure('unknown')
    }
    if (owner.rerouted) {
      close()
      throw failure('rejected')
    }
    return { status: stopped ? 'stopped' : failed ? 'failed' : 'completed', ...selection }
  }

  async function interrupt() {
    if (!pending?.requests || pending.stopping) return
    pending.stopping = true
    pending.timer = setTimeout(() => close(), 10_000)
    for (const id of pending.requests.keys()) {
      send({ jsonrpc: '2.0', id, result: { outcome: { outcome: 'cancelled' } } })
    }
    pending.requests.clear()
    send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })
  }

  return { catalog, start, turn, interrupt, close }
}
