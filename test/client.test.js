import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { setImmediate as settle } from 'node:timers/promises'

// Exercise the browser entry via its public slots, React element props and local HTTP boundary.
// No DOM/layout simulation: native dialog focus, theme and host navigation need the DSH browser test.
function load(t, respond = () => ({ hosts: [], projects: [], sessions: [], aliases: [] })) {
  const slots = {}, dictionaries = {}, calls = [], opened = [], dispose = [], definitions = [], timers = new Set()
  let plugin, hooks, index
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children: !children.length ? props?.children : children.length === 1 ? children[0] : children } }),
    useState(initial) {
      const h = hooks[index++] ??= { value: typeof initial === 'function' ? initial() : initial }
      return [h.value, next => { h.value = typeof next === 'function' ? next(h.value) : next }]
    },
    useRef: current => hooks[index++] ??= { current },
    useEffect(effect, deps) {
      const h = hooks[index++] ??= {}
      if (deps && h.deps && deps.every((d, i) => Object.is(h.deps[i], d))) return
      h.cleanup?.()
      h.deps = deps
      h.cleanup = effect()
    },
    useSyncExternalStore(subscribe, read) {
      react.useEffect(() => subscribe(() => {}), [subscribe])
      return read()
    },
  }
  const loader = { load({ id, factory }) {
    assert.equal(id, 'dsh-nexus')
    plugin = factory(name => { assert.equal(name, 'react'); return react })
  } }
  const entry = new URL('../client.js', import.meta.url)
  const source = readFileSync(entry, 'utf8')
  runInNewContext(source, {
    window: { __ModuleLoader__: loader }, crypto, AbortController,
    setTimeout: fn => { timers.add(fn); return fn }, clearTimeout: fn => timers.delete(fn),
    async fetch(url, init) {
      const data = JSON.parse(init.body)
      calls.push({ url, method: init.method, headers: new Headers(init.headers), ...data })
      const result = await respond(data)
      return { ok: !result.error, json: async () => result }
    },
  })
  assert.ok(plugin, 'browser loader must receive the Nexus factory')
  plugin.apply({
    slots: { inject: (_, register) => register(), register: (options, component) => { slots[options.name] = { ...options, component } } },
    uiConversation: { events: { register: def => definitions.push(def) } },
    locale: { register: (key, value) => { dictionaries[key] = value } },
    effect: fn => dispose.push(fn()), uiWorkspace: { openSession: id => opened.push(id) },
  })
  t.after(() => dispose.reverse().forEach(fn => fn?.()))
  function mount(name, owner, lang = 'en') {
    const slot = slots[name], instances = new Map()
    function unmount() {
      for (const state of instances.values()) for (const h of state) h.cleanup?.()
      instances.clear()
    }
    dispose.push(unmount)
    return () => {
      const nodes = [], used = new Set()
      function visit(el, path) {
        if (Array.isArray(el)) return el.map((child, i) => visit(child, `${path}.${i}`)).join('')
        if (!el || typeof el !== 'object') return typeof el === 'string' ? el : ''
        const { type, props } = el
        if (typeof type === 'function') {
          const key = `${path}:${type.name}:${props.key ?? ''}`
          used.add(key)
          hooks = instances.get(key) ?? []
          instances.set(key, hooks)
          index = 0
          return visit(type(props), key)
        }
        const text = type === 'style' ? '' : visit(props.children, path)
        nodes.push({ type, text, ...props })
        return text
      }
      const text = visit(react.createElement(slot.component, { useSessions: fn => fn({ byId: {} }),
        usePanelInfo: fn => fn({ activePanelId: null }), ...owner, t: key => dictionaries[slot.locale][lang][key] }), name)
      for (const [key, state] of instances) if (!used.has(key)) {
        for (const h of state) h.cleanup?.()
        instances.delete(key)
      }
      return { text, nodes, get: label => {
        const found = nodes.find(n => n['aria-label'] === label || (n.type === 'button' && n.text === label))
        assert.ok(found, `missing ${label} in ${text}`)
        return found
      } }
    }
  }
  return { slots, mount, calls, opened, definitions, poll: () => Promise.all([...timers].map(fn => fn())) }
}

const sidebar = 'sidebar.session.action', composer = 'conversation.composer', command = 'conversation.chat.commandview'
const chat = 'conversation.chat.node'

