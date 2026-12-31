#!/usr/bin/env node
// Synthetic ACP peer. Only test data in the selected working directory is used.
import { randomUUID } from 'node:crypto'
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { receipt } from './receipt.mjs'

if (process.argv[2] === '--version') {
  console.log('1.6.2-fixture')
  process.exit(0)
}
if (process.argv[2] !== 'acp') process.exit(process.argv[2] ? 1 : 0)

const cwd = process.cwd()
const mode = process.env.MODE
const send = frame => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...frame }) + '\n')
let initialized = false, sessionId, promptId, history, text
const update = (sessionUpdate, data, sid = sessionId) => send({ method: 'session/update',
  params: { sessionId: sid, update: { sessionUpdate, ...data } } })
const chunk = (text, sid) => update('agent_message_chunk', { content: { type: 'text', text } }, sid)
const toolCall = { toolCallId: 'write', title: 'Write file', rawInput: { path: 'approved', content: 'ok\n' } }
const options = [
  { kind: 'allow_always', optionId: 'all', name: 'Always' },
  { kind: 'allow_once', optionId: 'a1', name: 'Once' },
  { kind: 'reject_once', optionId: 'n1', name: 'Reject' },
]
let approving = false
const unsafe = new Map()
function finish(stopReason = 'end_turn') {
  history.status = 'idle'
  writeFileSync(`agy-${sessionId}.json`, JSON.stringify(history))
  send({ id: promptId, result: { stopReason, usage: { totalTokens: 9 } } })
}
const models = [{ value: 'agy-one', name: 'One' }, { value: 'agy-two', name: 'Two' }]
function config(model = 'agy-one', effort = 'low') {
  if (mode === 'legacy') return { models: { currentModelId: model, availableModels: [
    { modelId: 'agy-one', name: 'First' }, 'agy-two',
  ] } }
  if (mode === 'default') return {}
  const configOptions = [{ type: 'select', id: 'model', currentValue: model, options: models }]
  if (model === 'agy-one') configOptions.push({ type: 'select', id: 'thought_level', currentValue: effort,
    options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] })
  return { configOptions }
}

