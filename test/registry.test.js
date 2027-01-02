import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { Registry } from '../registry.js'

function fixture(overrides = {}) {
  const data = { hosts: [], projects: [], sessions: [] }
  const snapshots = []
  const ssh = overrides.ssh ?? {
    identify: async target => `identity:${target}`,
    canonical: async (host, path) => {
      if (host.identity !== await ssh.identify(host.target)) throw remoteError('identity')
      return path === '.' ? '/home/test' : path
    },
  }
  const registry = new Registry({
    data, ssh, drivers: {}, save: () => snapshots.push(structuredClone(data)),
    canRemove: () => {}, ...overrides,
  })
  const dispatch = (op, input) => {
    if (['removeHost','removeProject'].includes(op)) {
      const projects=data.projects.filter(p=>(op==='removeHost'?p.hostId:p.id)===input.id).map(p=>p.id)
      const sessions=data.sessions.filter(s=>projects.includes(s.projectId)).map(s=>s.id)
      return registry.dispatch({op,projects,sessions,...input})
    }
    return registry.dispatch({ op, ...input })
  }
  const saveHost = (target, extra) => dispatch('saveHost', { target, name: target, paths: {}, ...extra })
  return { data, snapshots, ssh, registry, dispatch, saveHost }
}

test('SPEC-04: host labels are unique on creation and rename',async()=>{
  const {data,saveHost}=fixture()
  await saveHost('studio')
  await assert.rejects(saveHost('build',{name:' studio '}),{code:'duplicate'})
  await saveHost('build')
  await assert.rejects(saveHost('build',{id:data.hosts[1].id,name:'studio'}),{code:'duplicate'})
})

test('STD-02: a second window cannot expand the scope of an outstanding removal',async()=>{
  const {data,dispatch,saveHost}=fixture()
  await saveHost('studio')
  const id=data.hosts[0].id
  await dispatch('addProject',{hostId:id,path:'/api'})
  await assert.rejects(dispatch('removeHost',{id,projects:[]}),{code:'stale'})
  const projectId=data.projects[0].id
  data.sessions.push({projectId,id:'late'})
  await assert.rejects(dispatch('removeProject',{id:projectId,sessions:[]}),{code:'stale'})
  assert.ok(!data.sessions[0].readOnly)
})

test('H1: remember distinct verified hosts; renaming preserves the binding and discards untrusted fields', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const { saveHost, data, registry, snapshots } = fixture()
  await saveHost('studio', { identity: 'forged', password: 'ignore' })
  await saveHost('user@build')
  const [studio, build] = data.hosts
  assert.ok(studio.id && build.id && studio.id !== build.id)
  await saveHost('studio', { id: studio.id, name: 'Work Mac' })
  assert.deepEqual(registry.host(studio.id), {
    id: studio.id, name: 'Work Mac', target: 'studio', identity: 'identity:studio', paths: {}, assistants: {}, connection: 'ready', checkedAt: 1000,
  })
  assert.deepEqual(snapshots.at(-1).hosts, [registry.host(studio.id), build])
})

test('H1/H5: invalid edits, changed SSH identities and untrusted hosts leave bindings untouched', async () => {
  const { saveHost, data, ssh } = fixture()
  await saveHost('studio')
  const original = structuredClone(data)
  const { id } = data.hosts[0]
  for (const edit of [{ name: ' ' }, { paths: { codex: '../bin' } }, { paths: { codex: '/x\ny' } }, { paths: { other: '/x' } }]) {
    await assert.rejects(saveHost('studio', { id, ...edit }), { code: 'invalid' })
  }
  await assert.rejects(saveHost('studio'), { code: 'invalid' })
  await assert.rejects(saveHost('build', { id }), { code: 'identity' })
  ssh.identify = async () => 'different user'
  await assert.rejects(saveHost('studio', { id }), { code: 'identity' })
  ssh.identify = async () => { throw Object.assign(new Error('Untrusted'), { code: 'host-key' }) }
  await assert.rejects(saveHost('build'), { code: 'host-key' })
  original.hosts[0].connection = 'identity'
  assert.deepEqual(data, original)
})

test('H1: verify edits against the pinned identity before connecting; fail closed on a key change mid-probe', async () => {
  const remote = endpoint()
  const { saveHost, data, ssh, dispatch } = fixture(remote)
  await saveHost('studio')
  const { id } = data.hosts[0]
  const before = structuredClone(data)
  ssh.identify = async () => { throw remoteError('unexpected-unpinned-connection') }
  const { canonical } = ssh
  ssh.canonical = async () => { throw remoteError('identity') }
  await assert.rejects(saveHost('studio', { id }), { code: 'identity' })
  ssh.canonical = canonical
  ssh.version = async () => { throw remoteError('host-key') }
  await assert.rejects(dispatch('testHost', { id }), { code: 'host-key' })
  before.hosts[0].connection = 'host-key'
  assert.deepEqual(data, before)
})

