import { randomUUID } from 'node:crypto'
import { assistantTimeout, wire } from './wire.js'

const flags = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  '--include-partial-messages', '--permission-mode', 'default', '--permission-prompt-tool', 'stdio']
const nonempty = value => typeof value === 'string' && value.trim().length > 0
const record = value => value && typeof value === 'object' && !Array.isArray(value)
const modelID = value => typeof value === 'string' && /^[a-zA-Z0-9][\w.:/@+-]{0,199}(?:\[1m\])?$/.test(value)
const level = value => typeof value === 'string' && /^[a-zA-Z0-9][\w-]{0,31}$/.test(value)

function modelList(reply, optional = false) {
  if (optional && record(reply) && reply.models === undefined) return []
  if (!record(reply) || !Array.isArray(reply.models)) throw failure('protocol')
  const models = new Map()
  for (const row of reply.models) {
    // Prefer the resolved ID, not aliases such as "default" which cannot be checked verbatim.
    const id = row?.resolvedModel ?? row?.value
    const efforts = row?.supportedEffortLevels ?? []
    if (!modelID(id) || !Array.isArray(efforts) || !efforts.every(level)) throw failure('protocol')
    if (id === 'default') continue
    const name = nonempty(row.displayName) ? row.displayName : id
    models.set(id, { id, name, ...(efforts.length && { efforts }) })
  }
  return [...models.values()]
}

function approvable(tool, input) {
  if (!record(input)) return false
  switch (tool) {
    case 'Bash': return nonempty(input.command)
    case 'Read': return nonempty(input.file_path)
    case 'Write': return nonempty(input.file_path) && typeof input.content === 'string'
    case 'Edit': return nonempty(input.file_path) && typeof input.old_string === 'string' && typeof input.new_string === 'string'
    case 'Glob': case 'Grep': return nonempty(input.pattern)
    case 'WebFetch': return nonempty(input.url) && nonempty(input.prompt)
    case 'WebSearch': return nonempty(input.query)
    default: return typeof tool === 'string' && /^mcp__[\w-]+__[\w-]+$/.test(tool)
  }
}

function failure(code) {
  return Object.assign(new Error(`Claude Code: ${code}`), { code })
}

function remoteError(frame, fallback = 'unknown') {
  const reason = JSON.stringify([frame.error, frame.errors, frame.result])
  if (/no conversation found/i.test(reason)) return failure('history')
  if (/session.*already in use/i.test(reason)) return failure('busy')
  if (frame.api_error_status === 401 || /not logged in|authentication_error|failed to authenticate/i.test(reason)) return failure('login')
  if (frame.api_error_status === 404 || /issue with the selected model/i.test(reason)) return failure('rejected')
  return failure(fallback)
}

// `auth status` prints a JSON document (not necessarily one line) and exits 1 when logged out.
function probe(open, args, signal) {
  if (signal?.aborted) throw failure('unknown')
  const child = open(args)
  return new Promise((resolve, reject) => {
    const cancel = () => { reject(child.startupError ?? failure('unknown')); child.kill('SIGKILL') }
    const timer = setTimeout(() => { reject(assistantTimeout()); child.kill('SIGKILL') }, 15_000)
    let out = ''
    child.once('close', code => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      if (child.startupError) reject(child.startupError)
      else if (code === 0 || (code === 1 && args[0] === 'auth')) resolve(out.trim())
      else reject(failure('unknown'))
    })
    child.on('error', cancel)
    child.stdin.on('error', cancel).end()
    child.stderr.on('error', cancel).resume()
    child.stdout.on('error', cancel).setEncoding('utf8').on('data', chunk => {
      if (out.length + chunk.length > 64 * 1024) cancel()
      else out += chunk
    })
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
  })
}