test('A9: keep local New Session, elect only Nexus sessions and the nexus command', async t => {
  const { slots, mount } = load(t)
  assert.equal(slots[composer].select({ sessionId: 'local' }), null)
  assert.equal(slots[composer].select({}), null)
  assert.ok(slots[composer].select({ sessionId: 'nexus-123' }))
  assert.equal(slots[command].key, 'nexus')
  assert.ok(slots[sidebar].id)
  for (const wide of [true, false]) {
    const view = mount(sidebar, { wide, children: 'Local session' }, 'zh')()
    assert.match(view.text, /Local session/)
    assert.ok(view.get('添加远端项目'))
  }
})

const host = { id: 'h1', name: 'Studio', target: 'studio', assistants: { codex: { status: 'ready', version: '1.2' } } }
const project = { id: 'p1', name: 'api', path: '/srv/api', hostId: host.id }
const registry = { hosts: [host], projects: [project], sessions: [], aliases: ['studio'] }
const change = (field, value) => field.onChange({ target: { value } })

test('A2: verify canonical target before pinning an alias',async t=>{
  const {mount,calls}=load(t,req=>req.op==='state'?registry:req.op==='resolve'?{path:'/actual/api'}:{})
  const render=mount(sidebar,{wide:true})
  render();await settle();render().get('Add remote project').onClick();await settle()
  change(render().get('Remote directory'),'~/api')
  render().get('Add project').onClick();await settle()
  assert.equal(calls.some(c=>c.op==='addProject'),false)
  assert.equal(render().get('Remote directory').value,'/actual/api')
  render().get('Confirm project').onClick();await settle()
  assert.equal(calls.find(c=>c.op==='addProject').path,'/actual/api')
})

test('A1: test and save an SSH alias, show probe status and retest a custom executable', async t => {
  const { calls, mount } = load(t, req => req.op === 'state' ? registry : {})
  const render = mount(sidebar, { wide: true })
  render()
  await settle()
  render().get('Add remote project').onClick()
  await settle()
  render().get('Add host').onClick()
  change(render().get('SSH target'), 'studio')
  change(render().get('Display name'), 'Studio')
  render().get('Test and save').onClick()
  await settle()
  const save = calls.find(c => c.op === 'saveHost')
  assert.equal(save.url, '/api/nexus')
  assert.equal(save.method, 'POST')
  assert.equal(save.headers.get('X-Nexus'), '1')
  assert.equal(save.headers.get('Content-Type'), 'application/json')
  assert.equal(save.target, 'studio')
  assert.equal(save.name, 'Studio')
  assert.match(render().text, /Codex CLI.*Ready.*1\.2/)
  render().get('Edit host').onClick()
  assert.ok(render().get('SSH target').disabled)
  change(render().get('Codex CLI'), '/opt/bin/codex')
  render().get('Test and save').onClick()
  await settle()
  assert.deepEqual(calls.filter(c => c.op === 'saveHost').at(-1).paths, { codex: '/opt/bin/codex' })
  render().get('Retest Codex CLI').onClick()
  await settle()
  assert.equal(calls.find(c => c.op === 'testHost').assistant, 'codex')
})

test('A2: same-name projects keep their host, ignore late directories, confirm removal scope', async t => {
  const late = Promise.withResolvers()
  const state = { ...registry, hosts: [host, { ...host, id: 'h2', target: 'build', name: 'Build' }],
    projects: [project, { ...project, id: 'p2', hostId: 'h2' }], sessions: [{ id: 'nexus-old', projectId: 'p2', title: 'Earlier' }] }
  const { calls, mount, opened } = load(t, req => {
    if (req.op === 'state') return state
    if (req.op === 'list') return late.promise
    if (req.op === 'resolve') return {path:req.path}
    if (req.op === 'create') return { id: 'nexus-new' }
    return {}
  })
  const render = mount(sidebar, { wide: true })
  render()
  await settle()
  render().get('Studio · api')
  render().get('Add remote project').onClick()
  render().get('Browse').onClick()
  change(render().get('Host'), 'build')
  render()
  late.resolve({ paths: ['/from/Studio'] })
  await settle()
  assert.doesNotMatch(render().text, /from\/Studio/)
  change(render().get('Remote directory'), '/srv/a b')
  render().get('Add project').onClick()
  await settle()
  assert.equal(calls.find(c => c.op === 'addProject').hostId, 'h2')
  assert.equal(calls.find(c => c.op === 'addProject').path, '/srv/a b')
  render().get('Build · api').onClick()
  assert.match(render().text, /Earlier/)
  render().get('New session').onClick()
  await settle()
  assert.equal(calls.find(c => c.op === 'create').projectId, 'p2')
  assert.deepEqual(opened, ['nexus-new'])
  render().get('Build · api').onClick()
  render().get('Remove project').onClick()
  assert.match(render().text, /Earlier/)
  assert.equal(calls.some(c => c.op === 'removeProject'), false)
  render().get('Remove association').onClick()
  await settle()
  assert.equal(calls.find(c => c.op === 'removeProject').id, 'p2')
})

