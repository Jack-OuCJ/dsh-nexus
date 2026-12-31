import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { mkdtempDisposableSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { connect } from '../codex.js'

function fixture(t, onEvent = () => {}) {
  const dir = mkdtempDisposableSync(join(tmpdir(), "nexus ' ☃ "))
  const drivers = [], exited = []
  t.after(async () => {
    for (const driver of drivers) driver.close()
    await Promise.all(exited)
    dir.remove()
  })
  const cwd = realpathSync(dir.path)
  writeFileSync(join(cwd, 'marker'), '远端\n')
  const events = []
  async function launch(env = {}, signal = t.signal) {
    const open = args => {
      const child = spawn(process.execPath, [join(import.meta.dirname, 'support/codex.mjs'), ...args], { cwd, env })
      exited.push(once(child, 'close'))
      return child
    }
    const emit = event => { events.push(event); onEvent(event) }
    const driver = await connect({ open, cwd, emit, signal })
    drivers.push(driver)
    return driver
  }
  return { cwd, launch, events }
}

test('M2/M3: catalog before thread creation uses the model slug and every page of supported efforts', async t => {
  const driver = await fixture(t).launch()
  assert.deepEqual(await driver.catalog(), { models: [
    { id: 'fixture-one', name: 'One', efforts: ['low', 'high'] },
    { id: 'fixture-two', name: 'Two' },
  ] })
})

test('M5: an enumerated Codex catalog with no visible models cannot offer remote default', async () => {
  for (const data of [[], [{ model: 'withdrawn', hidden: true }]]) {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill() {} })
    child.stdin.on('data', chunk => {
      const { method, id } = JSON.parse(chunk)
      if (!id) return
      const result = method === 'model/list' ? { data } : { account: { type: 'chatgpt' } }
      child.stdout.write(JSON.stringify({ id, result }) + '\n')
    })
    const driver = await connect({ open: () => child })
    try { await assert.rejects(driver.catalog(), { code: 'rejected' }) } finally { driver.close() }
  }
})

test('H2: authentication required, failed capability check and unsupported protocol stay distinct', async t => {
  const { launch } = fixture(t)
  for (const code of ['unknown', 'unsupported', 'login']) {
    await assert.rejects(launch({ MODE: code }), error => {
      assert.equal(error.code, code)
      assert.doesNotMatch(error.message, /SECRET/)
      return true
    })
  }
})

test('S1: two turns in the same remote cwd stream text once, tools, results and usage', async t => {
  const { launch, events } = fixture(t)
  const driver = await launch()
  const choice = { model: 'fixture-one', effort: 'high' }
  const start = await driver.start(choice)
  assert.ok(start.nativeId)
  assert.deepEqual(start, { nativeId: start.nativeId, ...choice })
  for (const text of ['hello', 'again']) {
    assert.deepEqual(await driver.turn({ text, ...choice }), { status: 'completed', ...choice })
  }
  const output = type => events.filter(e => e.type === type).map(e => e.text)
  assert.deepEqual(output('text'), ['远端', ' turn=1', '远端', ' turn=2'])
  assert.match(output('tool').join(' '), /cat marker.*远端/s)
  assert.match(output('usage')[0], /9/)
})

test('S4: resume only the exact, idle thread with confirmed history in the same cwd', async t => {
  const { cwd, launch, events } = fixture(t)
  const first = await launch()
  const { nativeId } = await first.start()
  await first.turn({ text: 'hello' })
  first.close()
  const restored = await launch()
  assert.equal((await restored.start({ nativeId })).nativeId, nativeId)
  await restored.turn({ text: 'again' })
  assert.equal(events.filter(e => e.type === 'text').at(-1).text, ' turn=2')
  restored.close()
  await assert.rejects((await launch({ MODE: 'swapped' })).start({ nativeId }), { code: 'history' })
  await assert.rejects((await launch({ MODE: 'advanced' })).start({ nativeId }), { code: 'busy' })
  await assert.rejects((await launch()).start({ nativeId: 'missing' }), { code: 'history' })
  const file = join(cwd, `codex-${nativeId}.json`)
  const original = JSON.parse(readFileSync(file, 'utf8'))
  for (const [code, fields] of [
    ['history', { cwd: '/elsewhere' }], ['busy', { status: { type: 'active' } }],
    ['busy', { turns: [{ status: 'inProgress' }] }], ['unknown', { status: { type: 'unexpected' } }],
    ['unknown', { turns: [] }],
  ]) {
    writeFileSync(file, JSON.stringify({ ...original, ...fields }))
    await assert.rejects((await launch()).start({ nativeId }), { code })
  }
})

test('S2: answer exactly once by server RPC id, never reuse a stale decision', { timeout: 3000 }, async t => {
  let old
  const { cwd, launch, events } = fixture(t, event => {
    if (event.type !== 'approval') return
    old?.(true)
    event.answer(!old)
    event.answer(true)
    old = event.answer
  })
  const driver = await launch()
  await driver.start()
  await driver.turn({ text: 'approve' })
  await driver.turn({ text: 'approve' })
  assert.match(events[0].text, /printf .*approved/)
  assert.deepEqual(events.filter(e => e.type === 'text').map(e => e.text), ['accept', 'decline'])
  assert.equal(readFileSync(join(cwd, 'approved'), 'utf8'), 'ok\n')
})