function remoteError(code) {
  return Object.assign(new Error('Do not store remote diagnostic output'), { code })
}

// Simulate the external SSH + CLI boundary defined in the protocol contract.
function endpoint(faults = {}) {
  const ssh = {
    identify: async target => `identity:${target}`,
    canonical: async (_, path) => path === '.' ? '/home/test' : path,
    version: async (host, assistant) => {
      if (faults[assistant] === 'missing' && !host.paths[assistant]) throw remoteError('missing')
      return `${assistant} 1.0`
    },
    open: (host, cwd, assistant) => ({ host, cwd, assistant }),
  }
  const drivers = {}
  const active = new Set()
  for (const assistant of ['codex', 'agy', 'claude']) {
    drivers[assistant] = async ({ open, emit, signal }) => {
      const child = open([])
      const fault = faults[assistant]
      if (fault === 'login') throw remoteError(fault)
      active.add(child)
      return {
        async catalog() {
          if (typeof fault === 'function') return fault(child, emit, signal)
          if (fault && fault !== 'missing') throw remoteError(fault)
          return { models: [{ id: assistant, name: 'Default' }] }
        },
        close() { active.delete(child) },
      }
    }
  }
  return { ssh, drivers, active }
}

const windows = { platform: 'windows', shell: 'PowerShell', version: '5.1' }

test('A5: malformed environment or home never launches assistants; failed retests retain the last valid configuration', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const { data, ssh, saveHost, dispatch } = fixture(endpoint())
  ssh.environment = async () => windows
  ssh.canonical = async () => 'C:\\Users\\dev'
  await saveHost('desk')
  const before = structuredClone(data.hosts[0])
  let attempts = 0
  ssh.version = () => { attempts++; throw remoteError('missing') }
  const check = () => dispatch('testHost', { id: before.id })
  for (const env of [undefined, { platform: 'windows', shell: '/bin/sh' }, { platform:'unknown', shell:'/bin/sh' }]) {
    ssh.environment = async () => env
    await assert.rejects(check(), { stage:'environment', code:'environment' })
  }
  ssh.environment = async () => windows
  t.mock.timers.tick(20)
  for (const path of ['', 'C:relative', '/etc', 'C:\\x\r\n']) {
    ssh.canonical = async () => path
    await assert.rejects(check(), { stage:'path', code:'path' })
  }
  assert.equal(attempts, 0)
  assert.deepEqual(data.hosts, [{ ...before, connection:'path', checkedAt:1020 }])
})

test('A5/A6: resolve authenticated environment before home and commands; connection-only checks preserve assistant results', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 3000 })
  const { data, ssh, dispatch, snapshots } = fixture(endpoint({ codex: 'missing', claude: 'login', agy: 'unsupported' }))
  const calls = []
  ssh.environment = async host => { calls.push(host.identity); return windows }
  ssh.canonical = async (host, path) => { calls.push([host.environment, path]); return 'C:\\Users\\dev' }
  const version = ssh.version
  ssh.version = (host, key) => { calls.push(key); return version(host, key) }
  await dispatch('saveHost', { target: 'dev@work', name: ' ', environment: { platform: 'linux' } })
  const [host] = data.hosts
  assert.equal(host.name, 'dev@work')
  assert.equal(host.checkedAt, 3000)
  assert.deepEqual(host.environment, windows)
  assert.deepEqual(calls, ['identity:dev@work', [windows, '.'], 'codex', 'claude', 'agy'])
  const original = structuredClone(host.assistants)
  calls.length = 0
  t.mock.timers.tick(5)
  await dispatch('testHost', { id: host.id, connectionOnly: true })
  assert.deepEqual(calls, ['identity:dev@work', [windows, '.']])
  assert.deepEqual(snapshots.at(-1).hosts[0], { ...host, checkedAt: 3005, connection: 'ready', assistants: original })
})

test('SPEC-05: independent SSH status survives failed assistant probes and reordered retests', async () => {
  const faults = { codex: 'missing', claude: 'login', agy: 'unsupported' }
  const { saveHost, data, dispatch, ssh, snapshots } = fixture(endpoint(faults))
  await saveHost('studio', { connection: 'forged' })
  const [{ id }] = data.hosts
  const status = () => snapshots.at(-1).hosts[0].connection
  assert.equal(status(), 'ready')
  const { canonical } = ssh
  const retest = assistant => dispatch('testHost', { id, assistant })
  const slow = Promise.withResolvers()
  ssh.canonical = () => slow.promise
  const late = retest('claude')
  ssh.canonical = async () => { throw remoteError('unreachable') }
  await assert.rejects(retest('codex'), { code: 'unreachable' })
  assert.equal(status(), 'unreachable')
  slow.resolve('/home/test')
  await late
  assert.equal(status(), 'unreachable')
  const wait = Promise.withResolvers()
  ssh.canonical = () => wait.promise
  const stale = retest('agy')
  ssh.canonical = canonical
  await retest('claude')
  assert.equal(status(), 'ready')
  wait.reject(remoteError('auth'))
  await assert.rejects(stale, { code: 'auth' })
  assert.equal(status(), 'ready')
  ssh.canonical = async () => { throw remoteError('timeout') }
  await assert.rejects(retest('agy'), { code: 'timeout' })
  assert.equal(status(), 'timeout')
  assert.equal(data.hosts[0].assistants.agy.status, 'unsupported')
})