for await (const line of createInterface({ input: process.stdin })) {
  const { jsonrpc, id, method, params, result, error } = JSON.parse(line)
  if (jsonrpc !== '2.0') process.exit(2)
  if (process.env.TRACE) appendFileSync('acp.log', method + '\n')
  const reply = result => send({ id, result })
  const fail = (code, message) => send({ id, error: { code, message } })
  if (!method) {
    if (unsafe.has(id)) {
      if ((error?.code ?? result?.outcome?.outcome) !== unsafe.get(id)) process.exit(5)
      unsafe.delete(id)
      if (!unsafe.size) finish()
      continue
    }
    if (!approving || id !== 7) process.exit(3)
    approving = false
    if (result?.outcome?.outcome === 'cancelled') continue
    if (result?.outcome?.outcome !== 'selected') process.exit(3)
    const { optionId } = result.outcome
    if (optionId === 'a1') appendFileSync('approved', 'ok\n')
    else if (optionId !== 'n1') process.exit(4)
    chunk(optionId)
    finish()
  } else if (method === 'initialize' && params.protocolVersion === 1 && !Object.keys(params.clientCapabilities).length) {
    initialized = true
    const resume = ['load', 'empty'].includes(mode) ? undefined : {}
    reply({ protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { list: {}, resume, close: {} } } })
  } else if (!initialized) fail(-32600, 'Not initialized')
  else if (method === 'session/new' && params.cwd === cwd && params.mcpServers.length === 0) {
    if (mode === 'login') { fail(-32000, 'Authentication required SECRET'); continue }
    if (mode === 'unknown') { fail(-32603, 'Language server failed SECRET'); continue }
    if (mode === 'unsupported') { fail(-32601, 'Unsupported SECRET'); continue }
    if (mode === 'protocol') { fail(-32603, { secret: 'SECRET' }); continue }
    sessionId = randomUUID()
    history = { sessionId, cwd, turns: 0, model: 'agy-one', effort: 'low' }
    reply({ sessionId, ...config() })
  } else if (method === 'session/close' && params.sessionId === sessionId) reply({})
  else if (method === 'session/list' && params.cwd === cwd) {
    const sessions = readdirSync('.').filter(f => /^agy-[a-f0-9-]{36}\.json$/.test(f)).map(file => {
      const { sessionId, cwd, status } = JSON.parse(readFileSync(file, 'utf8'))
      return { sessionId, cwd, status }
    })
    reply(params.cursor === 'last' ? { sessions } : { sessions: [], nextCursor: 'last' })
  } else if (['session/resume', 'session/load'].includes(method) && params.cwd === cwd && params.mcpServers.length === 0) {
    if (!/^[a-f0-9-]{36}$/.test(params.sessionId)) { fail(-32002, 'Session not found'); continue }
    sessionId = params.sessionId
    try { history = JSON.parse(readFileSync(`agy-${sessionId}.json`, 'utf8')) }
    catch { fail(-32002, 'Session not found'); continue }
    if (method === 'session/load') chunk('old message', mode === 'empty' ? 'other' : sessionId)
    else if (['load', 'empty', 'missing-method'].includes(mode)) { fail(-32601, 'Unsupported'); continue }
    else if (mode === 'expired-id') { fail(-32002, 'Session not found'); continue }
    reply({ sessionId: mode === 'swapped' ? 'other' : sessionId, ...config(history.model, history.effort) })
  } else if (params.sessionId !== sessionId || !sessionId) fail(-32002, 'Session not found')
  else if (history.fixed && ['session/set_model', 'session/set_config_option'].includes(method)) fail(-32601, 'Unsupported')
  else if (method === 'session/set_model' && mode === 'legacy' && params.modelId === 'agy-two') {
    history.model = params.modelId
    delete history.effort
    reply({})
  } else if (method === 'session/set_config_option' && mode !== 'legacy') {
    if (mode === 'retired') { fail(-32602, 'Invalid model SECRET'); continue }
    if (params.configId === 'model' && models.some(m => m.value === params.value)) {
      history.model = params.value
      history.effort = params.value === 'agy-one' ? 'low' : undefined
    } else if (params.configId === 'thought_level' && history.model === 'agy-one' && ['high', 'low'].includes(params.value)) {
      history.effort = params.value
    } else { fail(-32602, 'Invalid option'); continue }
    reply(mode === 'fallback' ? config() : config(history.model, history.effort))
  } else if (method === 'session/cancel' && id === undefined && promptId != null) {
    if (text === 'noack') process.exit(0)
    finish(text === 'late' ? 'end_turn' : 'cancelled')
  } else if (method === 'session/prompt' && params.prompt.length === 1 && params.prompt[0].type === 'text') {
    promptId = id
    text = params.prompt[0].text
    history.turns++
    receipt('agy', history.turns, history.model, history.effort)
    history.status = 'active'
    writeFileSync(`agy-${sessionId}.json`, JSON.stringify(history))
    if (text === 'uncertain') {
      chunk('waiting')
      finish('unrecognized')
      continue
    }
    if (text === 'rerouted') {
      update('config_option_update', config('agy-two'))
      continue
    }
    if (['wait', 'drop', 'noack', 'late'].includes(text)) {
      chunk('waiting')
      if (text === 'drop') process.exit(0)
      continue
    }
    if (text === 'approve' || text === 'expired') {
      approving = true
      send({ id: 7, method: 'session/request_permission', params: { sessionId, toolCall, options } })
      if (text === 'expired') {
        update('tool_call_update', { toolCallId: 'write', status: 'cancelled' })
        send({ id: 7, method: 'session/request_permission', params: {
          sessionId, toolCall: { ...toolCall, toolCallId: 'retry' }, options,
        } })
      }
      continue
    }
    if (text === 'unsafe') {
      for (const params of [
        { sessionId, options: [options[0]], toolCall },
        { sessionId: 'other', options, toolCall },
        { sessionId, options, toolCall: {} },
        { sessionId, options, toolCall: { title: 'Write file', toolCallId: 'opaque' } },
        { sessionId, options, toolCall: { ...toolCall, rawInput: { description: 'Write file' } } },
        { sessionId, options, toolCall: { ...toolCall, rawInput: { path: 'a' } } },
        { sessionId, options, toolCall: { ...toolCall, rawInput: { path: 'a', content: ['text'] } } },
        { sessionId, options, toolCall: { ...toolCall, rawInput: { command: 'run' } } },
        { sessionId, options, toolCall: { ...toolCall, kind: 'execute' } },
        { sessionId, options, toolCall: { ...toolCall, rawInput: { ...toolCall.rawInput, command: 'run' } } },
        { sessionId, options: [...options, { kind: 'allow_always', optionId: 'a1' }], toolCall },
      ]) {
        const id = unsafe.size
        unsafe.set(id, 'cancelled')
        send({ id, method: 'session/request_permission', params })
      }
      for (const method of ['fs/read_text_file', 'fs/write_text_file', 'terminal/create', 'terminal/output']) {
        const id = unsafe.size
        unsafe.set(id, -32601)
        send({ id, method, params: { sessionId } })
      }
      continue
    }
    const marker = readFileSync('marker', 'utf8').trim()
    update('tool_call', { toolCallId: 'tool', title: 'cat marker', status: 'in_progress' })
    update('tool_call_update', { toolCallId: 'tool', status: 'completed', content: [
      { type: 'content', content: { type: 'text', text: marker } },
      { type: 'diff', path: 'note', oldText: 'before', newText: 'after' },
    ] })
    chunk('unrelated', 'other')
    chunk(marker)
    if (text === 'incremental') await new Promise(resolve=>setTimeout(resolve,1200))
    chunk(` turn=${history.turns}`)
    finish()
  } else fail(-32601, 'Unsupported')
}