test('S2/S5: reject unsafe, unbound and unknown requests using the correct protocol shape', { timeout: 3000 }, async t => {
  const { launch, events } = fixture(t)
  const driver = await launch()
  await driver.start()
  assert.equal((await driver.turn({ text: 'unsafe' })).status, 'completed')
  assert.ok(events.every(e => e.type === 'tool'))
  assert.equal(events.length, 4) // two requests belong to other threads/turns
})

test('S3: early interrupt waits for a native turn id and matching terminal confirmation', { timeout: 3000 }, async t => {
  const { launch, events } = fixture(t)
  const driver = await launch()
  await driver.start()
  const running = driver.turn({ text: 'wait' })
  await Promise.all([driver.interrupt(), assert.rejects(driver.turn({ text: 'other' }), { code: 'busy' })])
  assert.equal((await running).status, 'stopped')
  assert.equal(events[0].text, 'waiting')
  const unconfirmed = assert.rejects(driver.turn({ text: 'noack' }), { code: 'unknown' })
  await driver.interrupt()
  await unconfirmed
})

test('M3: reject silent model or effort changes, preserve remote default and surface refused turns', { timeout: 3000 }, async t => {
  const { launch } = fixture(t)
  const choice = { model: 'fixture-one', effort: 'high' }
  for (const MODE of ['fallback', 'default-low']) {
    await assert.rejects((await launch({ MODE })).start(choice), { code: 'rejected' })
  }
  const driver = await launch({ MODE: 'default-low' })
  await driver.start({ model: choice.model })
  assert.equal((await driver.turn({ text: 'ok', model: choice.model })).effort, 'low')
  await assert.rejects(driver.turn({ text: 'fail', model: 'retired' }), { code: 'rejected' })
  await assert.rejects(driver.turn({ text: 'reroute', model: choice.model }), { code: 'rejected' })
})

test('S1/S2: include the exact native change in file approval and render diff and tool result', { timeout: 3000 }, async t => {
  const { launch, events } = fixture(t, event => event.answer?.(false))
  const driver = await launch()
  await driver.start()
  await driver.turn({ text: 'patch' })
  assert.match(events.find(e => e.type === 'approval')?.text ?? '', /note.*\+note/s)
  assert.equal(events.at(-1).text, 'decline')
  await driver.turn({ text: 'diff' })
  const tools = events.filter(e => e.type === 'tool').map(e => e.text).join('\n')
  assert.match(tools, /diff --git a\/note b\/note\n\+note/)
  assert.match(tools, /fixture.*list.*test result/s)
})

test('S3: a dropped or aborted turn retains its partial text and never replays', { timeout: 3000 }, async t => {
  const controller = new AbortController()
  const { launch, events } = fixture(t, () => controller.abort())
  for (const text of ['wait', 'drop']) {
    const driver = await launch({}, text === 'wait' ? controller.signal : t.signal)
    await driver.start()
    await assert.rejects(driver.turn({ text }), { code: 'unknown' })
    await assert.rejects(driver.turn({ text: 'again' }), { code: 'unknown' })
    driver.close()
  }
  assert.deepEqual(events.map(e => e.text), ['waiting', 'waiting'])
  await assert.rejects(connect({ signal: controller.signal, open() { assert.fail('must not open after abort') } }), { code: 'unknown' })
})

test('S2: an expired callback cannot approve a new operation with the same request id', { timeout: 3000 }, async t => {
  const requests = []
  const { launch, events } = fixture(t, event => {
    if (event.type !== 'approval') return
    requests.push(event)
    if (requests.length === 2) {
      requests[0].answer(true)
      requests[1].answer(false)
    }
  })
  const driver = await launch()
  await driver.start()
  await driver.turn({ text: 'expired' })
  assert.equal(events.find(e => e.type === 'revoked')?.answer, requests[0].answer)
  assert.equal(events.at(-1).text, 'decline')
})

test('S3: an unrecognized terminal status is unknown, not a confirmed failure', { timeout: 3000 }, async t => {
  const driver = await fixture(t).launch()
  await driver.start()
  await assert.rejects(driver.turn({ text: 'uncertain' }), { code: 'unknown' })
  await assert.rejects(driver.turn({ text: 'again' }), { code: 'unknown' })
})

test('H2/M2: malformed frames, cyclic cursors and incomplete model entries are not capabilities', { timeout: 3000 }, async t => {
  const { launch } = fixture(t)
  for (const MODE of ['bad-frame', 'loop', 'bad-model', 'bad-error']) {
    const driver = await launch({ MODE })
    await assert.rejects(driver.catalog(), error => {
      assert.doesNotMatch(error.message, /SECRET/)
      assert.equal(error.code, 'protocol')
      return true
    })
  }
})

test('S3: drain a coalesced response and terminal before EOF, never infer a truncated final frame', { timeout: 3000 }, async t => {
  const { launch } = fixture(t)
  const complete = await launch()
  await complete.start()
  assert.equal((await complete.turn({ text: 'batch' })).status, 'completed')
  const partial = await launch()
  await partial.start()
  await assert.rejects(partial.turn({ text: 'truncated' }), { code: 'unknown' })
})

test('S3: pipe failure or close during pending turn/start and interrupt settles every caller', { timeout: 3000 }, async t => {
  const { cwd, launch } = fixture(t)
  await assert.rejects(connect({ open: () => spawn(join(cwd, 'absent'), [], { cwd, env: {} }) }), { code: 'unknown' })
  const driver = await launch()
  await driver.start()
  const pending = assert.rejects(driver.turn({ text: 'wait' }), { code: 'unknown' })
  const stop = assert.rejects(driver.interrupt(), { code: 'unknown' })
  driver.close()
  await Promise.all([pending, stop])
})