test('A2: a timed out version command neither blocks host registration nor disables its other assistants', async () => {
  const { saveHost, data, dispatch, ssh } = fixture(endpoint())
  const version = ssh.version
  ssh.version = (host, key) => key === 'agy' ? Promise.reject(remoteError('timeout')) : version(host, key)
  await saveHost('studio')
  const [host] = data.hosts
  assert.equal(host.connection, 'ready')
  assert.equal(host.assistants.codex.status, 'ready')
  assert.equal(host.assistants.agy.status, 'timeout')
  ssh.version = version
  await dispatch('testHost', { id: host.id, assistant: 'agy' })
  assert.equal(host.assistants.agy.status, 'ready')
})

test('H2/H5: one failed assistant does not hide the others; retest just the corrected command', async () => {
  const faults = { codex: 'missing', claude: 'login', agy: 'unsupported' }
  const remote = endpoint(faults)
  const { saveHost, registry, data, dispatch } = fixture(remote)
  await saveHost('studio')
  const { id } = data.hosts[0]
  assert.deepEqual(registry.host(id).assistants, {
    codex: { status: 'missing' },
    claude: { status: 'login', version: 'claude 1.0' },
    agy: { status: 'unsupported', version: 'agy 1.0' },
  })
  faults.claude = undefined
  await saveHost('studio', { id, paths: { codex: '/opt/Dev Tools/bin/codex' } })
  assert.deepEqual(registry.host(id).assistants.codex, { status: 'ready', version: 'codex 1.0' })
  assert.equal(registry.host(id).assistants.claude.status, 'login')
  faults.codex = 'protocol'
  await dispatch('testHost', { id, assistant: 'codex' })
  assert.deepEqual(registry.host(id).assistants.codex, { status: 'protocol', version: 'codex 1.0' })
  assert.equal(registry.host(id).assistants.claude.status, 'login')
  assert.equal(remote.active.size, 0)
  await assert.rejects(dispatch('testHost', { id, assistant: 'constructor' }), { code: 'invalid' })
})

test('H2: late full diagnostics keep newer single-assistant results and update untouched assistants', async () => {
  const faults = {}
  const { saveHost, data, dispatch, snapshots } = fixture(endpoint(faults))
  await saveHost('studio')
  const { id } = data.hosts[0]
  const started = Promise.withResolvers()
  const slow = Promise.withResolvers()
  faults.codex = () => { started.resolve(); return slow.promise }
  faults.agy = 'unsupported'
  const old = dispatch('testHost', { id })
  await started.promise
  faults.codex = 'login'
  await dispatch('testHost', { id, assistant: 'codex' })
  slow.resolve({ models: [] })
  await old
  const { assistants } = snapshots.at(-1).hosts[0]
  assert.equal(assistants.codex.status, 'login')
  assert.equal(assistants.agy.status, 'unsupported')
})

test('H1/H2: a late rename cannot replace a more recent explicit retest with its own stale result', async () => {
  const faults = {}
  const { saveHost, data, dispatch } = fixture(endpoint(faults))
  await saveHost('studio')
  const { id } = data.hosts[0]
  const started = Promise.withResolvers()
  const slow = Promise.withResolvers()
  faults.codex = () => { started.resolve(); return slow.promise }
  const edit = saveHost('studio', { id, name: 'Updated' })
  await started.promise
  faults.codex = 'login'
  await dispatch('testHost', { id, assistant: 'codex' })
  slow.resolve({ models: [] })
  await edit
  assert.equal(data.hosts[0].name, 'Updated')
  assert.equal(data.hosts[0].assistants.codex.status, 'login')
})

