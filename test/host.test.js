import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { mount } from '../index.js'

async function owner(t, ssh) {
  const directory = await mkdtemp(join(tmpdir(),'nexus-host-'))
  let route
  const effects = []
  t.after(async () => {
    for (const dispose of effects.reverse()) await dispose?.()
    await rm(directory,{recursive:true,force:true})
  })
  mount({ connection:{fetch:{register:r=>{route=r}}}, workspaceRegistry:{registerSessionGuard(){}},
    effect:f=>effects.push(f()), commands:{register(){}}, on(){} }, directory, ssh)
  return async (op, input) => {
    const response = await route.fetch(new Request('http://localhost/api/nexus', { method:'POST',
      headers:{'content-type':'application/json','x-nexus':'1'}, body:JSON.stringify({op,...input}) }))
    return response.json()
  }
}

test('A4/A5: settings never connect; failed probes report the failing stage without raw logs and can retry', async t => {
  let failure
  const calls = []
  const step = stage => {
    calls.push(stage)
    if (stage === failure?.stage) throw Object.assign(new Error('sensitive diagnostic'), { code: failure.code })
  }
  const post = await owner(t, {
    aliases: async () => ['desktop'], dispose() {},
    identify: async () => { step('ssh'); return 'pin' },
    environment: async () => { step('environment'); return { platform:'windows', shell:'PowerShell' } },
    canonical: async () => { step('path'); return 'C:\\Users\\dev' },
    version: async () => { step('assistants'); throw Object.assign(Error(), {code:'missing'}) },
  })
  const save = () => post('saveHost', {target:'desktop', name:'Desktop'})
  for (const [stage, code] of [['ssh','host-key'], ['ssh','auth'], ['ssh','timeout'], ['environment','environment'], ['environment','powershell'], ['path','path']]) {
    failure = { stage, code }
    const result = await save()
    assert.deepEqual([result.stage, result.code], [stage, code])
    assert.doesNotMatch(result.error, /sensitive|助手协议/)
    assert.deepEqual((await post('state')).hosts, [])
    assert.deepEqual(calls.splice(0), ['ssh','environment','path'].slice(0, ['ssh','environment','path'].indexOf(stage)+1))
  }
  failure = undefined
  assert.deepEqual(await save(), {})
  assert.deepEqual(calls.splice(0), ['ssh','environment','path','assistants','assistants','assistants'])
  const { hosts } = await post('state')
  assert.equal(hosts.length, 1)
  assert.equal(hosts[0].assistants.codex.status, 'missing')
  assert.deepEqual(calls, [])
  failure = {stage:'environment', code:'powershell'}
  assert.equal((await post('saveHost', {id:hosts[0].id, target:'desktop', name:'Rename'})).stage, 'environment')
  assert.deepEqual((await post('state')).hosts, hosts)
})

test('SPEC-9: preserve SSH timeout versus assistant timeout through registration, retest and model lookup', async t => {
  let stage = 'ssh', version = true
  const timeout = () => { throw Object.assign(Error('private'), { code:'timeout', stage }) }
  const post = await owner(t, {
    aliases: async () => [], dispose() {}, identify: async () => 'pin',
    canonical: async (_, path) => path === '.' ? '/home' : path,
    version: async (_, key) => key === 'codex' && version ? timeout() : 'v1', open: timeout,
  })
  const save = () => post('saveHost', {target:'studio', name:'Studio'})
  assert.equal((await save()).stage, 'ssh')
  assert.deepEqual((await post('state')).hosts, [])
  version = false
  assert.equal((await save()).stage, 'ssh')
  stage = 'assistants'
  assert.deepEqual(await save(), {})
  const [host] = (await post('state')).hosts
  assert.equal(host.connection, 'ready')
  assert.equal(host.assistants.codex.status, 'timeout')
  await post('addProject', {hostId:host.id, path:'/api'})
  const [project] = (await post('state')).projects
  for (stage of ['assistants', 'ssh']) {
    const result = await post('catalog', {projectId:project.id, assistant:'codex'})
    assert.deepEqual([result.code, result.stage], ['timeout', stage])
    assert.match(result.error, stage === 'ssh' ? /连接超时.*网络/ : /助手.*超时.*重试/)
    assert.doesNotMatch(result.error, /private/)
  }
  assert.equal((await post('testHost', {id:host.id, assistant:'codex'})).stage, 'ssh')
  assert.equal((await post('state')).hosts[0].connection, 'timeout')
})

