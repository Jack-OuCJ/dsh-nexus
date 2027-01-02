import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { connect as codex } from '../codex.js'
import { connect as claude } from '../claude.js'
import { connect as agy } from '../agy.js'
import { Nexus } from '../session.js'

const cwd = "D:\\我的 项目\\O'Brien"
const drivers = { codex, claude, agy }

function childProcess() {
  return Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill() {},
  })
}

test('A5: pre-launch failures retain the transport error, not an assistant protocol error', async () => {
  function open() {
    const child = childProcess()
    queueMicrotask(() => {
      child.startupError = Object.assign(Error(), { code: 'powershell' })
      child.stdout.end()
      child.emit('close', 1)
    })
    return child
  }
  for (const driver of Object.values(drivers)) {
    await assert.rejects(driver({ open, cwd }), { code: 'powershell' })
  }
})

test('A6: silent assistant handshakes time out and release the child', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const driver of Object.values(drivers)) {
    let killed = false
    const child = childProcess()
    child.kill = () => { killed = true; child.emit('close', null) }
    const outcome = assert.rejects(driver({ open: () => child, cwd }), { code: 'timeout', stage: 'assistants' })
    t.mock.timers.tick(30_000)
    await outcome
    assert.equal(killed, true)
  }
})

test('A2/A10: invalid UTF-8 cannot be silently substituted in protocol data', async () => {
  const open = () => peer(({ id, method }, send, child) => {
    if (method === 'initialize') return send({ id, result: {} })
    if (method === 'account/read') return send({ id, result: { requiresOpenaiAuth: false } })
    if (method === 'model/list') {
      const frame = Buffer.from(JSON.stringify({ id, result: { data: [{ model: 'X' }] } }) + '\r\n')
      frame[frame.indexOf('X')] = 0xff
      child.stdout.end(frame)
    }
  })
  const driver = await codex({ open, cwd })
  try { await assert.rejects(driver.catalog(), { code: 'protocol' }) } finally { driver.close() }
})

// In-memory peers use the same frames as the CLI fixtures, but a Windows cwd,
// CRLF and a split UTF-8 sequence independent of the machine running the test.
function peer(receive) {
  const child = childProcess()
  function send(frame) {
    const bytes = Buffer.from(JSON.stringify(frame) + '\r\n')
    const split = bytes.findIndex(byte => byte >= 128) + 1
    if (split) child.stdout.write(bytes.subarray(0, split))
    child.stdout.write(bytes.subarray(split))
  }
  child.stdin.on('data', chunk => receive(JSON.parse(chunk), send, child))
  child.stderr.write('diagnostic only\r\n')
  return child
}

