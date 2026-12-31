#!/usr/bin/env node
// Synthetic Claude Code only. No model, shell, account, or network access.
import { createInterface } from 'node:readline'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { receipt } from './receipt.mjs'

const args = process.argv.slice(2)
const mode = process.env.MODE
if (args[0] === '--version') {
  console.log(mode === 'old' ? '1.0.0 (Claude Code)' : '2.1.341-fixture (Claude Code)')
  process.exit(0)
}
if (args.join(' ') === 'auth status') {
  console.log(JSON.stringify(mode === 'unknown' ? { error: 'SECRET' } : { loggedIn: mode !== 'login' }))
  process.exit(mode === 'login' ? 1 : 0)
}
if (!args.length) process.exit(0)
const option = key => args.includes(key) ? args[args.indexOf(key) + 1] : undefined
if (!args.includes('-p') || !args.includes('--verbose') || !args.includes('--include-partial-messages') ||
    option('--input-format') !== 'stream-json' || option('--output-format') !== 'stream-json' ||
    option('--permission-prompt-tool') !== 'stdio' || option('--permission-mode') !== 'default') process.exit(2)
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
const resume = option('--resume')
const session_id = resume ?? option('--session-id')
const model = mode === 'fallback' ? 'different' : option('--model') ?? 'fixture-claude'
const models = ['listing', 'wrong-effort', 'list-only'].includes(mode) ? [{ value: 'alias', displayName: 'Claude Fixture',
  resolvedModel: 'fixture-claude', supportedEffortLevels: ['low', 'high'] }] : []
const cwd = process.cwd()
const history = `claude-${session_id}.json`
const post = frame => send({ session_id, ...frame })
const delta = text => post({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } })
const finish = result => post({ type: 'result', subtype: 'success', result, is_error: false, usage: { input_tokens: 7, output_tokens: 2 } })
const input = { file_path: `${cwd}/approved`, content: 'ok\n' }
let turns = 0, waiting, prompt
if (!args.includes('--no-session-persistence')) {
  if (!/^[0-9a-f-]{36}$/.test(session_id)) process.exit(5)
  if (resume) {
    if (process.env.CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME !== '1') process.exit(6)
    try {
      const saved = JSON.parse(readFileSync(history, 'utf8'))
      if (saved.cwd !== cwd) throw Error()
      turns = saved.turns
    } catch {
      post({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['No conversation found: SECRET'] })
      process.exit(1)
    }
  }
}
for await (const line of createInterface({ input: process.stdin })) {
  const { type, request_id, request, message, response } = JSON.parse(line)
  if (type === 'control_response') {
    const result = response.response
    if (!waiting || response.request_id !== 'req-7' || response.subtype !== 'success' ||
        result.toolUseID !== 'write-1' || result.updatedPermissions) process.exit(7)
    if (result.behavior === 'allow' && result.decisionClassification === 'user_temporary' &&
        JSON.stringify(result.updatedInput) === JSON.stringify(input)) appendFileSync('approved', 'ok\n')
    else if (result.behavior !== 'deny' || !result.message || result.decisionClassification !== 'user_reject') process.exit(8)
    delta(result.behavior)
    finish(result.behavior)
    waiting = false
    continue
  }
  if (type === 'user' && message.role === 'user' && session_id) {
    writeFileSync(history, JSON.stringify({ turns: ++turns, cwd }))
    receipt('claude', turns, option('--model'), option('--effort'))
    post({ type: 'system', subtype: 'init', cwd, model, permissionMode: 'default' })
    prompt = message.content
    if (prompt === 'duplicate') {
      const partial = { type: 'stream_event', uuid: 'delta-a', event: { type: 'content_block_delta',
        index: 0, delta: { type: 'text_delta', text: 'once' } } }
      post(partial)
      post(partial)
      post({ type: 'assistant', message: { model, content: [{ type: 'text', text: 'once' }] } })
      post({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'edit', content: 'done' }] },
        tool_use_result: { structuredPatch: [{ lines: ['-before', '+after'] }] } })
      finish('once')
      continue
    }
    if (prompt === 'result-only') {
      finish('final')
      continue
    }
    if (prompt === 'reroute') post({ type: 'system', subtype: 'model_fallback', fallback_model: 'other' })
    if (['wait', 'noack', 'drop'].includes(prompt)) {
      delta('waiting')
      if (prompt === 'drop') break
      continue
    }
    if (['approve', 'expired', 'unsafe'].includes(message.content)) {
      waiting = true
      const ask = { type: 'control_request', request_id: 'req-7', request: { subtype: 'can_use_tool', tool_name: 'Write',
        tool_use_id: 'write-1', input, permission_suggestions: [{ type: 'addRules', destination: 'userSettings' }] } }
      if (message.content === 'expired') {
        send({ ...ask, request: { ...ask.request, tool_use_id: 'stale', input: { ...input, content: 'before' } } })
        send({ type: 'control_cancel_request', request_id: 'req-7' })
      }
      if (message.content === 'unsafe') ask.request = { ...ask.request, tool_name: 'ExitPlanMode', input: {} }
      if (mode === 'wrong-session') ask.session_id = 'elsewhere'
      if (mode === 'bad-session') ask.session_id = false
      send(ask)
      continue
    }
    const marker = readFileSync('marker', 'utf8').trim()
    const text = `${marker} turn=${turns}`
    post({ type: 'assistant', message: { model, content: [{ type: 'tool_use', id: 'read', name: 'Read', input: { file_path: 'marker' } }] } })
    post({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'read', content: marker }] } })
    delta(marker)
    if (prompt === 'incremental') await new Promise(resolve=>setTimeout(resolve,1200))
    delta(` turn=${turns}`)
    post({ type: 'assistant', message: { model, content: [{ type: 'text', text }] } })
    finish(text)
    continue
  }
  if (type !== 'control_request' || !request_id) process.exit(3)
  const reply = response => send({ type: 'control_response', response: { subtype: 'success', request_id, response } })
  if (request.subtype === 'initialize') {
    if (mode === 'swapped') post({ type: 'system', subtype: 'init', session_id: 'different', model, cwd })
    if (mode === 'elsewhere') post({ type: 'system', subtype: 'init', model, cwd: '/different' })
    if (mode === 'busy') post({ type: 'result', is_error: true, errors: ['Session ID already in use'] })
    if (mode === 'unsupported') send({ type: 'control_response', response: { subtype: 'error', request_id, error: 'Unknown request: SECRET' } })
    else reply(mode === 'list-only' ? {} : { models })
  } else if (request.subtype === 'list_models') {
    reply({ models })
  } else if (request.subtype === 'get_context_usage') {
    if (mode === 'no-context') reply({})
    else reply({ model, categories: mode === 'empty' ? [] : [{ name: 'Messages', tokens: turns * 7 }] })
  } else if (request.subtype === 'get_settings') {
    reply({ applied: { effort: mode === 'wrong-effort' ? 'low' : option('--effort') } })
  } else if (request.subtype === 'interrupt' && prompt) {
    reply({})
    if (prompt === 'noack') break
    post({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['Request interrupted by user'] })
  } else process.exit(4)
}
process.stdin.destroy()
