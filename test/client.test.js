import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { setImmediate as settle } from 'node:timers/promises'

// Exercise the browser entry via its public slots, React element props and local HTTP boundary.
// No DOM/layout simulation: native dialog focus, theme and host navigation need the DSH browser test.
function load(t, respond = () => ({ hosts: [], projects: [], sessions: [], aliases: [] }), supported = true) {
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
    slots: { spec: name => supported && name === composer ? {kind:'chain',scope:'session'} : undefined,
      inject: (name, register) => { if (supported || name !== composer) register() },
      register: (options, component) => { slots[options.name] = { ...options, component } } },
    uiConversation: { events: { register: def => definitions.push(def) } },
    locale: { register: (key, value) => { dictionaries[key] = value }, bind: ns => key => dictionaries[ns].en[key] },
    get: key => key === 'settingsNavigation' ? { open: target => opened.push(target.section) } : undefined,
    effect: fn => dispose.push(fn()), uiWorkspace: { openSession: id => opened.push(id) },
  })
  t.after(() => dispose.reverse().forEach(fn => fn?.()))
  function mount(name, owner, lang = 'en') {
    const slot = slots[name], instances = new Map()
    // React Activity hides a retained view by disconnecting effects, without dropping hook state.
    function pause() {
      for (const state of instances.values()) for (const h of state) {
        h.cleanup?.()
        delete h.cleanup
        delete h.deps
      }
    }
    dispose.push(pause)
    function render() {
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
    render.pause = pause
    return render
  }
  return { slots, mount, calls, opened, definitions, poll: () => Promise.all([...timers].map(fn => fn())) }
}

const sidebar = 'sidebar.workspaces.header.action', composer = 'conversation.composer.controls', command = 'conversation.chat.commandview'
const env = 'conversation.hero.workspace', settings = 'settings.section'
const chat = 'conversation.chat.node'

test('A9: keep local New Session, elect only Nexus sessions and the nexus command', async t => {
  const { slots, mount } = load(t)
  assert.equal(slots[composer].select({ sessionId: 'local' }), null)
  assert.equal(slots[composer].select({}), null)
  assert.ok(slots[composer].select({ sessionId: 'nexus-123' }))
  assert.equal(mount(composer,{sessionId:'nexus-123',part:'workspace'})().text,'')
  assert.equal(slots[command].key, 'nexus')
  assert.equal(slots['sidebar.session.action'], undefined)
  assert.equal(slots[settings].label(), 'Remote connections')
  const view = mount(env,{renderFactorySlot: name => name},'zh')()
  assert.match(view.text,/workspace.picker/)
  assert.ok(view.get('本地环境'))
})

test('Old host keeps the native picker and warns instead of offering unprotected remote input',async t=>{
  const {slots,mount}=load(t,undefined,false)
  assert.equal(slots[composer],undefined)
  const view=mount(env,{renderFactorySlot: name=>name})()
  assert.match(view.text,/workspace.picker/)
  assert.match(view.text,/Upgrade olumi/)
  assert.ok(slots['conversation.composer'].select({sessionId:'nexus-old'}))
  assert.equal(slots['conversation.composer'].select({sessionId:'local'}),null)
})

const host = { id: 'h1', name: 'Studio', target: 'studio', assistants: { codex: { status: 'ready', version: '1.2' } } }
const project = { id: 'p1', name: 'api', path: '/srv/api', hostId: host.id }
const registry = { hosts: [host], projects: [project], sessions: [], aliases: ['studio'] }
const change = (field, value) => field.onChange({ target: { value } })

test('A3: verify canonical target before pinning an alias and enter it directly',async t=>{
  const {mount,calls,opened}=load(t,req=>req.op==='state'?registry:req.op==='resolve'?{path:'/actual/api'}:
    req.op==='list'?{paths:[]}:req.op==='addProject'?{projectId:'p1'}:{id:'nexus-new'})
  const render=mount(env,{renderFactorySlot:()=>null})
  render();await settle();render().get('Local environment').onClick();await settle()
  render().get('Studio').onClick();render();await settle()
  change(render().get('Remote directory'),'~/api')
  render().get('Select directory').onClick();await settle()
  assert.equal(calls.some(c=>c.op==='addProject'),false)
  assert.equal(render().get('Remote directory').value,'/actual/api')
  render().get('Confirm path').onClick();await settle()
  assert.equal(calls.find(c=>c.op==='addProject').path,'/actual/api')
  assert.equal(calls.find(c=>c.op==='create').projectId,'p1')
  assert.deepEqual(opened,['nexus-new'])
})

