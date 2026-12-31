import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { mkdtempDisposableSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { connect } from '../claude.js'

function fixture(t, onEvent = () => {}) {
  const dir = mkdtempDisposableSync(join(tmpdir(), "nexus-claude ' 远端 "))
  const cwd = realpathSync(dir.path)
  const events = [], drivers = [], exited = []
  writeFileSync(join(cwd, 'marker'), '远端\n')
  t.after(async () => {
    for (const driver of drivers) driver.close()
    await Promise.all(exited)
    dir.remove()
  })
  async function launch(MODE, signal = t.signal) {
    const open = args => {
      const env = { PATH: dirname(process.execPath), CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME: '1', MODE }
      const child = spawn(join(import.meta.dirname, 'support/claude.mjs'), args, { cwd, env })
      exited.push(once(child, 'close'))
      return child
    }
    const emit = event => { events.push(event); onEvent(event) }
    const driver = await connect({ open, cwd, emit, signal })
    drivers.push(driver)
    return driver
  }
  return { cwd, launch, events, output: type => events.filter(e => e.type === type).map(e => e.text) }
}

test('H2/M2: verify Claude version, login and stream support before advertising manual model IDs', async t => {
  const { launch, events } = fixture(t)
  assert.deepEqual(await (await launch()).catalog(), { models: [], manual: true })
  for (const mode of ['old', 'login', 'unknown', 'unsupported']) {
    await assert.rejects(async () => (await launch(mode)).catalog(), error => {
      assert.equal(error.code, mode === 'old' ? 'unsupported' : mode)
      assert.doesNotMatch(error.message, /SECRET/)
      return true
    })
  }
  assert.deepEqual(events, [])
})

test('M5: Claude list_models errors are not evidence that enumeration is unsupported', async () => {
  async function catalog(listReply) {
    const open = ([command]) => {
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill() {},
      })
      if (command !== '-p') queueMicrotask(() => {
        child.stdout.write(command === '--version' ? '2.1.341 (Claude Code)' : '{"loggedIn":true}')
        child.emit('close', 0)
      })
      else child.stdin.on('data', chunk => {
        const { request_id, request } = JSON.parse(chunk)
        const reply = request.subtype === 'list_models' ? listReply :
          { subtype: 'success', response: request.subtype === 'initialize' ? {} : { model: 'fixture' } }
        child.stdout.write(JSON.stringify({ type: 'control_response', response: { request_id, ...reply } }) + '\n')
      })
      return child
    }
    return (await connect({ open })).catalog()
  }
  await assert.rejects(catalog({ subtype: 'error', error: 'Upstream timeout' }), { code: 'unknown' })
  await assert.rejects(catalog({ subtype: 'success', response: {} }), { code: 'protocol' })
  await assert.rejects(catalog({ subtype: 'success', response: { models: null } }), { code: 'protocol' })
  assert.deepEqual(await catalog({ subtype: 'error', error: 'Unknown request: list_models' }), { models: [], manual: true })
})

test('S1/S4: fresh process resumes exactly the prior Claude ID and streams text once, remote tools and usage', async t => {
  const { launch, output } = fixture(t)
  let nativeId
  for (const text of ['hello', 'again']) {
    const driver = await launch()
    const actual = await driver.start({ nativeId })
    nativeId ??= actual.nativeId
    assert.match(nativeId, /^[a-f\d-]{36}$/)
    assert.deepEqual(actual, { nativeId, model: 'fixture-claude' })
    assert.deepEqual(await driver.turn({ text }), { status: 'completed', model: 'fixture-claude' })
    driver.close()
  }
  assert.deepEqual(output('text'), ['远端', ' turn=1', '远端', ' turn=2'])
  assert.match(output('tool').join(' '), /Read.*marker.*远端/s)
  assert.match(output('usage')[0], /Claude.*7.*2/)
})

test('S2: consent binds the unmodified input and request/tool IDs once, never a persistent permission', { timeout: 5000 }, async t => {
  let previous
  const { cwd, launch, output } = fixture(t, event => {
    if (event.type !== 'approval') return
    previous?.(true)
    event.answer(!previous)
    event.answer(true)
    previous = event.answer
  })
  for (let i = 0; i < 2; ++i) {
    const driver = await launch()
    await driver.start()
    await driver.turn({ text: 'approve' })
  }
  assert.match(output('approval')[0], /Write.*approved.*ok/s)
  assert.deepEqual(output('text'), ['allow', 'deny'])
  assert.equal(readFileSync(join(cwd, 'approved'), 'utf8'), 'ok\n')
})

test('S2/S5: invalidate cancelled prompts before ID reuse and deny mode changes without asking', { timeout: 5000 }, async t => {
  const prompts = []
  const { launch, output, events } = fixture(t, event => {
    if (event.type !== 'approval') return
    prompts.push(event)
    if (prompts.length >= 2) {
      prompts[0].answer(true)
      event.answer(false)
    }
  })
  for (const text of ['expired', 'unsafe']) {
    const driver = await launch()
    await driver.start()
    await driver.turn({ text })
  }
  assert.equal(events.find(event => event.type === 'revoked')?.answer, prompts[0].answer)
  assert.equal(prompts.length, 2)
  assert.deepEqual(output('text'), ['deny', 'deny'])
  assert.match(output('tool').join(' '), /declined/)
})