const command = `Get-Content -LiteralPath "${cwd}\\文件.txt"`
const output = '已读取文件。'
const model = 'fixture'
const payload = { file_path: cwd + '\\记录.txt', content: '第一行\r\n第二行' }
function windowsOpen(assistant, log) {
  return args => {
    if (assistant === 'claude' && args[0] !== '-p') {
      const child = childProcess()
      queueMicrotask(() => {
        child.stdout.end(args[0] === '--version' ? '2.1.341 (Claude Code)\r\n' : '{"loggedIn":true}\r\n')
        child.emit('close', 0)
      })
      return child
    }
    const thread = { id: 'shared', cwd, turns: [], status: { type: 'idle' } }
    const session_id = args[args.indexOf('--session-id') + 1]
    let prompt
    return peer((frame, send) => {
      log.send = message => send(assistant === 'claude' ? { session_id, ...message } : { jsonrpc: '2.0', ...message })
      const { id, method, params, request_id, request, type } = frame
      const reply = result => send({ jsonrpc: '2.0', id, result })
      if (assistant === 'codex') {
        if (method === 'initialize') return reply({})
        if (method === 'initialized') return
        if (method === 'account/read') return reply({ account: { type: 'chatgpt' } })
        if (method === 'thread/start') { log.paths.push(params.cwd); return reply({ thread, cwd, model }) }
        if (method === 'turn/start') {
          log.prompts.push(params.input[0].text)
          reply({ turn: { id: 'turn' } })
          return send({ id: 7, method: 'item/commandExecution/requestApproval', params: {
            threadId: thread.id, turnId: 'turn', itemId: 'item', cwd, command,
          } })
        }
        log.decisions.push(frame.result.decision)
        send({ method: 'item/agentMessage/delta', params: { threadId: thread.id, turnId: 'turn', delta: output } })
        send({ method: 'turn/completed', params: { threadId: thread.id, turn: { id: 'turn', status: 'completed' } } })
      } else if (assistant === 'claude') {
        if (type === 'control_request') {
          const response = request.subtype === 'initialize' ? { models: [{ value: model }] } : { model }
          return send({ type: 'control_response', response: { subtype: 'success', request_id, response } })
        }
        if (type === 'user') {
          log.prompts.push(frame.message.content)
          send({ type: 'system', subtype: 'init', model, cwd, session_id })
          if (log.terminal) return send({ type: 'result', session_id, ...log.terminal })
          return send({ type: 'control_request', session_id, request_id: '7', request: {
            subtype: 'can_use_tool', tool_name: 'Write', tool_use_id: 'item', input: payload,
          } })
        }
        log.decisions.push(frame.response.response.behavior)
        send({ type: 'result', session_id, subtype: 'success', is_error: false, result: output })
      } else {
        const sessionId = thread.id, jsonrpc = '2.0'
        if (method === 'initialize') return reply({ protocolVersion: 1 })
        if (method === 'session/new') {
          log.paths.push(params.cwd)
          return reply({ sessionId, models: { currentModelId: model, availableModels: [model] } })
        }
        if (method === 'session/prompt') {
          prompt = id
          log.prompts.push(params.prompt[0].text)
          if (log.terminal) return reply(log.terminal)
          return send({ jsonrpc, id: 7, method: 'session/request_permission', params: {
            sessionId, options: [{ kind: 'allow_once', optionId: 'yes' }, { kind: 'reject_once', optionId: 'no' }],
            toolCall: { toolCallId: 'item', title: 'Run command', kind: 'execute',
              rawInput: { command: 'powershell', args: ['-Command', command] } },
          } })
        }
        if (frame.result.outcome.outcome === 'cancelled') return log.cancellations.push(id)
        log.decisions.push(frame.result.outcome.optionId)
        send({ jsonrpc, method: 'session/update', params: { sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: output } } } })
        send({ jsonrpc, id: prompt, result: { stopReason: 'end_turn' } })
      }
    })
  }
}

const settle = () => new Promise(resolve => setImmediate(resolve))
for (const [assistant, update] of Object.entries({
  codex: { method: 'item/completed', params: { threadId: 'shared', turnId: 'turn',
    item: { type: 'commandExecution', id: 'item', command, status: 'failed' } } },
  claude: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'item', content: 'cancelled' }] } },
  agy: { method: 'session/update', params: { sessionId: 'shared', update: {
    sessionUpdate: 'tool_call_update', toolCallId: 'item', rawInput: { command: 'different' },
  } } },
})) {
  test(`A10 ${assistant}: completion or changed input invalidates an outstanding approval`, async t => {
    const log = { paths: [], prompts: [], decisions: [], cancellations: [] }, events = []
    const driver = await drivers[assistant]({ open: windowsOpen(assistant, log), cwd, emit: e => events.push(e) })
    await driver.start()
    const result = driver.turn({ text: 'review' }).catch(error => error.code)
    t.after(async () => { driver.close(); await result })
    await settle()
    const { answer } = events.find(e => e.type === 'approval')
    log.send(update)
    await settle()
    answer(true)
    assert.equal(events.find(e => e.type === 'revoked')?.answer, answer)
    assert.deepEqual(log.decisions, [])
    assert.deepEqual(log.cancellations, assistant === 'agy' ? [7] : [])
  })
}