test('A4: before sending, switching remote targets keeps the draft and returns to the original local session', async t=>{
  const state={...registry,hosts:[host,{...host,name:'Beta',id:'h2',target:'beta'}],
    projects:[project,{...project,id:'p2',hostId:'h2',path:'/other/api'}]}
  const {mount,opened}=load(t,req=>{
    if(req.op==='state')return state
    if(req.op==='resolve')return {path:req.hostId==='h2'?'/other/api':'/srv/api'}
    if(req.op==='list')return {paths:[]}
    if(req.op==='addProject')return {projectId:req.hostId==='h2'?'p2':'p1'}
    if(req.op==='create')return {id:'nexus-'+req.projectId}
    if(req.op==='session')return {session:{id:req.id,projectId:req.id.slice(6)},turns:[]}
    if(req.op==='catalog')return {models:[{id:'m1'}]}
  })
  const render=mount(env,{useSessions:fn=>fn({byId:{local:{id:'local',retainedBy:{mainView:true}}}}),renderFactorySlot:()=>null})
  render();await settle();render().get('Local environment').onClick();await settle()
  render().get('Studio').onClick();render();await settle();render().get('Select directory').onClick();await settle()
  const first=mount(composer,{sessionId:opened[0],part:'bar'})
  first();await settle();first();await settle();change(first().get('Message'),'unsent')
  first().get('Studio').onClick();await settle();first().get('Beta').onClick();first();await settle()
  first().get('Select directory').onClick();await settle()
  const second=mount(composer,{sessionId:opened[1],part:'bar'})
  second();await settle();second();await settle()
  assert.equal(second().get('Message').value,'unsent')
  second().get('Beta').onClick();await settle();second().get('Local environment').onClick()
  assert.deepEqual(opened,['nexus-p1','nexus-p2','local'])
})

test('R6: recent paths stay on their host, revalidate and ignore a late browse after retry', async t=>{
  const slow=Promise.withResolvers()
  const state={...registry,projects:[project,{...project,id:'p2',hostId:'h2',path:'/not-mine'}]}
  const {mount,calls}=load(t,req=>{
    if(req.op==='state')return state
    if(req.op==='resolve')return req.path===project.path?{error:'missing',code:'path'}:{path:req.path==='~'?'/home':req.path}
    if(req.op==='list')return req.path==='/home'?slow.promise:{paths:['/bin']}
  })
  const render=mount(env,{renderFactorySlot:()=>null})
  render();await settle();render().get('Local environment').onClick();await settle()
  render().get('Studio').onClick();render();await settle()
  assert.doesNotMatch(render().text,/not-mine/)
  render().get(project.path).onClick();await settle()
  assert.match(render().text,/Invalid or inaccessible/)
  render().get('Root').onClick();await settle()
  slow.resolve({paths:['/home/stale']});await settle()
  assert.equal(render().get('Remote directory').value,'/')
  assert.doesNotMatch(render().text,/stale/)
  render().get('bin').onClick();await settle()
  render().get('Up').onClick();await settle()
  assert.equal(render().get('Remote directory').value,'/')
  render().get('Cancel').onClick()
  assert.equal(calls.some(r=>r.op==='create'||r.op==='addProject'),false)
})