test('R4–6: browsing is read-only; confirmed paths return one project and refresh only its recency', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const { saveHost, data, dispatch, snapshots, ssh } = fixture()
  await saveHost('studio')
  const hostId = data.hosts[0].id
  assert.deepEqual(await dispatch('resolve', { hostId, path: '.' }), { path: '/home/test' })
  assert.equal(data.projects.length, 0)
  const input = { hostId, path: '/api', confirmed: true }
  const first = await dispatch('addProject', input)
  assert.deepEqual(first, { projectId: data.projects[0].id })
  assert.equal(snapshots.at(-1).projects[0].lastUsedAt, 1000)
  t.mock.timers.tick(10)
  assert.deepEqual(await dispatch('addProject', input), first)
  assert.equal(snapshots.at(-1).projects[0].lastUsedAt, 1010)
  ssh.canonical = async () => '/moved'
  await assert.rejects(dispatch('addProject', input), { code: 'path' })
  assert.equal(data.projects.length, 1)
})

test('H3: browse a remote directory and register a canonical path once per host, including concurrent adds', async () => {
  const { saveHost, data, ssh, dispatch, snapshots, registry } = fixture()
  await saveHost('studio')
  await saveHost('build')
  const [studio, build] = data.hosts
  const path = "/srv/team's $(echo ok)/api"
  ssh.list = async (host, cwd) => host.target === 'studio' && cwd === '.' ? [path] : []
  ssh.canonical = async (_, cwd) => cwd === '/link' ? path : cwd
  assert.deepEqual(await dispatch('list', { hostId: studio.id, path: '.' }), { paths: [path] })
  const results = await Promise.all([path, '/link'].map(dir => dispatch('addProject', { hostId: studio.id, path: dir })))
  await dispatch('addProject', { hostId: build.id, path })
  const [a, b] = data.projects
  assert.ok(a.id && b.id && a.id !== b.id)
  assert.deepEqual(results, [{ projectId: a.id }, { projectId: a.id }])
  assert.deepEqual(snapshots.at(-1).projects, [
    { id: a.id, hostId: studio.id, name: 'api', path, lastUsedAt: a.lastUsedAt },
    { id: b.id, hostId: build.id, name: 'api', path, lastUsedAt: b.lastUsedAt },
  ])
  assert.deepEqual(await registry.verify(a.id), { project: a, host: studio })
  ssh.canonical = async () => '/moved'
  await assert.rejects(registry.verify(a.id), { code: 'path' })
  ssh.canonical = async () => { throw remoteError('identity') }
  await assert.rejects(registry.verify(b.id), { code: 'identity' })
})

test('H4: removal checks every affected project, preserves read-only sessions and leaves other hosts alone', async () => {
  let busy
  const { saveHost, data, dispatch, registry, snapshots } = fixture({
    ssh: endpoint().ssh,
    canRemove(ids) { if (ids.includes(busy)) throw remoteError('busy') },
  })
  await saveHost('studio')
  await saveHost('build')
  const [studio, build] = data.hosts
  for (const [host, path] of [[studio, '/api'], [studio, '/web'], [build, '/api']]) {
    await dispatch('addProject', { hostId: host.id, path })
  }
  const [api, web, other] = data.projects
  for (const project of data.projects) data.sessions.push({ projectId: project.id, title: project.name })
  busy = web.id
  const before = structuredClone(data)
  await assert.rejects(dispatch('removeHost', { id: studio.id }), { code: 'busy' })
  await assert.rejects(dispatch('removeProject', { id: web.id }), { code: 'busy' })
  assert.deepEqual(data, before)
  await dispatch('removeProject', { id: api.id })
  assert.throws(() => registry.project(api.id))
  assert.ok(data.sessions[0].readOnly)
  assert.ok(!data.sessions[1].readOnly)
  busy = undefined
  await dispatch('removeHost', { id: studio.id })
  assert.throws(() => registry.host(studio.id))
  assert.deepEqual(data.projects, [other])
  assert.deepEqual(data.hosts, [build])
  assert.ok(data.sessions[1].readOnly)
  assert.deepEqual(data.sessions[2], before.sessions[2])
  assert.deepEqual(snapshots.at(-1), data)
})

test('H5: replacing a command is blocked when busy, then invalidates only its existing histories', async () => {
  let busy = true
  const { saveHost, data, dispatch } = fixture({
    ...endpoint(), canRemove(ids) { if (ids.length && busy) throw remoteError('busy') },
  })
  await saveHost('studio')
  const { id } = data.hosts[0]
  await dispatch('addProject', { hostId: id, path: '/api' })
  const lastChoice = data.hosts[0].lastChoice = { assistant: 'codex', model: 'pinned' }
  const projectId = data.projects[0].id
  data.sessions.push(
    { projectId, assistant: 'codex', turns: [{}] },
    { projectId, assistant: 'claude', turns: [{}] },
    { projectId, assistant: 'codex', turns: [] },
  )
  const update = () => saveHost('studio', { id, paths: { codex: '/opt/codex' }, lastChoice: { assistant: 'agy' } })
  await assert.rejects(update(), { code: 'busy' })
  assert.deepEqual(data.hosts[0].paths, {})
  busy = false
  await update()
  assert.deepEqual(data.hosts[0].lastChoice, lastChoice)
  assert.ok(data.sessions[0].readOnly)
  assert.ok(!data.sessions[1].readOnly && !data.sessions[2].readOnly)
})