test('STD-2 ACP: terminal tool updates or statuses permanently invalidate that call for this prompt', async t => {
  const log = { paths: [], prompts: [], decisions: [], cancellations: [] }, approvals = []
  const driver = await agy({ open: windowsOpen('agy', log), cwd, emit: e => {
    if (e.type === 'approval') approvals.push(e)
  } })
  await driver.start()
  const result = driver.turn({ text: 'review' }).catch(error => error.code)
  t.after(async () => { driver.close(); await result })
  await settle()
  log.send({ method: 'session/update', params: { sessionId: 'shared', update: {
    sessionUpdate: 'tool_call_update', toolCallId: 'item', status: 'cancelled',
  } } })
  const ask = (id, toolCallId, status) => log.send({ id, method: 'session/request_permission', params: {
    sessionId: 'shared', options: [{ kind: 'allow_once', optionId: 'yes' }],
    toolCall: { toolCallId, status, title: 'Run command', kind: 'execute', rawInput: { command } },
  } })
  ask(8, 'item', 'pending')
  ask(9, 'other', 'completed')
  ask(10, 'other', 'pending')
  await settle()
  for (const approval of approvals) approval.answer(true)
  assert.deepEqual(log.decisions, [])
  assert.deepEqual(log.cancellations, [8, 9, 10])
  assert.equal(approvals.length, 1)
})

test('SPEC-1 Claude: a tool result arriving before its permission request rules out approval', async t => {
  const log = { prompts: [], decisions: [] }, approvals = []
  const driver = await claude({ open: windowsOpen('claude', log), cwd, emit: e => {
    if (e.type === 'approval') approvals.push(e)
  } })
  await driver.start()
  const result = driver.turn({ text: 'review' }).catch(error => error.code)
  t.after(async () => { driver.close(); await result })
  await settle()
  log.send({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'earlier', content: 'done' }] } })
  log.send({ type: 'control_request', request_id: '8', request: {
    subtype: 'can_use_tool', tool_name: 'Write', tool_use_id: 'earlier', input: payload,
  } })
  await settle()
  approvals[1]?.answer(true)
  assert.deepEqual(log.decisions, ['deny'])
  assert.equal(approvals.length, 1)
})

test('A11: Claude execution errors and ACP refusals are terminal, not transport loss', async () => {
  for (const [assistant, terminal] of [
    ['claude', { subtype: 'error_during_execution', is_error: true, errors: ['private details'] }],
    ['agy', { stopReason: 'refusal' }],
  ]) {
    const open = windowsOpen(assistant, { paths: [], prompts: [], terminal })
    const driver = await drivers[assistant]({ open, cwd })
    try {
      await driver.start()
      assert.deepEqual(await driver.turn({ text: 'one' }), { status: 'failed', model })
    } finally { driver.close() }
  }
})

async function codexTurn(t, frames, onEvent) {
  const decisions = [], events = []
  const open = () => peer(({ id, method, result }, send) => {
    if (method === 'initialized') return
    if (method === 'initialize') return send({ id, result: {} })
    if (method === 'account/read') return send({ id, result: { requiresOpenaiAuth: false } })
    if (method === 'thread/start') return send({ id, result: { cwd, model, thread: {
      id: 'thread', cwd, status: { type: 'idle' }, turns: [],
    } } })
    if (method === 'turn/start') {
      send({ id, result: { turn: { id: 'turn' } } })
      for (const frame of frames) send({ ...frame, params: { threadId: 'thread', turnId: 'turn', ...frame.params } })
    } else decisions.push([id, result.decision])
  })
  const driver = await codex({ open, cwd, emit: e => { events.push(e); onEvent?.(e) } })
  await driver.start()
  const outcome = driver.turn({ text: 'review' }).catch(error => error.code)
  t.after(async () => { driver.close(); await outcome })
  await settle()
  return { decisions, events, outcome }
}