test('A1: test and save an SSH alias, show probe status and retest a custom executable', async t => {
  const { calls, mount } = load(t, req => req.op === 'state' ? registry : {})
  const render = mount(settings, {})
  render()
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

test('R3: an SSH failure overrides stale probe results, while missing assistants do not imply a failed connection', async t => {
  const state = { ...registry, hosts: [host,
    { ...host, id: 'h2', name: 'Empty', target: 'empty', connection: 'ready', assistants: { codex: { status: 'missing' } } }] }
  const { calls, mount } = load(t, req => {
    if (req.op === 'state') return state
    if (req.op === 'testHost') {
      state.hosts[0] = { ...host, connection: 'unreachable' }
      return { error: 'Failed', code: 'unreachable' }
    }
  })
  const render = mount(settings, {})
  render(); await settle()
  assert.match(render().text, /SSH not checked/)
  render().get('Retest Codex CLI').onClick(); await settle()
  assert.match(render().text, /Last SSH check failed/)
  const workspace = mount(env, { renderFactorySlot: () => null })
  workspace(); await settle(); workspace().get('Local environment').onClick(); await settle()
  assert.match(workspace().text, /Studio.*Last SSH check failed.*Host unreachable.*Empty.*Last SSH check passed.*Check assistants/)
  assert.deepEqual(calls.filter(c => c.op !== 'state').map(c => c.op), ['testHost'])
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
  const render = mount(sidebar, {})
  render()
  await settle()
  render().get('Remote projects').onClick()
  render().get('Studio · api')
  const pick = mount(env,{renderFactorySlot:()=>null})
  pick().get('Local environment').onClick();await settle()
  pick().get('Studio').onClick();pick();await settle()
  pick().get('Cancel').onClick();pick()
  late.resolve({ paths: ['/from/Studio'] })
  await settle()
  assert.doesNotMatch(pick().text, /from\/Studio/)
  assert.ok(!calls.some(c=>['addProject','create'].includes(c.op)))
  render().get('Build · api').onClick()
  assert.match(render().text, /Earlier/)
  render().get('New session').onClick()
  await settle()
  assert.equal(calls.find(c => c.op === 'create').projectId, 'p2')
  assert.deepEqual(opened, ['nexus-new'])
  render().get('Remote projects').onClick()
  render().get('Build · api').onClick()
  render().get('Remove project').onClick()
  assert.match(render().text, /Earlier/)
  assert.match(render().text,/1 project.*1 session/)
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
  const late = Promise.withResolvers(), recheck = Promise.withResolvers()
  let requests = 0
  const { mount, calls } = conversation(t, req => {
    if (req.op === 'catalog' && req.assistant === 'claude') return { models: [{ id: 'c1' }] }
    if (req.op === 'catalog' && req.assistant === 'agy') return { error: 'Timeout', code: 'timeout' }
    if (req.op === 'catalog') {
      if (++requests === 1) return late.promise
      if (requests === 2) return { models: [{ id: 'm1', name: 'First', efforts: ['high'] }, { id: 'm2', name: 'Second' }] }
      return recheck.promise
    }
    return { error: 'Model rejected', code: 'rejected' }
  })
  const render = mount(composer, { sessionId: session.id })
  render()
  await settle()
  change(render().get('Message'), 'keep this draft')
  assert.deepEqual(calls.filter(c => c.op === 'catalog').map(c => [c.projectId, c.assistant]).sort(),
    [['p1', 'agy'], ['p1', 'claude'], ['p1', 'codex']])
  await settle()
  assert.ok(render().get('Send').disabled)
  render().get('Codex CLI · m1 · high').onClick()
  const dialog = render().nodes.find(node => node.type === 'dialog')
  assert.match(dialog.text, /Studio · \/srv\/api.*Claude Code.*c1.*Google Antigravity CLI.*Connection timed out/)
  render().get('Refresh').onClick()
  render()
  await settle()
  assert.equal(requests, 2)
  late.resolve({ models: [{ id: 'stale', name: 'Stale' }] })
  await settle()
  assert.doesNotMatch(render().text, /Stale/)
  assert.equal(render().get('Reasoning effort').value, 'high')
  render().get('Codex CLI · m2').onClick()
  assert.ok(!render().nodes.some(n => n['aria-label'] === 'Reasoning effort'))
  render().get('Apply').onClick()
  await settle()
  const select = calls.find(c => c.op === 'select')
  assert.equal(select.model, 'm2')
  assert.ok(!('effort' in select))
  assert.match(render().text, /Model rejected/)
  assert.ok(render().get('Apply').disabled)
  recheck.resolve({ models: [{ id: 'm1', efforts: ['high'] }] }); await settle()
  assert.doesNotMatch(render().text, /Second/)
  assert.ok(render().get('Apply').disabled)
  render().get('Cancel').onClick()
  render().get('Codex CLI · m1 · high')
  assert.equal(render().get('Send').disabled, false)
  assert.equal(render().get('Message').value, 'keep this draft')
})

const codexModels = { models: [{ id: 'm1', efforts: ['high'] }, { id: 'm2' }] }
const unavailable = { error: 'Not installed', code: 'missing' }
const enter = { key: 'Enter', nativeEvent: {}, preventDefault() {} }

test('STD01/SPEC02: resuming a retained view revokes every previous catalog and queued action', async t => {
  const second = Promise.withResolvers(), oldAgy = Promise.withResolvers()
  let resumed = false
  const { mount, calls } = conversation(t, req => {
    if (req.op !== 'catalog') return { id: session.id }
    if (req.assistant === 'codex') return resumed ? second.promise : codexModels
    if (req.assistant === 'agy' && !resumed) return oldAgy.promise
    return req.assistant === 'claude' ? { models: [{ id: resumed ? 'new-cli' : 'old-cli' }] } : unavailable
  })
  // Keep the session snapshot subscribed independently, so it cannot mask stale catalog handlers.
  mount(command, { sessionId: session.id, node: { args: turn.id } })()
  const render = mount(composer, { sessionId: session.id })
  render(); await settle(); change(render().get('Message'), 'retained'); await settle()
  const old = render()
  assert.equal(old.get('Send').disabled, false)
  old.get('Codex CLI · m1 · high').onClick()
  const oldApply = render().get('Apply')
  assert.match(render().text, /old-cli/)
  render.pause()
  resumed = true
  render(); await settle()
  assert.doesNotMatch(render().text, /old-cli|m2|Reasoning effort/)
  oldAgy.resolve({ models: [{ id: 'late-cli' }] }); await settle()
  assert.match(render().text, /new-cli/)
  assert.doesNotMatch(render().text, /old-cli|late-cli|m2|Reasoning effort/)
  assert.ok(render().get('Apply').disabled)
  await oldApply.onClick()
  render().get('Cancel').onClick()
  assert.ok(render().get('Send').disabled)
  second.resolve(codexModels); await settle()
  assert.equal(render().get('Send').disabled, false)
  await old.get('Send').onClick()
  old.get('Message').onKeyDown(enter)
  assert.equal(render().get('Message').value, 'retained')
  assert.equal(calls.filter(c => c.op === 'catalog').length, 6)
  assert.ok(!calls.some(c => c.op === 'select' || c.op === 'send'))
})

test('A4: A–B–A checks each directory again, using host then legacy project preference without automatic writes', async t => {
  const first = Promise.withResolvers()
  const a = { id: 'nexus-a', projectId: project.id }, b = { id: 'nexus-b', projectId: 'p2' }
  const state = { hosts: [{ ...host, lastChoice: { assistant: 'codex', model: 'm1', effort: 'high' } },
    { id: 'h2', name: 'Server', assistants: { claude: { status: 'missing' } } }], sessions: [a, b],
    projects: [{ ...project, lastChoice: { assistant: 'codex', model: 'm2' } },
      { ...project, id: 'p2', hostId: 'h2', lastChoice: { assistant: 'claude', model: 'c2' } }] }
  let requests = 0
  const { mount, calls } = load(t, req => {
    if (req.op === 'state') return state
    if (req.op === 'session') return { session: state.sessions.find(s => s.id === req.id), turns: [] }
    if (req.projectId === 'p2') return req.assistant === 'claude' ? { models: [{ id: 'c1' }, { id: 'c2' }] } : unavailable
    if (req.assistant === 'codex') return requests++ ? codexModels : first.promise
    return unavailable
  })
  const owner = { sessionId: a.id, hero: true }, render = mount(composer, owner)
  async function visit(id) {
    owner.sessionId = id
    render(); await settle(); render(); await settle()
  }
  await visit(a.id)
  change(render().get('Message'), 'for A')
  assert.ok(render().get('Send').disabled)
  await visit(b.id)
  assert.equal(render().get('Message').value, '')
  assert.match(render().text, /Server · \/srv\/api.*Claude Code · c2/)
  render().get('Claude Code · c2').onClick()
  assert.ok(render().nodes.some(n => n['aria-label'] === 'Claude Code · c2' && n['aria-pressed']))
  await visit(a.id)
  first.resolve({ models: [{ id: 'obsolete' }] }); await settle()
  assert.equal(render().get('Message').value, 'for A')
  assert.equal(render().get('Send').disabled, false)
  render().get('Codex CLI · m1 · high').onClick()
  assert.equal(render().get('Reasoning effort').value, 'high')
  assert.doesNotMatch(render().text, /obsolete|c2|Server/)
  assert.equal(requests, 2)
  assert.ok(calls.every(c => ['session', 'state', 'catalog'].includes(c.op)))
})

test('A4/A6: first verified choice stays stable, is selected only on submit and never sent if selection fails', async t => {
  const delayed = Promise.withResolvers()
  const fresh = { id: session.id, projectId: project.id, hasHistory: false }
  const { mount, calls } = conversation(t, req => {
    if (req.op === 'catalog') return req.assistant === 'codex' ? delayed.promise :
      req.assistant === 'claude' ? { models: [{ id: 'c1' }] } : unavailable
    if (req.op === 'select') {
      if (calls.filter(c => c.op === 'select').length === 1) return { error: 'Selection failed', code: 'rejected' }
      Object.assign(fresh, { assistant: req.assistant, model: req.model })
      return { id: fresh.id }
    }
    return { turnId: 'turn-1' }
  }, fresh)
  const render = mount(composer, { sessionId: fresh.id, hero: true })
  render(); await settle()
  change(render().get('Message'), 'say hello'); await settle()
  render().get('Claude Code · c1')
  delayed.resolve(codexModels); await settle()
  render().get('Claude Code · c1')
  const writes = () => calls.filter(c => c.op === 'send' || c.op === 'select')
  assert.deepEqual(writes(), [])
  await render().get('Send').onClick()
  assert.deepEqual(writes().map(c => c.op), ['select'])
  assert.match(render().text, /Model rejected/)
  assert.equal(render().get('Message').value, 'say hello')
  render().get('Message').onKeyDown(enter); await settle()
  assert.deepEqual(writes().map(c => [c.op, c.id, c.assistant, c.model, c.effort]), [
    ['select', session.id, 'claude', 'c1', undefined], ['select', session.id, 'claude', 'c1', undefined],
    ['send', session.id, 'claude', 'c1', undefined],
  ])
  assert.equal(writes().at(-1).text, 'say hello')
})

test('A4/A5: refresh immediately revokes the old model for both input paths, even for queued handlers', async t => {
  const after = Promise.withResolvers()
  let refreshed = false
  const { mount, calls } = conversation(t, req => {
    if (req.op === 'catalog') return req.assistant !== 'codex' ? unavailable : refreshed ? after.promise : codexModels
    return { turnId: 'wrong' }
  })
  const render = mount(composer, { sessionId: session.id })
  render(); await settle(); change(render().get('Message'), 'wait'); await settle()
  const old = render()
  assert.equal(old.get('Send').disabled, false)
  old.get('Codex CLI · m1 · high').onClick()
  const oldApply = render().get('Apply')
  refreshed = true
  render().get('Refresh').onClick()
  assert.ok(render().get('Apply').disabled)
  await oldApply.onClick()
  render().get('Cancel').onClick()
  await old.get('Send').onClick()
  old.get('Message').onKeyDown(enter)
  after.resolve({ models: [{ id: 'replacement' }] }); await settle()
  assert.ok(render().get('Send').disabled)
  assert.match(render().text, /Previous selection unavailable/)
  assert.equal(render().get('Message').value, 'wait')
  assert.ok(!calls.some(c => c.op === 'select' || c.op === 'send'))
})

test('SPEC01: rejected select or send rechecks a withdrawn model without falling back or resending', async t => {
  for (const rejected of ['select', 'send']) {
    const lookup = Promise.withResolvers()
    let revoked = false
    const current = rejected === 'select' ? { id: session.id, projectId: project.id } : session
    const { mount, calls } = conversation(t, req => {
      if (req.op === 'catalog') {
        if (req.assistant === 'codex') return revoked ? lookup.promise : codexModels
        return revoked ? { models: [{ id: 'fallback' }] } : unavailable
      }
      revoked = true
      return { error: 'Withdrawn', code: 'rejected' }
    }, current)
    const render = mount(composer, { sessionId: session.id })
    render(); await settle(); change(render().get('Message'), 'preserved'); await settle()
    await render().get('Send').onClick()
    assert.ok(render().get('Send').disabled, rejected)
    await render().get('Send').onClick()
    render().get('Message').onKeyDown(enter)
    lookup.resolve({ models: [{ id: 'replacement' }] }); await settle()
    assert.match(render().text, /Previous selection unavailable/)
    assert.equal(render().get('Message').value, 'preserved')
    assert.ok(render().get('Send').disabled)
    render().get('Message').onKeyDown(enter)
    assert.deepEqual(calls.filter(c => ['select', 'send'].includes(c.op)).map(c => c.op), [rejected])
    assert.equal(calls.filter(c => c.op === 'catalog').length, 6)
  }
})

test('STD02/SPEC04: slow selection locks every dialog exit until the server confirms', async t => {
  const pending = Promise.withResolvers(), current = { ...session }
  const { mount, calls } = conversation(t, req => req.op === 'catalog'
    ? req.assistant === 'codex' ? codexModels : unavailable
    : pending.promise, current)
  const render = mount(composer, { sessionId: session.id })
  render(); await settle(); change(render().get('Message'), 'stay'); await settle()
  render().get('Codex CLI · m1 · high').onClick()
  render().get('Codex CLI · m2').onClick()
  const applied = render().get('Apply').onClick()
  const dialog = render()
  for (const control of ['Close', 'Cancel', 'Manage remote connections', 'Refresh', 'Apply']) {
    assert.ok(dialog.get(control).disabled, control)
  }
  dialog.nodes.find(n => n.type === 'dialog').onCancel({ preventDefault() {} })
  assert.ok(render().get('Cancel').disabled)
  assert.ok(render().get('Send').disabled)
  Object.assign(current, { model: 'm2', effort: undefined })
  pending.resolve({ id: current.id }); await applied
  assert.ok(!render().nodes.some(n => n.type === 'dialog'))
  render().get('Codex CLI · m2')
  assert.equal(render().get('Message').value, 'stay')
  assert.equal(calls.filter(c => c.op === 'select').length, 1)
})

test('A6: cancel or explicitly confirm a new session without forwarding history or old options', async t => {
  const state = { ...registry, hosts: [{ ...host, assistants: { ...host.assistants, claude: { status: 'ready' }, agy: { status: 'login' } } }] }
  const next = { id: 'nexus-new', projectId: project.id, assistant: 'claude', hasHistory: false }
  const { mount, calls, opened } = load(t, req => {
    if (req.op === 'state') return { ...state, sessions: [session, next] }
    if (req.op === 'session') return { session: req.id === next.id ? next : session, turns: [] }
    if (req.op === 'catalog') return req.assistant === 'codex' ? codexModels :
      req.assistant === 'claude' ? { models: [] } : { error: 'Not signed in', code: 'login' }
    return req.confirm ? { id: next.id } : { error: 'New session required', code: 'confirm' }
  })
  const render = mount(composer, { sessionId: session.id })
  render()
  await settle()
  change(render().get('Message'), 'stay here')
  await settle()
  for (const action of ['Cancel', 'Start new session']) {
    render().get('Codex CLI · m1 · high').onClick()
    assert.match(render().text, /Google Antigravity CLI.*Sign in to the assistant/)
    render().get('Claude Code · Remote default').onClick()
    assert.doesNotMatch(render().text, /Reasoning effort/)
    await render().get('Apply').onClick()
    assert.match(render().text, /History stays/)
    assert.deepEqual(opened, [])
    await render().get(action).onClick()
    assert.equal(render().get('Message').value, 'stay here')
  }
  assert.deepEqual(opened, ['nexus-new'])
  const writes = calls.filter(c => c.op === 'select' && c.confirm)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].assistant, 'claude')
  for (const key of ['text', 'model', 'effort', 'history']) assert.ok(!(key in writes[0]))
  const reopened = mount(composer, { sessionId: opened[0] })
  reopened(); await settle()
  assert.equal(reopened().get('Message').value, 'stay here')
  assert.ok(!calls.some(c => c.op === 'send'))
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
  render().get('Codex CLI · Remote default').onClick()
  assert.equal(render().get('Apply').disabled, false)
  await render().get('Apply').onClick()
  const selection = calls.find(c => c.op === 'select')
  assert.ok(!('model' in selection) && !('effort' in selection))
})