test('S3: interrupt ACK alone is unknown; only the matching terminal confirms stopped', { timeout: 5000 }, async t => {
  const { launch, output } = fixture(t)
  for (const text of ['wait', 'noack']) {
    const driver = await launch()
    await driver.start()
    const turn = driver.turn({ text })
    await assert.rejects(driver.turn({ text: 'other' }), { code: 'busy' })
    const finished = text === 'wait' ? turn.then(result => assert.equal(result.status, 'stopped'))
      : assert.rejects(turn, { code: 'unknown' })
    await Promise.all([driver.interrupt(), driver.interrupt(), finished])
  }
  assert.deepEqual(output('text'), ['waiting', 'waiting'])
})

test('S4: never create a replacement on missing, mismatched, busy or unconfirmed history', async t => {
  const { launch, output } = fixture(t)
  const first = await launch()
  const { nativeId } = await first.start()
  await first.turn({ text: 'hello' })
  for (const [mode, id, code] of [
    [undefined, randomUUID(), 'history'], [undefined, '--continue', 'history'],
    ['swapped', nativeId, 'history'], ['elsewhere', nativeId, 'history'],
    ['empty', nativeId, 'history'], ['busy', nativeId, 'busy'],
  ]) {
    const driver = await launch(mode)
    await assert.rejects(driver.start({ nativeId: id }), error => {
      assert.equal(error.code, code)
      assert.doesNotMatch(error.message, /SECRET/)
      return true
    })
  }
  assert.deepEqual(output('text'), ['远端', ' turn=1'])
})

test('M2/M3: use remote model IDs and declared levels, check effective selection before the prompt and reject fallback', async t => {
  const { launch } = fixture(t)
  const choice = { model: 'fixture-claude', effort: 'high' }
  assert.deepEqual(await (await launch('listing')).catalog(), {
    models: [{ id: 'fixture-claude', name: 'Claude Fixture', efforts: ['low', 'high'] }],
  })
  const driver = await launch('listing')
  const actual = await driver.start(choice)
  assert.deepEqual(actual, { nativeId: actual.nativeId, ...choice })
  await assert.rejects(driver.turn({ text: 'bad', model: 'other' }), { code: 'rejected' })
  assert.deepEqual(await driver.turn({ text: 'ok', ...choice }), { status: 'completed', ...choice })
  const manual = await launch()
  assert.equal((await manual.start({ model: 'fixture-custom' })).model, 'fixture-custom')
  await assert.rejects(manual.turn({ text: 'reroute' }), { code: 'rejected' })
  for (const [mode, selection] of [['wrong-effort', choice], ['listing', { ...choice, effort: 'invalid' }],
    ['listing', { model: 'retired' }], ['fallback', { model: 'fixture-custom' }], [undefined, { model: '--continue' }]]) {
    await assert.rejects((await launch(mode)).start(selection), { code: 'rejected' })
  }
})

test('S3: dropped or aborted prompts retain partial text without replaying any input', { timeout: 5000 }, async t => {
  const controller = new AbortController()
  const { cwd, launch, output } = fixture(t, event => {
    if (event.text === 'waiting') controller.abort()
  })
  for (const text of ['wait', 'drop']) {
    const driver = await launch(undefined, text === 'wait' ? controller.signal : t.signal)
    const { nativeId } = await driver.start()
    await assert.rejects(driver.turn({ text }), { code: 'unknown' })
    await assert.rejects(driver.turn({ text: 'again' }), { code: 'unknown' })
    assert.equal(JSON.parse(readFileSync(join(cwd, `claude-${nativeId}.json`))).turns, 1)
  }
  assert.deepEqual(output('text'), ['waiting', 'waiting'])
  await assert.rejects(connect({ signal: controller.signal, open: () => assert.fail('aborted') }), { code: 'unknown' })
})

test('H2/M2: probe list_models when initialize omits the picker and require usable model readback', async t => {
  const { launch } = fixture(t)
  const catalog = await (await launch('list-only')).catalog()
  assert.equal(catalog.models[0]?.id, 'fixture-claude')
  await assert.rejects((await launch('no-context')).catalog(), { code: 'unsupported' })
})

test('S1: deduplicate native event UUIDs, retain supplied patches and fall back to result-only text', async t => {
  const { launch, output } = fixture(t)
  for (const text of ['duplicate', 'result-only']) {
    const driver = await launch()
    await driver.start()
    await driver.turn({ text })
  }
  assert.deepEqual(output('text'), ['once', 'final'])
  assert.match(output('tool').join(' '), /done.*-before.*\+after/s)
})

test('S2: a request with an explicit invalid session ID cannot be approved on this connection', { timeout: 5000 }, async t => {
  const { launch, output } = fixture(t, event => event.answer?.(true))
  for (const mode of ['wrong-session', 'bad-session']) {
    const driver = await launch(mode)
    await driver.start()
    await driver.turn({ text: 'approve' })
  }
  assert.deepEqual(output('text'), ['deny', 'deny'])
  assert.deepEqual(output('approval'), [])
})
