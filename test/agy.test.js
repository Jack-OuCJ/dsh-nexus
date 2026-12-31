import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { mkdtempDisposableSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { connect } from '../agy.js'

function fixture(t, onEvent = () => {}) {
  const dir = mkdtempDisposableSync(join(tmpdir(), "nexus ' agy ☃ "))
  const cwd = realpathSync(dir.path)
  const drivers = [], exited = [], events = []
  writeFileSync(join(cwd, 'marker'), '远端\n')
  t.after(async () => {
    for (const driver of drivers) driver.close()
    await Promise.all(exited)
    dir.remove()
  })
  async function launch(env = {}, signal = t.signal) {
    const open = args => {
      const child = spawn(process.execPath, [join(import.meta.dirname, 'support/agy.mjs'), ...args], { cwd, env })
      exited.push(once(child, 'close'))
      return child
    }
    const emit = event => { events.push(event); onEvent(event) }
    const driver = await connect({ open, cwd, emit, signal })
    drivers.push(driver)
    return driver
  }
  const output = type => events.filter(e => e.type === type).map(e => e.text)
  const read = name => readFileSync(join(cwd, name), 'utf8')
  return { cwd, launch, events, output, read }
}

test('M2: enumerate session-specific options and release the one unprompted probe', async t => {
  const { launch, read } = fixture(t)
  const driver = await launch({ TRACE: '1' })
  assert.deepEqual(await driver.catalog(), { models: [
    { id: 'agy-one', name: 'One', efforts: ['low', 'high'] }, { id: 'agy-two', name: 'Two' },
  ] })
  assert.equal(read('acp.log'), 'initialize\nsession/new\nsession/close\n')
})

test('M1/M5: ACP must not advertise a default for a different cwd or malformed model declaration', async () => {
  for (const [info, code] of [
    [{ cwd: '/other' }, 'history'], [{ models: {} }, 'protocol'],
    [{ configOptions: [{ id: 'model', type: 'select', options: null }] }, 'protocol'],
  ]) {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill() {} })
    child.stdin.on('data', chunk => {
      const { method, id } = JSON.parse(chunk)
      const result = method === 'initialize' ? { protocolVersion: 1 } : { sessionId: 'probe', ...info }
      child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
    })
    const driver = await connect({ open: () => child, cwd: '/api' })
    try { await assert.rejects(driver.catalog(), { code }) } finally { driver.close() }
  }
})

test('M3/S1: prompt with negotiated choices streams only this session, native tools, diffs and usage', async t => {
  const { launch, output, read } = fixture(t)
  for (const choice of [{ model: 'agy-one', effort: 'high' }, { model: 'agy-two' }]) {
    const driver = await launch()
    const start = await driver.start(choice)
    assert.deepEqual(start, { nativeId: start.nativeId, ...choice })
    assert.deepEqual(await driver.turn({ text: 'hello', ...choice }), { status: 'completed', ...choice })
    driver.close()
    const history = JSON.parse(read(`agy-${start.nativeId}.json`))
    assert.equal(history.model, choice.model)
    assert.equal(history.effort, choice.effort)
  }
  assert.deepEqual(output('text'), ['远端', ' turn=1', '远端', ' turn=1'])
  assert.match(output('tool').join(' '), /cat marker.*completed.*远端.*note.*before.*after/s)
  assert.match(output('usage')[0], /agy.*9/)
})

test('M2/M3: use native model IDs, never invent options or accept a silent fallback', async t => {
  const { launch, read } = fixture(t)
  assert.deepEqual(await (await launch({ MODE: 'legacy' })).catalog(), { models: [
    { id: 'agy-one', name: 'First' }, { id: 'agy-two', name: 'agy-two' },
  ] })
  const driver = await launch({ MODE: 'legacy' })
  const { nativeId } = await driver.start({ model: 'agy-two' })
  await driver.turn({ text: 'test' })
  assert.equal(JSON.parse(read(`agy-${nativeId}.json`)).model, 'agy-two')
  assert.deepEqual(await (await launch({ MODE: 'default' })).catalog(), { models: [] })
  for (const choice of [{ model: 'agy-two' }, { model: 'agy-one', effort: 'high' }, { model: 'gone' }]) {
    await assert.rejects((await launch({ MODE: 'fallback' })).start(choice), { code: 'rejected' })
  }
})