test('A5: query failures are not defaults; no target can send until a refreshed protocol allows a model', async t => {
  let restored = false
  const fresh = { id: session.id, projectId: project.id }
  const { mount, calls } = conversation(t, req => {
    if (req.op === 'catalog' && restored) return req.assistant === 'codex' ? { ...codexModels, manual: true } : unavailable
    return req.assistant === 'codex' ? { error: 'Timeout', code: 'timeout' } :
      req.assistant === 'claude' ? { error: 'No data', code: 'unknown' } : unavailable
  }, fresh)
  const render = mount(composer, { sessionId: session.id })
  render(); await settle()
  change(render().get('Message'), 'not yet'); await settle()
  assert.match(render().text, /No assistant available/)
  assert.ok(render().get('Send').disabled)
  await render().get('Send').onClick()
  render().get('Message').onKeyDown(enter)
  render().get('Choose assistant and model').onClick()
  assert.match(render().text, /Codex CLI.*Connection timed out.*Claude Code.*Cannot load models/)
  assert.doesNotMatch(render().text, /Remote default|Enter model ID|Outcome unknown/)
  assert.ok(render().get('Apply').disabled)
  assert.ok(render().get('Manage remote connections'))
  restored = true
  render().get('Refresh').onClick(); render(); await settle()
  assert.doesNotMatch(render().text, /Enter model ID/)
  render().get('Cancel').onClick()
  assert.equal(render().get('Message').value, 'not yet')
  assert.equal(render().get('Send').disabled, false)
  assert.ok(calls.every(c => ['catalog', 'session', 'state'].includes(c.op)))
})