test('STD-2 Codex: late approvals cannot revive completed items even after a delayed start', async t => {
  const edit = { id: 'edit', type: 'fileChange', changes: [{ path: 'note', kind: { type: 'add' }, diff: '+text' }] }
  const { decisions, events } = await codexTurn(t, [
    { method: 'item/completed', params: { item: { id: 'run', type: 'commandExecution', status: 'failed', command } } },
    { id: 1, method: 'item/commandExecution/requestApproval', params: { itemId: 'run', cwd, command } },
    { method: 'item/completed', params: { item: { ...edit, status: 'completed' } } },
    { method: 'item/started', params: { item: { ...edit, status: 'inProgress' } } },
    { id: 2, method: 'item/fileChange/requestApproval', params: { itemId: 'edit' } },
    { id: 3, method: 'item/commandExecution/requestApproval', params: { itemId: 'new', cwd, command } },
  ], e => { if (e.type === 'approval') e.answer(true) })
  assert.deepEqual(decisions, [[1,'decline'],[2,'decline'],[3,'accept']])
  assert.equal(events.filter(e => e.type === 'approval').length, 1)
})

test('A10 Codex: a malformed patch or undisclosed extra operation cannot receive approval', async t => {
  const request = { method: 'item/commandExecution/requestApproval', params: { itemId: 'run', command, cwd } }
  const { decisions, events } = await codexTurn(t, [
    { ...request, id: 1, params: { ...request.params, args: ['hidden'] } },
    { ...request, id: 2, params: { ...request.params, additionalPermissions: { network: { enabled: true } } } },
    { method: 'item/started', params: { item: { id: 'edit', type: 'fileChange', status: 'inProgress',
      changes: [{ path: 'file', kind: { type: 'add' }, diff: { content: 'not a patch' } }] } } },
    { method: 'item/fileChange/requestApproval', id: 3, params: { itemId: 'edit' } },
  ], e => e.answer?.(true))
  assert.deepEqual(decisions, [[1,'decline'],[2,'decline'],[3,'decline']])
  assert.equal(events.filter(e => e.type === 'approval').length, 0)
})

test('A10 Codex: overlapping server IDs cannot transfer an unanswered decision to a different operation', async t => {
  const { decisions, events, outcome } = await codexTurn(t, [command, 'another command'].map(command => ({
    id: 7, method: 'item/commandExecution/requestApproval', params: { itemId: 'cmd', command, cwd },
  })))
  events.find(e => e.type === 'approval').answer(true)
  assert.deepEqual(decisions, [])
  assert.equal(await outcome, 'protocol')
})

test('A11 Codex: a conflicting turn identifier cannot confirm completion', async t => {
  const { outcome } = await codexTurn(t, [
    { method: 'turn/completed', params: { turnId: 'other', turn: { id: 'turn', status: 'completed' } } },
    { method: 'turn/completed', params: { turn: { id: 'turn', status: 'interrupted' } } },
  ])
  assert.deepEqual(await outcome, { status: 'stopped', model })
})

test('STD-3 / SPEC-2: checking fixed ACP history neither applies the next choice nor prevents rollback on send', async t => {
  for (const field of ['model', 'thought_level']) {
    const original = { assistant: 'agy', model: 'fixed', effort: 'low' }
    const next = { ...original, model: field === 'model' ? 'other' : 'fixed', effort: 'high' }
    const host = { id: 'win', paths: {} }, project = { id: 'p', hostId: host.id, path: cwd }
    const session = { id: 'local', hostId: host.id, projectId: project.id, path: cwd, nativeId: 'remote',
      executable: 'agy', ...original, accepted: original, turns: [{ ...original, id: 'first', status: 'completed', text: 'history', events: [] }] }
    const models = ['fixed', 'other'].map(id => ({ id, efforts: ['low', 'high'] }))
    const registry = { host: () => host, verify: async () => ({ host, project }), dispatch: async () => ({ models }), dispose() {} }
    const frames = []
    const ssh = { dispose() {}, open: () => peer(({ id, method, params }, send) => {
      frames.push([method, params])
      const reply = result => send({ jsonrpc: '2.0', id, result })
      if (method === 'initialize') return reply({ protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } })
      if (method === 'session/resume') return reply({ sessionId: 'remote', cwd, configOptions: [
        { id: 'model', type: 'select', currentValue: 'fixed', options: [{ value: 'fixed' }, { value: 'other' }] },
        { id: 'thought_level', type: 'select', currentValue: 'low', options: [{ value: 'low' }, { value: 'high' }] },
      ] })
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unsupported' } })
    }) }
    const nexus = new Nexus({ data: { hosts: [host], projects: [project], sessions: [session] }, registry, ssh, drivers, save() {} })
    t.after(() => nexus.dispose())
    const run = (op, input) => nexus.dispatch({ op, id: 'local', ...input })
    await run('select', next)
    await run('resume')
    assert.deepEqual(frames.map(([method]) => method), ['initialize', 'session/resume'])
    assert.deepEqual(frames[1][1], { sessionId: 'remote', cwd, mcpServers: [] })
    const pending = (await run('session')).session
    assert.deepEqual([pending.model, pending.effort, pending.readOnly], [next.model, 'high', undefined])
    await assert.rejects(run('send', { ...next, text: 'not sent', nonce: randomUUID() }), { code: 'new-session' })
    assert.deepEqual(frames.slice(2).map(([method]) => method), ['initialize', 'session/resume', 'session/set_config_option'])
    assert.equal(frames.at(-1)[1].configId, field)
    const { session: restored, turns } = await run('session')
    assert.deepEqual([restored.model, restored.effort, restored.readOnly], ['fixed', 'low', undefined])
    assert.deepEqual(turns.map(turn => turn.text), ['history'])
  }
})