test('S4: across processes resume only the exact idle session, never stream replay as a new reply', async t => {
  const { launch, output, read, cwd } = fixture(t)
  const first = await launch()
  const { nativeId } = await first.start({ model: 'agy-one', effort: 'high' })
  await first.turn({ text: 'hello' })
  first.close()
  for (const MODE of ['resume', 'load']) {
    const driver = await launch({ MODE })
    assert.deepEqual(await driver.start({ nativeId }), { nativeId, model: 'agy-one', effort: 'high' })
    await driver.turn({ text: 'more' })
    driver.close()
  }
  assert.deepEqual(output('text'), ['远端', ' turn=1', '远端', ' turn=2', '远端', ' turn=3'])
  for (const MODE of ['empty', 'swapped']) {
    await assert.rejects((await launch({ MODE })).start({ nativeId }), { code: 'history' })
  }
  await assert.rejects((await launch()).start({ nativeId: 'missing' }), { code: 'history' })
  const file = `agy-${nativeId}.json`
  const history = JSON.parse(read(file))
  for (const [fields, code] of [[{ cwd: '/elsewhere' }, 'history'], [{ status: 'active' }, 'busy']]) {
    writeFileSync(join(cwd, file), JSON.stringify({ ...history, ...fields }))
    await assert.rejects((await launch({ TRACE: '1' })).start({ nativeId }), { code })
  }
  assert.doesNotMatch(read('acp.log'), /session\/(new|resume|load|prompt)/)
})

test('S2: only a one-shot answer to this prompt can write the reviewed change', { timeout: 3000 }, async t => {
  let previous
  const { launch, output, read } = fixture(t, e => {
    if (e.type !== 'approval') return
    previous?.(true)
    e.answer(!previous)
    e.answer(true)
    previous = e.answer
  })
  const driver = await launch()
  await driver.start()
  await driver.turn({ text: 'approve' })
  await driver.turn({ text: 'approve' })
  assert.match(output('approval')[0], /Write file.*approved.*ok/s)
  assert.deepEqual(output('text'), ['a1', 'n1'])
  assert.equal(read('approved'), 'ok\n')
})

test('S2/S5: decline client FS/terminal, ambiguous grants and unrelated permissions', { timeout: 3000 }, async t => {
  const { launch, output } = fixture(t, e => e.answer?.(true))
  const driver = await launch()
  await driver.start()
  assert.equal((await driver.turn({ text: 'unsafe' })).status, 'completed')
  assert.deepEqual(output('approval'), [])
  assert.equal(output('tool').length, 14) // never surface another session's request
  assert.match(output('tool').join(' '), /fs\/read_text_file.*terminal\/create/)
})

test('SPEC-07: unsupported legacy model and current effort changes do not imply missing history', async t => {
  const { launch, cwd, read } = fixture(t)
  const first = await launch()
  const { nativeId } = await first.start()
  await first.turn({ text: 'hello' })
  first.close()
  const file = `agy-${nativeId}.json`
  writeFileSync(join(cwd, file), JSON.stringify({ ...JSON.parse(read(file)), fixed: true }))
  for (const [MODE, change] of [['legacy', { model: 'agy-two' }], ['resume', { model: 'agy-one', effort: 'high' }]]) {
    const driver = await launch({ MODE })
    await assert.rejects(driver.start({ nativeId, ...change }), { code: 'new-session' })
  }
})

test('S3: only the matching prompt result confirms cancellation, not sending a notification', { timeout: 3000 }, async t => {
  const { launch, output } = fixture(t)
  const driver = await launch()
  await driver.start()
  for (const [text, expected] of [['wait', 'stopped'], ['late', 'completed'], ['noack', 'unknown']]) {
    const running = driver.turn({ text }).then(r => r.status, e => e.code)
    await Promise.all([driver.interrupt(), driver.interrupt(), assert.rejects(driver.turn({ text: 'other' }), { code: 'busy' })])
    assert.equal(await running, expected)
  }
  assert.deepEqual(output('text'), ['waiting', 'waiting', 'waiting'])
})