test('A5: a stale effort cannot fall back; manual IDs require explicit support and an empty catalog', async t => {
  const state = { ...registry, hosts: [{ ...host, lastChoice: { assistant: 'codex', model: 'm1', effort: 'retired' } }] }
  const fresh = { id: session.id, projectId: project.id }
  const { mount, calls } = conversation(t, req => {
    if (req.op === 'catalog') return req.assistant === 'codex' ? { ...codexModels, manual: true } :
      req.assistant === 'claude' ? { models: [], manual: true } : { models: [] }
    return { id: fresh.id }
  }, fresh, [], state)
  const render = mount(composer, { sessionId: fresh.id })
  render(); await settle()
  change(render().get('Message'), 'stay'); await settle()
  assert.match(render().text, /Previous selection unavailable/)
  assert.ok(render().get('Send').disabled)
  render().get('Message').onKeyDown(enter)
  render().get('Codex CLI · m1 · retired').onClick()
  assert.ok(render().get('Apply').disabled)
  assert.equal(render().nodes.filter(n => n.type === 'input' && n['aria-label'] === 'Enter model ID').length, 1)
  change(render().get('Enter model ID'), '-not-allowed')
  assert.ok(render().get('Apply').disabled)
  change(render().get('Enter model ID'), 'provider/model:1')
  assert.equal(render().get('Apply').disabled, false)
  assert.doesNotMatch(render().text, /Reasoning effort/)
  await render().get('Apply').onClick()
  const chosen = calls.find(c => c.op === 'select')
  assert.equal(chosen.assistant, 'claude')
  assert.equal(chosen.model, 'provider/model:1')
  assert.ok(!('effort' in chosen))
  assert.ok(!calls.some(c => c.op === 'send'))
})