test('H3/H4: removing a host fences off pending directory reads, verification, adds and edits', async () => {
  const { saveHost, data, dispatch, ssh, registry, snapshots } = fixture({ ssh: endpoint().ssh })
  await saveHost('studio')
  const { id } = data.hosts[0]
  await dispatch('addProject', { hostId: id, path: '/api' })
  const wait = Promise.withResolvers()
  ssh.list = async () => { await wait.promise; return ['/api'] }
  ssh.canonical = async (_, path) => { await wait.promise; return path }
  ssh.identify = async () => { await wait.promise; return 'identity:studio' }
  const requests = [
    dispatch('addProject', { hostId: id, path: '/web' }),
    dispatch('list', { hostId: id, path: '.' }),
    registry.verify(data.projects[0].id),
    saveHost('studio', { id, name: 'Too late' }),
  ]
  await dispatch('removeHost', { id })
  const writes = snapshots.length
  wait.resolve()
  await Promise.all(requests.map(request => assert.rejects(request)))
  assert.deepEqual(data, { hosts: [], projects: [], sessions: [] })
  assert.equal(snapshots.length, writes)
})

test('M2: refresh per verified project; no cross-host model cache, approvals, or fallback driver', async () => {
  const faults = {}
  const remote = endpoint(faults)
  delete remote.drivers.claude
  const { saveHost, data, dispatch } = fixture(remote)
  for (const name of ['studio', 'build']) {
    await saveHost(name)
    await dispatch('addProject', { hostId: data.hosts.at(-1).id, path: '/api' })
  }
  const [studio, build] = data.projects
  const fetch = (project, assistant = 'codex') => dispatch('catalog', { projectId: project.id, assistant })
  assert.ok(!data.hosts[0].assistants.claude)
  const started = Promise.withResolvers()
  const slow = Promise.withResolvers()
  let granted
  faults.codex = ({ host, cwd }, emit) => {
    emit({ type: 'approval', answer: value => { granted = value } })
    if (host.target === 'studio') { started.resolve(); return slow.promise }
    return { models: [{ id: host.target, name: cwd }] }
  }
  const old = fetch(studio)
  await started.promise
  assert.deepEqual(await fetch(build), { models: [{ id: 'build', name: '/api' }] })
  assert.equal(granted, false)
  faults.codex = () => ({ models: [], manual: true })
  assert.deepEqual(await fetch(build), { models: [], manual: true })
  await dispatch('removeProject', { id: studio.id })
  slow.resolve({ models: [{ id: 'stale', name: 'Old' }] })
  await assert.rejects(old, { code: 'identity' })
  await assert.rejects(fetch(build, 'claude'), { code: 'invalid' })
  await assert.rejects(fetch(build, 'constructor'), { code: 'invalid' })
  assert.equal(remote.active.size, 0)
})

test('dispose aborts active probes, rejects new work and prevents late persistence', async () => {
  const faults = {}
  const remote = endpoint(faults)
  const { saveHost, data, dispatch, registry, snapshots } = fixture(remote)
  await saveHost('studio')
  const started = Promise.withResolvers()
  faults.codex = (_, __, signal) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(remoteError('unknown')), { once: true })
    started.resolve()
  })
  const request = dispatch('testHost', { id: data.hosts[0].id, assistant: 'codex' })
  await started.promise
  const writes = snapshots.length
  registry.dispose()
  await assert.rejects(request, { code: 'closed' })
  await assert.rejects(saveHost('new-host'), { code: 'closed' })
  assert.equal(snapshots.length, writes)
  assert.equal(remote.active.size, 0)
})

test('H4: persistence failure rolls back a removal, preserving shared project and session references', async () => {
  let writable = true
  const cause = remoteError('disk')
  const { saveHost, data, dispatch, registry } = fixture({
    ssh: endpoint().ssh,
    save() { if (!writable) throw cause },
  })
  await saveHost('studio')
  const [host] = data.hosts
  await dispatch('addProject', { hostId: host.id, path: '/api' })
  const [project] = data.projects
  const session = { projectId: project.id, turns: [{}], assistant: 'codex' }
  data.sessions.push(session)
  const original = structuredClone(data)
  writable = false
  await assert.rejects(dispatch('removeHost', { id: host.id }), { code: 'storage', cause })
  assert.deepEqual(data, original)
  assert.equal(registry.host(host.id), host)
  assert.equal(registry.project(project.id), project)
  assert.equal(data.sessions[0], session)
})