test('An unclassified local failure is not an assistant protocol verdict', async t => {
  const post = await owner(t, {aliases: async () => {throw Error('private details')},dispose(){}})
  const result = await post('state')
  assert.equal(result.code,'internal')
  assert.doesNotMatch(result.error,/private|助手协议/)
})

test('A9: owner route needs JSON and explicit intent, guard excludes local sessions, teardown closes SSH', async t => {
  const directory = await mkdtemp(join(tmpdir(),'nexus-home-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  let route, guard, closed = false
  const effects = []
  const ctx = {connection:{fetch:{register:r=>{route=r}}},workspaceRegistry:{registerSessionGuard:g=>{guard=g}},
    effect:f=>effects.push(f()), commands:{register(){}}, on(){} }
  mount(ctx,directory,{aliases:async()=>[],dispose:()=>{closed=true}})
  const post = (headers,body) => route.fetch(new Request('http://localhost/api/nexus',{method:'POST',headers,body}))
  const headers = {'content-type':'application/json','x-nexus':'1'}
  assert.equal((await post({},'{}')).status,403)
  assert.equal((await post(headers,'{')).status,400)
  assert.equal((await post(headers,'{"op":"state"}')).status,200)
  assert.equal(guard('session-123'),false)
  assert.equal(guard('nexus-11111111-1111-4111-9111-111111111111'),true)
  for (const dispose of effects.reverse()) await dispose?.()
  assert.equal(closed,true)
})

test('STD-1: cancellation before the save reaches the server blocks late execution without dialing', async t => {
  let calls = 0
  const post = await owner(t, {
    aliases: async () => [], dispose() {},
    identify: async () => { calls++; return 'pin' },
    environment: async () => ({ platform:'linux', shell:'/bin/sh' }),
    canonical: async () => '/home/dev',
    version: async () => { throw Object.assign(Error(), { code:'missing' }) },
  })
  const input = { requestId:randomUUID(), target:'studio' }
  assert.equal((await post('saveHost', input)).code, 'stale')
  assert.deepEqual(await post('prepareProbe', input), {})
  assert.deepEqual(await post('probeStatus', input), {})
  assert.deepEqual(await post('cancelProbe', input), {cancelled:true})
  assert.equal((await post('saveHost', input)).code, 'stale')
  assert.deepEqual(await post('cancelProbe', input), {cancelled:false})
  assert.equal(calls, 0)
  assert.deepEqual((await post('state')).hosts, [])
})

test('A5: progress follows actual probes; cancel interrupts pending work and discards late responses', async t => {
  const stages = ['ssh','environment','path','assistants']
  const pending = stages.map(() => Promise.withResolvers())
  const signals = stages.map(() => Promise.withResolvers())
  const wait = (i, signal) => { signals[i].resolve(signal); return pending[i].promise }
  const post = await owner(t, {
    aliases: async () => [], dispose() {},
    identify: (_,signal) => wait(0, signal), environment: (_,signal) => wait(1, signal),
    canonical: (_,__,signal) => wait(2, signal), version: (_,__,signal) => wait(3, signal),
  })
  const input = { requestId:randomUUID(), target:'studio' }
  assert.deepEqual(await post('prepareProbe', input), {})
  const save = post('saveHost', input)
  const values = ['pin', { platform:'linux', shell:'/bin/sh' }, '/home/dev']
  for (const [i, stage] of stages.entries()) {
    const signal = await signals[i].promise
    assert.deepEqual(await post('probeStatus', input), {stage})
    assert.equal(signal.aborted, false)
    if (i < values.length) pending[i].resolve(values[i])
  }
  assert.equal((await post('saveHost', input)).code, 'duplicate')
  assert.deepEqual(await post('cancelProbe', input), {cancelled:true})
  assert.equal((await signals.at(-1).promise).aborted, true)
  pending.at(-1).reject(Object.assign(Error(),{code:'missing'}))
  const cancelled = await save
  assert.deepEqual([cancelled.stage, cancelled.code], ['assistants','closed'])
  assert.deepEqual(await post('probeStatus', input), {})
  assert.deepEqual((await post('state')).hosts, [])
  assert.equal((await post('saveHost', { ...input, requestId:'bad' })).code, 'invalid')
  const retry = { ...input, requestId:randomUUID() }
  assert.deepEqual(await post('prepareProbe', retry), {})
  assert.deepEqual(await post('saveHost', retry), {})
  assert.equal((await post('state')).hosts.length, 1)
})
