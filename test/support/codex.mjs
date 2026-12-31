#!/usr/bin/env node
// Synthetic App Server for local tests only. Never calls a model or executes commands.
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { receipt } from './receipt.mjs'

if (process.argv[2] === '--version') {
  console.log('codex-cli 0.174.0-fixture')
  process.exit(0)
}
if (process.argv[2] !== 'app-server') process.exit(process.argv[2] ? 1 : 0)

let initialized = false
let thread, turn, model, reasoningEffort
let approval, text
const cwd = process.cwd()
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
const save = () => writeFileSync(`codex-${thread.id}.json`, JSON.stringify(thread))
const notify = (method, data) => send({ method, params: { threadId: thread.id, turnId: turn.id, ...data } })
function finish(status) {
  turn.status = status
  thread.status.type = 'idle'
  save()
  notify('turn/completed', { turn })
}
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result, error } = JSON.parse(line)
  const reply = result => send({ id, result })
  const fail = (message, code = -32600) => send({ id, error: { code, message } })
  if (!method) {
    if (Array.isArray(approval)) {
      const request = approval.find(req => req.id === id)
      if (!request || JSON.stringify(result ?? error?.code) !== JSON.stringify(request.expected)) process.exit(4)
      approval.splice(approval.indexOf(request), 1)
      if (!approval.length) finish('completed')
      continue
    }
    if (!approval || id !== approval.id) process.exit(2)
    if (result?.decision === 'accept') {
      if (text === 'approve' || text === 'approve-drop') appendFileSync('approved', 'ok\n')
      if (text === 'approve-drop') process.exit(75) // cut SSH before the terminal event
    } else if (result?.decision !== 'decline') process.exit(3)
    notify('item/agentMessage/delta', { itemId: 'answer', delta: result.decision })
    approval = null
    finish('completed')
  } else if (method === 'initialize' && params.clientInfo?.name) reply({ userAgent: 'fixture' })
  else if (method === 'initialized') initialized = true
  else if (!initialized) fail('Not initialized')
  else if (method === 'account/read' && params.refreshToken === false) {
    if (process.env.MODE === 'login') reply({ account: null, requiresOpenaiAuth: true })
    else if (process.env.MODE === 'unknown') fail('Failed to synchronize managed preferences: SECRET')
    else if (process.env.MODE === 'unsupported') fail('Method not found SECRET', -32601)
    else reply({ account: { type: 'chatgpt' }, requiresOpenaiAuth: true })
  } else if (method === 'model/list') {
    if (process.env.MODE === 'bad-frame') process.stdout.write('SECRET\n')
    else if (process.env.MODE === 'bad-error') fail({ toString: 'SECRET' })
    else if (process.env.MODE === 'bad-model') reply({ data: [{ displayName: 'No slug' }] })
    else if (process.env.MODE === 'loop') reply({ data: [], nextCursor: 'loop' })
    else if (process.env.FIXTURE_HOST === 'build') reply({
      data: [{ id: 'build', model: 'build-only', displayName: 'Build', supportedReasoningEfforts: [] }],
      nextCursor: null,
    })
    else if (!params.cursor) reply({
      data: [{ id: 'first', model: 'fixture-one', displayName: 'One',
        supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }] }],
      nextCursor: 'last',
    })
    else if (params.cursor === 'last') reply({
      data: [{ id: 'second', model: 'fixture-two', displayName: 'Two', supportedReasoningEfforts: [] }],
      nextCursor: null,
    })
    else fail('Unknown cursor')
  } else if (method === 'thread/read' && params.includeTurns === true) {
    if (!/^[\da-f-]{36}$/.test(params.threadId)) { fail('thread not found'); continue }
    try {
      thread = JSON.parse(readFileSync(`codex-${params.threadId}.json`, 'utf8'))
    } catch {
      fail('no rollout found for thread id'); continue
    }
    reply({ thread })
  } else if ((method === 'thread/start' || method === 'thread/resume') && params.cwd === cwd) {
    if (method === 'thread/start') thread = { id: randomUUID(), cwd, status: { type: 'idle' }, turns: [] }
    else if (!thread || thread.id !== params.threadId || thread.status.type === 'active') {
      fail('Unexpected resume without successful check'); continue
    }
    model = params.model ?? 'fixture-one'
    reasoningEffort = params.config?.model_reasoning_effort ?? null
    if (process.env.MODE === 'fallback') model = 'fixture-two'
    if (process.env.MODE === 'default-low') reasoningEffort = 'low'
    save()
    if (process.env.MODE === 'swapped') thread.id = randomUUID()
    if (process.env.MODE === 'advanced') thread.turns.push({ id: randomUUID(), status: 'completed' })
    reply({ thread, cwd, model, reasoningEffort })
  } else if (method === 'turn/start' && params.threadId === thread?.id) {
    if (params.input[0]?.type !== 'text') { fail('Missing input'); continue }
    if (params.model === 'retired') { fail('Model not available: SECRET', -32602); continue }
    model = params.model ?? model
    reasoningEffort = params.effort ?? reasoningEffort
    turn = { id: randomUUID(), status: 'inProgress', items: [] }
    thread.turns.push(turn)
    receipt('codex', thread.turns.length, model, reasoningEffort)
    thread.status.type = 'active'
    save()
    text = params.input[0].text
    if (text === 'batch' || text === 'truncated') {
      const response = JSON.stringify({ id, result: { turn } })
      const terminal = JSON.stringify({ method: 'turn/completed', params: {
        threadId: thread.id, turn: { ...turn, status: 'completed' },
      } })
      process.stdout.write(response + '\n' + (text === 'batch' ? terminal + '\n' : terminal.slice(0, 10)))
      break
    }
    reply({ turn })
    if (text === 'reroute') {
      notify('model/rerouted', { fromModel: model, toModel: 'other' })
      continue
    }
    if (text === 'uncertain') {
      notify('turn/completed', { turn: { id: turn.id, status: 'unexpected' } })
      continue
    }
    if (['wait', 'drop', 'noack'].includes(text)) {
      notify('item/agentMessage/delta', { itemId: 'answer', delta: 'waiting' })
      if (text === 'drop') break
      continue
    }
    if (text === 'unsafe') {
      const base = { threadId: thread.id, turnId: turn.id, itemId: 'item', startedAtMs: 1, cwd }
      const decline = { decision: 'decline' }
      const command = 'item/commandExecution/requestApproval'
      approval = [
        { id: 0, method: command, extra: { command: 'whoami', turnId: 'other' }, expected: decline },
        { id: 1, method: command, extra: { command: 'whoami', threadId: 'other' }, expected: decline },
        { id: 2, method: command, extra: { reason: 'No command' }, expected: decline },
        { id: 3, method: 'item/permissions/requestApproval', extra: { permissions: { network: { enabled: true } } }, expected: { permissions: {} } },
        { id: 4, method: 'item/fileChange/requestApproval', extra: { grantRoot: '/' }, expected: decline },
        { id: 5, method: 'client/exec', expected: -32601 },
      ]
      for (const req of approval) send({ id: req.id, method: req.method, params: { ...base, ...req.extra } })
      continue
    }
    if (text === 'approve' || text === 'approve-drop' || text === 'expired') {
      approval = { id: 7, method: 'item/commandExecution/requestApproval', params: {
        threadId: thread.id, turnId: turn.id, itemId: 'write', approvalId: 'request-write',
        command: "printf 'ok\\n' >> approved", cwd, startedAtMs: 1,
      } }
      send(approval)
      if (text === 'expired') {
        notify('serverRequest/resolved', { requestId: 7 })
        approval.params.command = 'another command'
        send(approval)
      }
      continue
    }
    if (text === 'patch') {
      const changes = [{ path: 'note', kind: { type: 'add' }, diff: '+note' }]
      notify('item/started', { item: { id: 'edit', type: 'fileChange', status: 'inProgress', changes } })
      approval = { id: 'patch-rpc', method: 'item/fileChange/requestApproval', params: {
        threadId: thread.id, turnId: turn.id, itemId: 'edit', startedAtMs: 1,
      } }
      send(approval)
      continue
    }
    if (text === 'diff') {
      notify('turn/diff/updated', { diff: 'diff --git a/note b/note\n+note' })
      notify('item/completed', { item: { id: 'fetch', type: 'mcpToolCall', server: 'fixture', tool: 'list',
        status: 'completed', result: { content: [{ type: 'text', text: 'test result' }] } } })
    }
    const marker = readFileSync('marker', 'utf8').trim()
    const item = { id: 'read', type: 'commandExecution', command: 'cat marker', cwd }
    notify('item/started', { item })
    notify('item/completed', { item: { ...item, aggregatedOutput: marker, exitCode: 0, status: 'completed' } })
    notify('item/agentMessage/delta', { itemId: 'answer', delta: marker })
    if (text === 'incremental') await new Promise(resolve=>setTimeout(resolve,1200))
    notify('item/agentMessage/delta', { itemId: 'answer', delta: ` turn=${thread.turns.length}` })
    notify('item/completed', { item: { type: 'agentMessage', id: 'answer', text: `${marker} turn=${thread.turns.length}` } })
    notify('thread/tokenUsage/updated', { tokenUsage: { last: { totalTokens: 9 } } })
    finish('completed')
  } else if (method === 'turn/interrupt' && params.threadId === thread?.id && params.turnId === turn?.id) {
    reply({})
    notify('turn/completed', { turn: { id: 'unrelated', status: 'interrupted' } })
    if (text === 'noack') break
    finish('interrupted')
  } else fail('Unknown method', -32601)
}
process.stdin.destroy()