test('A5: host storage errors roll back registrations, edited histories and retests; retry saves once', async () => {
  let writable = false
  const { ssh, data, saveHost, dispatch } = fixture({ ...endpoint(), save() { if (!writable) throw Error('disk full') } })
  ssh.environment = async () => ({ platform:'darwin', shell:'/bin/sh' })
  const storage = { code:'storage', stage:'storage' }
  await assert.rejects(saveHost('studio'), storage)
  assert.deepEqual(data.hosts, [])
  writable = true
  await saveHost('studio')
  const [{ id }] = data.hosts
  const { projectId } = await dispatch('addProject', { hostId:id, path:'/api' })
  data.sessions.push({ projectId, assistant:'codex', turns:[{}] })
  const original = structuredClone(data)
  writable = false
  await assert.rejects(saveHost('studio', { id, paths:{ codex:'/opt/codex' } }), storage)
  ssh.environment = async () => { throw remoteError('auth') }
  await assert.rejects(dispatch('testHost', { id }), storage)
  assert.deepEqual(data, original)
})

test('A5: cancellation releases an edit or retest before a late adapter settles; neither success nor failure writes', async () => {
  const { data, snapshots, dispatch, ssh, saveHost } = fixture(endpoint())
  ssh.environment = async () => ({ platform:'linux', shell:'/bin/sh' })
  await saveHost('studio')
  const [{ id }] = data.hosts
  const before = structuredClone(data)
  for (const op of ['saveHost', 'testHost']) {
    const requestId = randomUUID()
    await dispatch('prepareProbe', { requestId })
    const late = Promise.withResolvers()
    ssh.environment = () => late.promise
    const started = dispatch(op, { id, name:'new label', target:'studio', requestId })
    assert.deepEqual(await dispatch('cancelProbe', { requestId }), { cancelled:true })
    const ended = assert.rejects(started, { code:'closed', stage:'environment' })
    assert.deepEqual(await dispatch('probeStatus', { requestId }), {})
    await ended
    if (op === 'saveHost') late.resolve({ platform:'darwin', shell:'/bin/sh' })
    else late.reject(remoteError('auth'))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(data, before)
    assert.equal(snapshots.length, 1)
  }
})

test('A3: first use of an old host verifies the pin and enriches the binding in place, never on local reads', async () => {
  for (const op of ['verify','resolve','list','addProject','catalog']) {
    const { data, dispatch, registry, snapshots, ssh, saveHost } = fixture(endpoint())
    await saveHost('studio')
    const [host] = data.hosts
    const { projectId } = await dispatch('addProject', { hostId:host.id, path:'/api' })
    data.sessions.push({ id:'history', projectId, turns:[{}] })
    const original = structuredClone(data)
    const env = { platform:op === 'verify' ? 'darwin' : 'linux', shell:'/bin/sh' }
    const calls = []
    ssh.identify = async () => { throw Error('must not dial unpinned target') }
    ssh.environment = async h => { calls.push(h.identity); return env }
    ssh.canonical = async (h, path) => { calls.push(h.environment?.platform); return path }
    ssh.list = async h => { calls.push(h.environment?.platform); return [] }
    assert.equal(registry.host(host.id), host)
    assert.deepEqual(calls, [])
    if (op === 'verify') await registry.verify(projectId)
    else await dispatch(op, {hostId:host.id, projectId, path:'/api', assistant:'codex'})
    await registry.verify(projectId)
    assert.deepEqual(calls, ['identity:studio', env.platform, env.platform])
    assert.equal(registry.host(host.id), host)
    assert.deepEqual(snapshots.at(-1).hosts, [{ ...original.hosts[0], environment:env }])
    assert.equal(data.projects.length, 1)
    assert.deepEqual(data.sessions, original.sessions)
  }
})

test('A7: validate executables against the detected platform and distinguish Windows paths by host and drive', async () => {
  const { data, ssh, dispatch, saveHost } = fixture(endpoint())
  ssh.environment = async h => h.target === 'linux' ? { platform:'linux', shell:'/bin/sh' } : windows
  ssh.canonical = async (_, path) => path === '.' ? 'C:\\Users\\dev' : path
  const cmd = "C:\\工具 Box\\Dev's\\codex.cmd"
  await saveHost('desk', { paths:{ codex:cmd } })
  await saveHost('desk2')
  const [a,b] = data.hosts
  assert.equal(a.paths.codex, cmd)
  for (const path of ['C:relative.exe', '/usr/local/bin/codex', 'D:\\x\ny', '\\Tools\\code.exe']) {
    await assert.rejects(saveHost('desk', {id:a.id, paths:{codex:path}}), {code:'invalid'})
  }
  await assert.rejects(saveHost('linux', { paths:{ codex:cmd } }), {code:'invalid'})
  const path = "D:\\Dev's\\应用 目录"
  const add = (host, path) => dispatch('addProject', {hostId:host.id, path, confirmed:true})
  const first = await add(a, path)
  assert.deepEqual(await add(a, path), first)
  await add(a, 'E:\\应用 目录')
  await add(b, path)
  await add(b, 'D:\\')
  assert.deepEqual(data.projects.map(p=>[p.hostId,p.path,p.name]), [
    [a.id,path,'应用 目录'], [a.id,'E:\\应用 目录','应用 目录'], [b.id,path,'应用 目录'], [b.id,'D:\\','D:\\'],
  ])
  ssh.canonical = async () => 'D:\\moved'
  await assert.rejects(add(a, path), {code:'path'})
  assert.equal(data.projects.length, 4)
})