test('H2/M3: separate authentication, withdrawn model, malformed error and unavailable server without logging RPC data', async t => {
  const { launch } = fixture(t)
  for (const MODE of ['login', 'unknown', 'unsupported', 'protocol', 'retired']) {
    const driver = await launch({ MODE })
    await assert.rejects(MODE === 'retired' ? driver.start({ model: 'agy-two' }) : driver.catalog(), error => {
      assert.equal(error.code, MODE === 'retired' ? 'rejected' : MODE)
      assert.doesNotMatch(error.message, /SECRET/)
      return true
    })
  }
})

test('S2: a cancelled tool cannot authorize a different call reusing the same server id', { timeout: 3000 }, async t => {
  const requests = []
  const { launch, events, output } = fixture(t, e => {
    if (e.type !== 'approval') return
    requests.push(e)
    if (requests.length === 2) {
      requests[0].answer(true)
      requests[1].answer(false)
    }
  })
  const driver = await launch()
  await driver.start()
  await driver.turn({ text: 'expired' })
  assert.equal(events.find(e => e.type === 'revoked')?.answer, requests[0].answer)
  assert.deepEqual(output('text'), ['n1'])
})

test('S3: abort, EOF and unknown stop retain partial output and preclude a second prompt', { timeout: 3000 }, async t => {
  const controller = new AbortController()
  const { launch, output, read } = fixture(t, e => { if (e.type === 'text') controller.abort() })
  for (const text of ['wait', 'drop', 'uncertain']) {
    const driver = await launch({ TRACE: '1' }, text === 'wait' ? controller.signal : t.signal)
    await driver.start()
    await assert.rejects(driver.turn({ text }), { code: 'unknown' })
    await assert.rejects(driver.turn({ text: 'again' }), { code: 'unknown' })
  }
  assert.deepEqual(output('text'), ['waiting', 'waiting', 'waiting'])
  assert.equal(read('acp.log').match(/session\/prompt/g).length, 3)
  await assert.rejects(connect({ signal: controller.signal, open() { assert.fail() } }), { code: 'unknown' })
})

test('S2/S3: stopping while awaiting permission invalidates the outstanding answer', { timeout: 3000 }, async t => {
  const approval = Promise.withResolvers()
  const { launch, read } = fixture(t, e => { if (e.type === 'approval') approval.resolve(e) })
  const driver = await launch()
  await driver.start()
  const running = driver.turn({ text: 'approve' })
  const { answer } = await approval.promise
  await driver.interrupt()
  answer(true)
  assert.equal((await running).status, 'stopped')
  assert.throws(() => read('approved'), { code: 'ENOENT' })
})

test('S5: a competing restore cannot change the identity of a session being opened', async t => {
  const { launch, read } = fixture(t)
  const driver = await launch({ TRACE: '1' })
  const opening = driver.start()
  await assert.rejects(driver.start({ nativeId: 'other' }), { code: 'busy' })
  const { nativeId } = await opening
  assert.notEqual(nativeId, 'other')
  assert.equal(read('acp.log'), 'initialize\nsession/new\n')
})

test('M3: an unexpected live model switch interrupts the prompt instead of reporting success', { timeout: 3000 }, async t => {
  const { launch, output, read } = fixture(t)
  const driver = await launch({ TRACE: '1' })
  await driver.start({ model: 'agy-one', effort: 'high' })
  await assert.rejects(driver.turn({ text: 'rerouted' }), { code: 'rejected' })
  assert.match(output('tool').join(' '), /agy-two/)
  assert.match(read('acp.log'), /session\/prompt\nsession\/cancel\n$/)
})

test('S4: only an unsupported resume can fall back to verified load, never a missing session', async t => {
  const { launch, read } = fixture(t)
  const driver = await launch()
  const { nativeId } = await driver.start()
  await driver.turn({ text: 'hello' })
  driver.close()
  const fallback = await launch({ MODE: 'missing-method', TRACE: '1' })
  assert.equal((await fallback.start({ nativeId })).nativeId, nativeId)
  fallback.close()
  const lost = await launch({ MODE: 'expired-id', TRACE: '1' })
  await assert.rejects(lost.start({ nativeId }), { code: 'history' })
  assert.match(read('acp.log'), /session\/resume\nsession\/load\ninitialize\n(?:session\/list\n)+session\/resume\n$/)
})