const session = { id: 'nexus-one', projectId: project.id, assistant: 'codex', model: 'm1', effort: 'high', hasHistory: true }
const turn = { id: 'turn-a', assistant: 'codex', model: 'm1', status: 'running', text: 'Inspect code',
  events: [{ type: 'text', text: 'Analy' }, { type: 'text', text: 'zing.' }, { type: 'tool', text: '+line\n-line' },
    { type: 'usage', text: '120 tokens' }], approvals: [] }

test('A3/S5: command rows share one local snapshot, bind trimmed turn IDs, never mix sessions', async t => {
  const { mount, calls } = load(t, ({ id }) => ({ session, turns: [turn,
    { ...turn, id: 'turn-b', text: 'Next question', status: 'stopped' }] }))
  const row = (sessionId, args) => {
    const input = mount(chat, { sessionId, node: { data: { turnId: args.trim() } } })
    const answer = mount(command, { sessionId, node: { args } })
    return () => ({ text: input().text + answer().text })
  }
  const a = row(session.id, ' turn-a '), b = row(session.id, 'turn-b'), other = row('nexus-other', 'turn-a')
  a(); b(); other()
  await settle()
  assert.match(a().text, /Inspect code/)
  assert.match(a().text, /Analyzing\./)
  assert.match(a().text, /\+line\n-line/)
  assert.match(a().text, /Remote usage.*120 tokens/)
  assert.doesNotMatch(a().text, /Next question|Stopped/)
  assert.match(b().text, /Stopped/)
  assert.doesNotMatch(other().text, /Inspect code/)
  assert.equal(calls.filter(c => c.id === session.id).length, 1)
})

test('S4: reopening command-only history activates Chat via a visible Nexus input before the result', t => {
  const { slots, definitions, mount } = load(t)
  const def = definitions.find(d => d.target === 'chat')
  assert.ok(def)
  const event = { seq: 3, type: 'command/run', data: { name: 'nexus', args: ' turn-a ', commandId: 'c' } }
  assert.equal(def.match({ ...event, data: { name: 'local' } }), null)
  assert.equal(def.match({ ...event, type: 'command/done' }), null)
  assert.equal(def.match({ ...event, data: { name: 'nexus', args: null } }), null)
  const start = { event, location: { kind: 'session' } }
  const view = def.buildViewNode({ key: 'key', id: def.match(event).id, start, state: def.start({}, start) })
  assert.equal(view.kind, slots[chat].key)
  assert.notEqual(view.kind, 'command')
  assert.equal(view.visibility, 'visible')
  assert.equal(view.data.turnId, 'turn-a')
  assert.ok(view.anchorSeq < event.seq)
  assert.match(mount(command, { sessionId: session.id, node: { args: null } })().text, /unavailable/)
})

function conversation(t, handle, current = session, turns = [], state = registry) {
  return load(t, req => {
    if (req.op === 'state') return { ...state, sessions: [current] }
    if (req.op === 'session') return { session: { ...current }, turns }
    return handle(req)
  })
}