test('A12: path changes and unlink make even temporarily read-only histories permanently read-only', async () => {
  const { data, dispatch, saveHost, snapshots } = fixture(endpoint())
  await saveHost('studio')
  const [{ id }] = data.hosts
  const { projectId } = await dispatch('addProject', { hostId:id, path:'/api' })
  const pending = { id:'one', projectId, assistant:'codex', turns:[{}], readOnly:'unknown', readOnlyCode:'unknown' }
  const other = { id:'two', projectId, assistant:'agy', turns:[{}], readOnly:'storage', readOnlyCode:'storage' }
  data.sessions.push(pending, other)
  await saveHost('studio', { id, paths:{ codex:'/opt/codex' } })
  assert.equal(pending.readOnlyCode, 'history')
  assert.match(pending.readOnly, /路径/)
  assert.equal(other.readOnlyCode, 'storage')
  await dispatch('removeHost', { id })
  for (const session of snapshots.at(-1).sessions) {
    assert.equal(session.readOnlyCode, 'history')
    assert.match(session.readOnly, /移除/)
  }
})

test('A5/A6: only driver protocol errors are assistant protocol errors, not setup or version replies', async () => {
  const { ssh, data, saveHost } = fixture(endpoint({ agy:'protocol' }))
  ssh.environment = async () => { throw remoteError('protocol') }
  await assert.rejects(saveHost('studio'), { stage:'environment', code:'environment' })
  ssh.environment = async () => ({ platform:'linux', shell:'/bin/sh' })
  ssh.canonical = async () => { throw remoteError('protocol') }
  await assert.rejects(saveHost('studio'), { stage:'path', code:'path' })
  ssh.canonical = async () => '/home/test'
  const version = ssh.version
  ssh.version = (host, key) => { if (key === 'claude') throw remoteError('protocol'); return version(host, key) }
  await saveHost('studio')
  assert.deepEqual(data.hosts[0].assistants, {
    codex:{ status:'ready', version:'codex 1.0' }, claude:{ status:'unknown' }, agy:{ status:'protocol', version:'agy 1.0' },
  })
})

test('A4: duplicate registration cannot bypass a saved identity pin by dialing the target again', async () => {
  const { ssh, saveHost } = fixture(endpoint())
  await saveHost('studio')
  let connected = false
  ssh.identify = async () => { connected = true; return 'changed' }
  await assert.rejects(saveHost('studio'), {code:'invalid'})
  assert.equal(connected, false)
})

test('A5: concurrent duplicate saves cannot contact the same target; cancel releases the retry immediately', async () => {
  const { ssh, data, snapshots, dispatch, saveHost } = fixture(endpoint())
  const late = Promise.withResolvers()
  const requestId = randomUUID()
  let count = 0
  ssh.identify = () => ++count === 1 ? late.promise : 'current'
  const duplicate = {requestId:randomUUID()}
  const next = {requestId:randomUUID()}
  await dispatch('prepareProbe', {requestId})
  await dispatch('prepareProbe', duplicate)
  await dispatch('prepareProbe', next)
  const first = saveHost('studio', {requestId})
  await assert.rejects(saveHost('studio', duplicate), { code:'duplicate' })
  assert.equal(count, 1)
  await dispatch('cancelProbe', {requestId})
  const retry = saveHost('studio', next)
  await assert.rejects(first, {code:'closed'})
  await retry
  late.resolve('stale')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(snapshots.length, 1)
  assert.equal(data.hosts[0].identity, 'current')
})

test('A6: a connection-only retest ignores old executable settings even after the remote OS changes', async () => {
  const { ssh, data, dispatch, saveHost } = fixture(endpoint())
  await saveHost('studio', { paths:{ codex:'/opt/codex' } })
  const [{ id, assistants }] = data.hosts
  ssh.environment = async () => windows
  ssh.canonical = async () => 'C:\\Users\\dev'
  await dispatch('testHost', {id, connectionOnly:true})
  assert.deepEqual(data.hosts[0].environment, windows)
  assert.deepEqual(data.hosts[0].assistants, assistants)
  assert.equal(data.hosts[0].connection, 'ready')
})