test('A5: a remembered remote default must be verified before showing it or enabling send', async t => {
  const fresh = { id: session.id, projectId: project.id }
  const state = { ...registry, hosts: [{ ...host, lastChoice: { assistant: 'claude' } }] }
  const { mount } = conversation(t, req => req.assistant === 'codex' ? codexModels : unavailable, fresh, [], state)
  const render = mount(composer, { sessionId: fresh.id })
  render(); await settle()
  change(render().get('Message'), 'verify first')
  assert.doesNotMatch(render().text, /Remote default/)
  await settle()
  assert.match(render().text, /Previous selection unavailable/)
  assert.doesNotMatch(render().text, /Remote default/)
  assert.ok(render().get('Send').disabled)
})

test('S1/S3: IME and Shift+Enter do not send; double submit sends one bound nonce and preserves an unacknowledged draft', async t => {
  const response = Promise.withResolvers()
  const { mount, calls } = conversation(t, req => req.op === 'catalog' ? codexModels : response.promise)
  const render = mount(composer, { sessionId: session.id })
  render()
  await settle()
  change(render().get('Message'), 'check tests')
  await settle()
  const input = render().get('Message')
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

test('SPEC01: late rejection rechecks the rolled-back choice before allowing retry', async t => {
  const delayed = Promise.withResolvers(), turns = []
  const current = { ...session, model: 'm2', effort: undefined }
  const { mount, calls, poll } = conversation(t, req => {
    if (req.op === 'catalog') return req.assistant !== 'codex' ? unavailable : turns.length ? delayed.promise : codexModels
    current.busy = true
    turns.push({ ...turn, model: 'm2', text: req.text })
    return { turnId: turn.id }
  }, current, turns)
  const render = mount(composer, { sessionId: current.id })
  render(); await settle(); change(render().get('Message'), 'original'); await settle()
  const submitted = render().get('Send').onClick()
  change(render().get('Message'), 'edited before acknowledgement')
  await submitted
  render()
  Object.assign(current, session, { busy: false })
  turns[0].status = 'failed'
  turns[0].events = [{ type: 'error', code: 'rejected' }]
  await poll(); render()
  render().get('Codex CLI · m1 · high')
  assert.ok(render().get('Send').disabled)
  assert.equal(render().get('Message').value, 'edited before acknowledgement')
  render().get('Message').onKeyDown(enter)
  delayed.resolve({ models: [{ id: 'm1', efforts: ['high'] }] }); await settle()
  assert.equal(render().get('Send').disabled, false)
  assert.equal(calls.filter(c => c.op === 'send').length, 1)
})

test('A6/A7: rejected or uncertain turns restore only the submitted draft, never a previous turn or another draft', async t => {
  const current = { ...session }, turns = [{ ...turn, status: 'failed' }]
  const { mount, calls, poll } = conversation(t, req => {
    if (req.op === 'catalog') return req.assistant === 'codex' ? codexModels : unavailable
    if (req.op === 'select') {
      Object.assign(current, { model: req.model, effort: req.effort })
      return { id: session.id }
    }
    const turnId = `new-${turns.length}`
    turns.push({ ...turn, id: turnId, model: req.model, text: req.text })
    current.busy = true
    return { turnId }
  }, current, turns)
  const render = mount(composer, { sessionId: session.id })
  render(); await settle(); render(); await settle()
  assert.equal(render().get('Message').value, '')
  render().get('Codex CLI · m1 · high').onClick()
  render().get('Codex CLI · m2').onClick()
  await render().get('Apply').onClick()
  for (const text of ['rejected', 'edited', 'unknown']) {
    change(render().get('Message'), text)
    await render().get('Send').onClick()
    assert.equal(render().get('Message').value, '')
    if (text === 'edited') change(render().get('Message'), 'new draft')
    turns.at(-1).status = text === 'unknown' ? 'unknown' : 'failed'
    Object.assign(current, session, { busy: false })
    if (text === 'unknown') Object.assign(current, { readOnly: 'lost', readOnlyCode: 'unknown' })
    await poll(); render()
    assert.equal(render().get('Message').value, text === 'edited' ? 'new draft' : text)
    render().get('Codex CLI · m1 · high')
  }
  assert.match(render().text, /Outcome unknown/)
  render().get('Message').onKeyDown(enter)
  assert.deepEqual(calls.filter(c => c.op === 'send').map(c => [c.model, c.effort]),
    [['m2', undefined], ['m1', 'high'], ['m1', 'high']])
})

test('A6: only the current session and live approval can be answered; double click or expired buttons do nothing', async t => {
  const current = { ...session, busy: true }
  const active = { ...turn, approvals: [{ id: 'a1', text: 'Write report.txt' }] }
  const { mount, calls } = conversation(t, req => {
    if (req.op === 'catalog') return codexModels
    if (req.op === 'answer') active.approvals = []
    return {}
  }, current, [active])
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

test('A7: a lost approval response stays uncertain across navigation until checked; no automatic retry', async t => {
  const other = { ...session, id: 'nexus-two' }
  const { mount, calls } = load(t, req => {
    if (req.op === 'state') return registry
    if (req.op === 'catalog') return req.assistant === 'codex' ? codexModels : unavailable
    if (req.op === 'answer') throw new Error('connection lost')
    return { session: { ...(req.id === session.id ? session : other), busy: true },
      turns: [{ ...turn, approvals: [{ id: req.id, text: 'Read file' }] }] }
  })
  const owner = { sessionId: session.id }, render = mount(composer, owner)
  render(); await settle()
  change(render().get('Message'), 'never resend')
  await render().get('Allow once').onClick()
  assert.match(render().text, /Outcome unknown/)
  assert.doesNotMatch(render().text, /Allow once/)
  owner.sessionId = other.id
  render(); await settle()
  assert.equal(render().get('Allow once').disabled, false)
  owner.sessionId = session.id
  render(); await settle()
  assert.equal(render().get('Message').value, 'never resend')
  assert.doesNotMatch(render().text, /Allow once/)
  await render().get('Refresh').onClick()
  assert.equal(render().get('Allow once').disabled, false)
  assert.deepEqual(calls.filter(c => c.op === 'answer').map(c => c.approvalId), [session.id])
})