test('A4: ignore late catalogs, discard incompatible effort and keep the original model on rejection', async t => {
  const late = Promise.withResolvers()
  let requests = 0
  const { mount, calls } = conversation(t, req => {
    if (req.op === 'catalog') return requests++ ? { models: [{ id: 'm1', name: 'First', efforts: ['high'] }, { id: 'm2', name: 'Second' }] } : late.promise
    return { error: 'Model rejected', code: 'rejected' }
  })
  const render = mount(composer, { sessionId: session.id })
  render()
  await settle()
  render().get('Codex CLI · m1 · high').onClick()
  render()
  render().get('Refresh').onClick()
  render()
  await settle()
  assert.equal(requests, 2)
  late.resolve({ models: [{ id: 'stale', name: 'Stale' }] })
  await settle()
  assert.doesNotMatch(render().text, /Stale/)
  assert.equal(render().get('Reasoning effort').value, 'high')
  change(render().get('Model'), 'm2')
  assert.ok(!render().nodes.some(n => n['aria-label'] === 'Reasoning effort'))
  render().get('Apply').onClick()
  await settle()
  const select = calls.find(c => c.op === 'select')
  assert.equal(select.model, 'm2')
  assert.ok(!('effort' in select))
  assert.match(render().text, /Model rejected/)
  render().get('Cancel').onClick()
  render().get('Codex CLI · m1 · high')
})

test('A5: cancel or explicitly confirm a new session without forwarding history or old options', async t => {
  const state = { ...registry, hosts: [{ ...host, assistants: { ...host.assistants, claude: { status: 'ready' }, agy: { status: 'login' } } }] }
  const { mount, calls, opened } = conversation(t, req => {
    if (req.op === 'catalog') return { models: [] }
    return req.confirm ? { id: 'nexus-new' } : { error: 'New session required', code: 'confirm' }
  }, session, [], state)
  const render = mount(composer, { sessionId: session.id })
  render()
  await settle()
  for (const action of ['Cancel', 'Start new session']) {
    render().get('Codex CLI · m1 · high').onClick()
    assert.match(render().text, /Google Antigravity CLI · Not signed in/)
    change(render().get('Assistant'), 'claude')
    render()
    await settle()
    assert.match(render().text, /Remote default/)
    await render().get('Apply').onClick()
    assert.match(render().text, /History stays/)
    assert.deepEqual(opened, [])
    await render().get(action).onClick()
    render()
  }
  assert.deepEqual(opened, ['nexus-new'])
  const writes = calls.filter(c => c.op === 'select' && c.confirm)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].assistant, 'claude')
  for (const key of ['text', 'model', 'effort', 'history']) assert.ok(!(key in writes[0]))
})

test('A4: a withdrawn model needs explicit reselection even when only the remote default remains', async t => {
  const { mount, calls } = conversation(t, req => req.op === 'catalog' ? { models: [] } : { id: session.id })
  const render = mount(composer, { sessionId: session.id })
  render()
  await settle()
  render().get('Codex CLI · m1 · high').onClick()
  render()
  await settle()
  assert.ok(render().get('Apply').disabled)
  render().get('Reset selection').onClick()
  assert.equal(render().get('Apply').disabled, false)
  await render().get('Apply').onClick()
  const selection = calls.find(c => c.op === 'select')
  assert.ok(!('model' in selection) && !('effort' in selection))
})

test('S1/S3: IME and Shift+Enter do not send; double submit sends one bound nonce and preserves an unacknowledged draft', async t => {
  const response = Promise.withResolvers()
  const { mount, calls } = conversation(t, () => response.promise)
  const render = mount(composer, { sessionId: session.id })
  render()
  await settle()
  change(render().get('Message'), 'check tests')
  const input = render().get('Message')
  const enter = { key: 'Enter', nativeEvent: {}, preventDefault() {} }
  input.onKeyDown({ ...enter, nativeEvent: { isComposing: true } })
  input.onKeyDown({ ...enter, shiftKey: true })
  assert.equal(calls.some(c => c.op === 'send'), false)
  input.onKeyDown(enter)
  input.onKeyDown(enter)
  assert.equal(render().get('Send').disabled, true)
  response.reject(new Error('Connection lost'))
  await settle()
  assert.equal(render().get('Message').value, 'check tests')
  assert.match(render().text, /Connection lost/)
  await render().get('Refresh').onClick()
  await settle()
  assert.doesNotMatch(render().text, /Connection lost/)
  const sent = calls.filter(c => c.op === 'send')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, session.id)
  assert.equal(sent[0].text, 'check tests')
  assert.equal(sent[0].model, 'm1')
  assert.equal(sent[0].assistant, 'codex')
  assert.equal(sent[0].effort, 'high')
  assert.match(sent[0].nonce, /^[a-f0-9-]{36}$/)
})