test('A5: once synchronous storage starts, a late cancel cannot claim to have prevented the write', async () => {
  const requestId = randomUUID()
  let status, cancel
  const { dispatch, saveHost, data } = fixture({ save() {
    status = dispatch('probeStatus', { requestId })
    cancel = dispatch('cancelProbe', { requestId })
  } })
  await dispatch('prepareProbe', { requestId })
  await saveHost('studio', { requestId })
  assert.deepEqual(await status, { stage:'storage' })
  assert.deepEqual(await cancel, { cancelled:false })
  assert.equal(data.hosts.length, 1)
})

test('STD-1: expired and over-capacity reservations cannot start SSH; expiry frees space', async t => {
  t.mock.timers.enable({ apis:['Date'], now:1000 })
  const { ssh, data, dispatch, saveHost } = fixture(endpoint())
  let calls = 0
  ssh.identify = async () => { calls++; return 'pin' }
  const ids = Array.from({length:129}, () => ({ requestId:randomUUID() }))
  for (const input of ids.slice(0,128)) await dispatch('prepareProbe', input)
  await assert.rejects(dispatch('prepareProbe', ids[128]), {code:'busy'})
  await assert.rejects(saveHost('studio', ids[128]), {code:'stale'})
  t.mock.timers.tick(30000)
  await assert.rejects(saveHost('studio', ids[0]), {code:'stale'})
  assert.deepEqual(await dispatch('cancelProbe', ids[1]), {cancelled:false})
  assert.equal(calls, 0)
  assert.deepEqual(data.hosts, [])
  await dispatch('prepareProbe', ids[128])
  await saveHost('studio', ids[128])
  assert.equal(calls, 1)
})

test('STD-1: a repeated prepare cannot revive a cancelled, failed or completed request', async () => {
  const { dispatch, data, saveHost, snapshots, registry } = fixture(endpoint())
  await saveHost('studio')
  const [{ id }] = data.hosts
  for (const mode of ['cancel', 'fail', 'complete']) {
    const input = { requestId:randomUUID(), id }
    await dispatch('prepareProbe', input)
    await assert.rejects(dispatch('prepareProbe', input), {code:'duplicate'})
    if (mode === 'cancel') await dispatch('cancelProbe', input)
    if (mode === 'fail') await assert.rejects(dispatch('testHost', { ...input, assistant:'invalid' }), {code:'invalid'})
    if (mode === 'complete') await dispatch('testHost', input)
    await assert.rejects(dispatch('prepareProbe', { requestId:input.requestId.toUpperCase() }), {code:'duplicate'})
    await assert.rejects(dispatch('testHost', input), {code:'stale'})
    assert.deepEqual(await dispatch('cancelProbe', input), {cancelled:false})
  }
  assert.equal(snapshots.length, 2)
  const pending = { requestId:randomUUID(), id }
  await dispatch('prepareProbe', pending)
  registry.dispose()
  await assert.rejects(dispatch('testHost', pending), {code:'closed'})
})

test('STD-5: assistant diagnostics must not turn explicit environment or directory failures into a ready host', async () => {
  for (const code of ['environment', 'powershell', 'path']) {
    const failure = { code, stage:code === 'path' ? 'path' : 'environment' }
    const faults = {}
    const { ssh, saveHost, dispatch, data, snapshots } = fixture(endpoint(faults))
    ssh.environment = async () => windows
    ssh.canonical = async () => 'C:\\Users\\dev'
    const version = ssh.version
    ssh.version = (host, key) => { if (key === 'codex') throw remoteError(code); return version(host, key) }
    await assert.rejects(saveHost('desk'), failure)
    assert.equal(snapshots.length, 0)
    ssh.version = version
    await saveHost('desk')
    const [before] = structuredClone(data.hosts)
    faults.codex = code
    await assert.rejects(saveHost('desk', {id:before.id, name:'rename'}), failure)
    assert.deepEqual(data.hosts, [before])
    await assert.rejects(dispatch('testHost', {id:before.id, assistant:'codex'}), failure)
    assert.equal(snapshots.at(-1).hosts[0].connection, code)
    assert.deepEqual(data.hosts[0].assistants, before.assistants)
  }
})

test('STD-5: an assistant launch failure stays local to that assistant, even when version lookup succeeded', async () => {
  const { ssh, saveHost, data } = fixture(endpoint({ agy:'launch' }))
  ssh.environment = async () => windows
  ssh.canonical = async () => 'C:\\Users\\dev'
  const version = ssh.version
  ssh.version = (host, key) => { if (key === 'codex') throw remoteError('launch'); return version(host, key) }
  await saveHost('desk')
  assert.equal(data.hosts[0].connection, 'ready')
  assert.deepEqual(data.hosts[0].assistants, {
    codex:{ status:'launch' }, claude:{ status:'ready', version:'claude 1.0' }, agy:{ status:'launch', version:'agy 1.0' },
  })
})