export async function connect({ open, cwd, emit, signal }) {
  const version = await probe(open, ['--version'], signal)
  if (!/^2\.1\.\d+(?:-[\w.-]+)? \(Claude Code\)$/.test(version)) throw failure('unsupported')
  const auth = await probe(open, ['auth', 'status'], signal)
  let loggedIn
  try { loggedIn = JSON.parse(auth)?.loggedIn } catch { throw failure('unknown') }
  if (loggedIn !== true) throw failure(loggedIn === false ? 'login' : 'unknown')

  let stream, pending, closed, current, sessionId, selection, init
  function close(error) {
    closed = true
    stream?.close(error)
  }

  function control(request) {
    const request_id = randomUUID()
    if (!stream.send({ type: 'control_request', request_id, request })) throw failure('unknown')
    pending = { ...Promise.withResolvers(), id: request_id, subtype: request.subtype, timer: setTimeout(() => close(assistantTimeout()), 30_000) }
    return pending.promise
  }

  function approval({ request_id, request, session_id }) {
    const owner = current
    if (!nonempty(request_id) || owner?.requests.has(request_id)) return close(failure('protocol'))
    const { subtype, tool_name, tool_use_id, input } = request ?? {}
    if (subtype !== 'can_use_tool' || !nonempty(tool_use_id)) {
      stream.send({ type: 'control_response', response: { subtype: 'error', request_id, error: 'Unsupported request' } })
      if (owner) emit({ type: 'tool', text: 'Claude Code: declined unsupported request' })
      return
    }
    const valid = owner?.initialized && !owner.stopping && (session_id === undefined || session_id === sessionId) &&
      !owner.tools.has(tool_use_id) && approvable(tool_name, input)
    function answer(allow) {
      if (closed || owner !== current || (valid && owner.requests.get(request_id)?.answer !== answer)) return
      if (valid) owner.requests.delete(request_id)
      // Reply to the RPC, not the tool ID. Never echo permission_suggestions/updatedPermissions.
      const response = valid && allow === true
        ? { behavior: 'allow', toolUseID: tool_use_id, updatedInput: input, decisionClassification: 'user_temporary' }
        : { behavior: 'deny', toolUseID: tool_use_id, message: 'Rejected', decisionClassification: 'user_reject' }
      stream.send({ type: 'control_response', response: { subtype: 'success', request_id, response } })
    }
    if (!valid) {
      answer(false)
      if (owner) emit({ type: 'tool', text: 'Claude Code: declined unsupported or unverifiable operation' })
      return
    }
    owner.tools.add(tool_use_id)
    owner.requests.set(request_id, { answer, tool_use_id })
    emit({ type: 'approval', text: `${cwd}\n${tool_name} ${JSON.stringify(input)}`, answer })
  }

  function writeText(text) {
    if (typeof text !== 'string' || !text) return
    current.textSeen = true
    emit({ type: 'text', text })
  }

  function onMessage(frame) {
    const { type, response, session_id, event, message } = frame
    if (type === 'control_request') return approval(frame)
    if (type === 'result' && !current) return close(remoteError(frame))
    if (sessionId && session_id !== undefined && session_id !== sessionId) return close(failure('history'))
    if (type === 'control_cancel_request') {
      const answer = current?.requests.get(frame.request_id)?.answer
      if (answer && current.requests.delete(frame.request_id)) emit({ type: 'revoked', answer })
      return
    }
    if (type === 'control_response') {
      if (!pending || pending.id !== response?.request_id) return
      clearTimeout(pending.timer)
      if (response.subtype === 'success') pending.resolve(response.response)
      else if (pending.subtype === 'list_models') {
        // Only an explicit lack of protocol support permits remote default/manual IDs.
        const unsupported = response.subtype === 'error' && typeof response.error === 'string' &&
          /^(?:unknown|unsupported) (?:control )?request(?: type)?:? list_models\.?$/i.test(response.error)
        pending.reject(remoteError(response, unsupported ? 'unsupported' : 'unknown'))
      } else pending.reject(remoteError(response, 'unsupported'))
      pending = null
      return
    }
    if (type === 'system' && frame.subtype === 'init') {
      if (session_id !== sessionId || frame.cwd !== cwd) return close(failure('history'))
      if (selection && frame.model !== selection.model) return close(failure('rejected'))
      if (frame.permissionMode && frame.permissionMode !== 'default') return close(failure('unsupported'))
      init = frame
      if (current) current.initialized = true
      return
    }
    if (type === 'system' && ['model_fallback', 'model_refusal_fallback', 'model_consent_fallback'].includes(frame.subtype) &&
        frame.scope !== 'local') return close(failure('rejected'))
    if (!current || frame.parent_tool_use_id || !['assistant', 'user', 'stream_event', 'result'].includes(type)) return
    if (!current.initialized || session_id !== sessionId) return close(remoteError(frame))
    if (nonempty(frame.uuid)) {
      if (current.seen.has(frame.uuid)) return
      current.seen.add(frame.uuid)
    }
    if (type === 'stream_event') {
      if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
        current.streamed = true
        writeText(event.delta.text)
      }
    } else if (type === 'assistant' || type === 'user') {
      if (type === 'assistant' && message?.model && message.model !== selection.model) return close(failure('rejected'))
      if (!Array.isArray(message?.content)) return
      for (const block of message.content) {
        if (block.type === 'tool_use') emit({ type: 'tool', text: `${block.name}: ${JSON.stringify(block.input)}` })
        if (block.type === 'tool_result') {
          current.tools.add(block.tool_use_id)
          for (const [id, request] of current.requests) {
            if (request.tool_use_id !== block.tool_use_id) continue
            current.requests.delete(id)
            emit({ type: 'revoked', answer: request.answer })
          }
          const output = typeof block.content === 'string' ? block.content : JSON.stringify(block.content)
          emit({ type: 'tool', text: `${block.tool_use_id}${block.is_error ? ' error' : ''}: ${output}` })
        }
        if (block.type === 'text' && type === 'assistant' && !current.streamed) writeText(block.text)
      }
      if (type === 'assistant') current.streamed = false
      if (frame.tool_use_result?.structuredPatch) emit({ type: 'tool', text: JSON.stringify(frame.tool_use_result.structuredPatch) })
    } else if (type === 'result') {
      if (current.stopping && frame.is_error === true && (frame.stop_reason === 'interrupted' ||
          frame.errors?.some(reason => /^\[?Request interrupted by user\]?[.!]?$/i.test(reason)))) {
        return current.resolve({ status: 'stopped', ...selection })
      }
      if (frame.is_error === true && ['error_during_execution', 'error_max_turns', 'error_max_budget_usd',
        'error_max_structured_output_retries'].includes(frame.subtype)) {
        return current.resolve({ status: 'failed', ...selection })
      }
      if (frame.subtype !== 'success' || frame.is_error !== false) return close(remoteError(frame))
      if (!current.textSeen) writeText(frame.result)
      const usage = frame.usage
      if (Number.isFinite(usage?.input_tokens) && Number.isFinite(usage.output_tokens)) {
        emit({ type: 'usage', text: `Claude Code: ${usage.input_tokens} input, ${usage.output_tokens} output tokens` })
      }
      current.resolve({ status: 'completed', ...selection })
    }
  }

  async function initialize(args) {
    if (closed || signal?.aborted) throw failure('unknown')
    if (stream) throw failure('busy')
    stream = wire(open([...flags, ...args]), {
      signal, onMessage,
      onClose(error) {
        closed = true
        clearTimeout(pending?.timer)
        pending?.reject(error)
        current?.reject(error)
      },
    })
    const info = await control({ subtype: 'initialize', promptSuggestions: false })
    let models = modelList(info, true)
    if (!models.length) {
      try { models = modelList(await control({ subtype: 'list_models' })) }
      catch (error) {
        if (error.code !== 'unsupported') throw error
      }
    }
    const context = await control({ subtype: 'get_context_usage', detail: 'summary' })
    if (!nonempty(context?.model)) throw failure('unsupported')
    return { models, context }
  }

  async function catalog() {
    if (stream) throw failure('busy')
    try {
      const { models } = await initialize(['--no-session-persistence', '--strict-mcp-config'])
      return models.length ? { models } : { models, manual: true }
    } finally { close() }
  }

  async function start({ nativeId, model, effort } = {}) {
    if (stream) throw failure('busy')
    if (!cwd || (nativeId !== undefined && (typeof nativeId !== 'string' ||
        !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(nativeId)))) throw failure('history')
    if ((model !== undefined && !modelID(model)) || (effort !== undefined && !level(effort))) throw failure('rejected')
    sessionId = nativeId ?? randomUUID()
    const args = [nativeId ? '--resume' : '--session-id', sessionId]
    if (model) args.push('--model', model)
    if (effort) args.push('--effort', effort)
    try {
      const { models, context } = await initialize(args)
      const chosen = models.find(entry => entry.id === model)
      if ((model && models.length && !chosen) || (effort && !chosen?.efforts?.includes(effort))) throw failure('rejected')
      if (effort && (await control({ subtype: 'get_settings' }))?.applied?.effort !== effort) throw failure('rejected')
      if ((model && model !== context.model) || (init && init.model !== context.model)) throw failure('rejected')
      // An accepted initialize alone isn't evidence that --resume actually loaded messages.
      if (nativeId && (!Array.isArray(context.categories) || !context.categories.some(row =>
        row?.name === 'Messages' && Number.isFinite(row.tokens) && row.tokens > 0))) throw failure('history')
      selection = { model: context.model, ...(effort && { effort }) }
      return { nativeId: sessionId, ...selection }
    } catch (error) {
      close()
      throw error
    }
  }

  // One prompt per process: result has no turn ID, so it cannot safely end a subsequent prompt.
  async function turn({ text, model, effort }) {
    if (closed) throw failure('unknown')
    if (!selection) throw failure('history')
    if (current) throw failure('busy')
    if ((model !== undefined && model !== selection.model) || (effort !== undefined && effort !== selection.effort)) throw failure('rejected')
    current = Promise.withResolvers()
    current.initialized = !!init
    current.seen = new Set()
    current.requests = new Map()
    current.tools = new Set()
    stream.send({ type: 'user', session_id: '', parent_tool_use_id: null, message: { role: 'user', content: text } })
    try { return await current.promise }
    finally {
      clearTimeout(current.deadline)
      current = null
      close()
    }
  }

  async function interrupt() {
    if (!current || current.stopping || closed) return
    current.stopping = true
    current.requests.clear()
    current.deadline = setTimeout(close, 10_000)
    // The control_response acknowledges receipt only. Wait for the turn's own result.
    stream.send({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } })
  }

  return { catalog, start, turn, interrupt, close }
}