test('A6: only the current session and live approval can be answered; double click or expired buttons do nothing', async t => {
  const current = { ...session, busy: true }
  const active = { ...turn, approvals: [{ id: 'a1', text: 'Write report.txt' }] }
  const { mount, calls } = conversation(t, () => { active.approvals = []; return {} }, current, [active])
  const render = mount(composer, { sessionId: session.id })
  render()
  await settle()
  assert.match(render().text, /Studio · \/srv\/api.*Write report\.txt/)
  assert.ok(render().get('Codex CLI · m1 · high').disabled)
  const approve = render().get('Allow once').onClick
  const reject = render().get('Deny').onClick
  approve(); reject()
  await settle()
  assert.doesNotMatch(render().text, /Allow once/)
  reject()
  await settle()
  const decisions = calls.filter(c => c.op === 'answer')
  assert.equal(decisions.length, 1)
  assert.equal(decisions[0].allow, true)
  assert.equal(decisions[0].approvalId, 'a1')
  assert.equal(decisions[0].id, session.id)
  assert.equal(decisions[0].turnId, turn.id)
})

test('A7: an interrupt request is not a confirmed stop; unknown results remain read-only after resume', async t => {
  const current = { ...session, busy: true }, turns = [turn]
  const { mount, calls, poll, opened } = conversation(t, req => {
    if (req.op === 'resume') return { error: 'History unavailable', code: 'history' }
    if (req.op === 'create') return { id: 'nexus-next' }
    return {}
  }, current, turns)
  const render = mount(composer, { sessionId: session.id })
  const row = mount(command, { sessionId: session.id, node: { args: turn.id } })
  render(); row()
  await settle()
  change(render().get('Message'), 'draft')
  await render().get('Stop').onClick()
  assert.equal(calls.find(c => c.op === 'stop').turnId, turn.id)
  assert.match(render().text, /Waiting for confirmation/)
  assert.doesNotMatch(row().text, /Stopped/)
  turns[0] = { ...turn, status: 'unknown' }
  Object.assign(current, { busy: false, readOnly: 'No confirmation' })
  await poll()
  assert.match(row().text, /Outcome unknown/)
  assert.match(render().text, /No confirmation/)
  await render().get('Check remote status').onClick()
  assert.match(render().text, /History unavailable/)
  assert.equal(render().get('Message').value, 'draft')
  assert.ok(render().get('Send').disabled)
  assert.equal(calls.some(c => c.op === 'send'), false)
  await render().get('New session').onClick()
  assert.deepEqual(opened, ['nexus-next'])
})

test('S4: prefer protocol reason codes to host-language diagnostics in English', async t => {
  const locked = { ...session, readOnly: '只读原因', readOnlyCode: 'history' }
  const failed = { ...turn, status: 'failed', events: [{ type: 'error', code: 'rejected', text: '拒绝原因' }] }
  const { mount } = conversation(t, () => ({ error: '主机不可达', code: 'unreachable' }), locked, [failed])
  const render = mount(composer, { sessionId: session.id })
  const row = mount(command, { sessionId: session.id, node: { args: turn.id } })
  render(); row()
  await settle()
  assert.match(render().text, /History unavailable/)
  assert.match(row().text, /Model rejected/)
  await render().get('Check remote status').onClick()
  assert.match(render().text, /Host unreachable/)
  assert.doesNotMatch(render().text + row().text, /只读原因|拒绝原因|主机不可达/)
})

test('A6: connection loss disables existing approval controls without changing confirmed history', async t => {
  let offline = false
  const { mount, calls, poll } = load(t, req => {
    if (req.op === 'state') return registry
    if (offline) throw new Error('network')
    return { session: { ...session, busy: true }, turns: [
      { ...turn, id: 'old', status: 'completed' }, { ...turn, approvals: [{ id: '1', text: 'Read file' }] }] }
  })
  const row = mount(command, { sessionId: session.id, node: { args: 'old' } })
  const render = mount(composer, { sessionId: session.id })
  row(); render()
  await settle()
  const old = render().get('Allow once')
  offline = true
  await poll()
  assert.doesNotMatch(render().text, /Allow once/)
  await old.onClick()
  assert.equal(calls.some(c => c.op === 'answer'), false)
  assert.match(row().text, /Completed/)
})