for (const [assistant, expected] of Object.entries({ codex: ['accept','decline'], claude: ['allow','deny'], agy: ['yes','no'] })) {
  test(`A2/A10 ${assistant}: two Windows hosts, identical RPC ids, one scoped decision each`, async t => {
    const hosts = ['left','right'].map(id => ({ id, paths: {} }))
    const projects = hosts.map(({ id }) => ({ id, hostId: id, path: cwd }))
    const logs = hosts.map(() => ({ paths: [], prompts: [], decisions: [] }))
    const registry = {
      host: id => hosts.find(h => h.id === id), project: id => projects.find(p => p.id === id),
      verify: async id => ({ host: registry.host(id), project: registry.project(id) }),
      dispatch: async () => ({ models: [{ id: model }] }), dispose() {},
    }
    const ssh = { open(host, path, key, args) {
      assert.equal(path, cwd)
      assert.equal(key, assistant)
      return windowsOpen(key, logs[hosts.indexOf(host)])(args)
    }, dispose() {} }
    const nexus = new Nexus({ data: { hosts, projects, sessions: [] }, registry, ssh, drivers, save() {}, create() {}, anchor() {} })
    t.after(() => nexus.dispose())
    const run = (op, input) => nexus.dispatch({ op, ...input })
    const requests = await Promise.all(hosts.map(async host => {
      const { id } = await run('create', { projectId: host.id })
      await run('select', { id, assistant, model })
      const { turnId } = await run('send', { id, assistant, model, text: `你好 ${host.id}`, nonce: randomUUID() })
      await settle()
      const [approval] = (await run('session', { id })).turns[0].approvals
      assert.ok(approval.text.startsWith(cwd + '\n'))
      const operation = assistant === 'codex' ? command : assistant === 'claude' ? JSON.stringify(payload) : JSON.stringify(['-Command', command])
      assert.ok(approval.text.includes(operation))
      return { id, turnId, approvalId: approval.id, allow: host.id === 'left' }
    }))
    const [left, right] = requests
    await assert.rejects(run('answer', { ...left, turnId: right.turnId }), { code: 'stale' })
    await assert.rejects(run('answer', { ...left, approvalId: right.approvalId }), { code: 'stale' })
    await Promise.all(requests.map(request => run('answer', request)))
    await assert.rejects(run('answer', left), { code: 'stale' })
    await settle()
    for (const [i, log] of logs.entries()) {
      if (assistant !== 'claude') assert.deepEqual(log.paths, [cwd])
      assert.deepEqual(log.prompts, [`你好 ${hosts[i].id}`])
      assert.deepEqual(log.decisions, [expected[i]])
      const [turn] = (await run('session', requests[i])).turns
      assert.equal(turn.status, 'completed')
      assert.deepEqual(turn.events, [{ type: 'text', text: output }])
    }
  })
}
