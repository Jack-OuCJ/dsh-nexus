window.__ModuleLoader__.load({ id: 'dsh-nexus', factory(require) {
  const { createElement: h, useEffect, useRef, useState, useSyncExternalStore } = require('react')
  const ns = 'nexus'
  const labels = {
    connections: ['远端连接', 'Remote connections'], manage: ['管理远端连接', 'Manage remote connections'],
    hint: ['管理 SSH 主机与编程助手，不用于设备配对。', 'Manage SSH hosts and coding assistants here, separately from device pairing.'],
    upgrade: ['请升级 olumi 以使用远端环境', 'Upgrade olumi to use remote environments'],
    local: ['本地环境', 'Local environment'], environment: ['选择环境', 'Choose environment'],
    projects: ['远端项目', 'Remote projects'], projectCount: [' 个项目', ' project(s)'], sessionCount: [' 个会话', ' session(s)'],
    empty: ['选择远端环境和工作目录后，项目会显示在这里。', 'Choose a remote environment and directory to add a project.'],
    recent: ['最近目录', 'Recent directories'], home: ['主目录', 'Home'], root: ['根目录', 'Root'], up: ['上一级', 'Up'],
    directory: ['选择工作目录', 'Choose working directory'], current: ['当前目录', 'Current directory'],
    verified: ['上次 SSH 连接成功', 'Last SSH check passed'], attention: ['需检查助手', 'Check assistants'],
    unchecked: ['暂无 SSH 检测记录', 'SSH not checked'], failedCheck: ['上次 SSH 连接失败', 'Last SSH check failed'],
    loading: ['正在加载…', 'Loading…'],
    busy: ['处理中…', 'Working…'], cancel: ['取消', 'Cancel'], close: ['关闭', 'Close'],
    host: ['主机', 'Host'], newHost: ['添加主机', 'Add host'], editHost: ['编辑主机', 'Edit host'],
    name: ['显示名称', 'Display name'], target: ['SSH 目标', 'SSH target'],
    targetHint: ['选择 SSH 别名或输入 user@host', 'Select an SSH alias or enter user@host'],
    executable: ['助手绝对路径（可选）', 'Absolute executable paths (optional)'],
    save: ['测试并保存', 'Test and save'], retest: ['重新测试', 'Retest'],
    ready: ['可用', 'Ready'], missing: ['未安装', 'Not installed'], login: ['未登录', 'Not signed in'],
    unsupported: ['版本不支持', 'Unsupported version'], unknown: ['状态未知', 'Status unknown'],
    timeout: ['助手检测超时', 'Assistant check timed out'],
    disconnected: ['连接已中断，请核对状态。', 'Connection lost. Check the current state.'],
    refresh: ['刷新', 'Refresh'],
    path: ['远端目录', 'Remote directory'], browse: ['前往', 'Go'], saveProject: ['选择此目录', 'Select directory'],
    resolved: ['路径已解析为以下目录，请再次确认。', 'The path resolves to this directory. Confirm to continue.'], confirmPath: ['确认路径', 'Confirm path'],
    noDirs: ['没有子目录', 'No subdirectories'], newSession: ['新建会话', 'New session'],
    removeProject: ['移除项目', 'Remove project'], removeHost: ['移除主机', 'Remove host'],
    unlink: ['解除关联', 'Remove association'],
    impact: ['以下项目将解除关联，会话转为只读。不会删除远端文件或历史。',
      'These projects will be unlinked and their sessions made read-only. Remote files and history will not be deleted.'],
    history: ['Nexus 会话', 'Nexus sessions'],
    exclusive: ['无法确认其他客户端是否正在使用远端会话，因此只列出 Nexus 创建的会话。',
      'Only Nexus sessions are listed. Other remote sessions may be in use by another client.'],
    running: ['运行中', 'Running'], stopped: ['已停止', 'Stopped'], failed: ['执行失败', 'Failed'],
    completed: ['已完成', 'Completed'], uncertain: ['结果未知', 'Outcome unknown'],
    usage: ['远端用量', 'Remote usage'], tool: ['远端工具', 'Remote tool'],
    default: ['远端默认', 'Remote default'], missingTurn: ['找不到对应的远端轮次。', 'Remote turn unavailable.'],
    choose: ['选择助手和模型', 'Choose assistant and model'], assistant: ['助手', 'Assistant'],
    model: ['模型', 'Model'], effort: ['推理强度', 'Reasoning effort'], apply: ['应用', 'Apply'],
    manual: ['输入模型 ID', 'Enter model ID'], pick: ['请选择模型', 'Select a model'],
    unavailable: ['没有可用助手，请在主机设置中重新测试。', 'No assistant available. Retest in host settings.'],
    invalidChoice: ['原选择已失效，请重新选择。', 'Previous selection unavailable. Choose again.'],
    reset: ['清除失效选择', 'Reset selection'],
    detached: ['项目已解除关联', 'Project unlinked'],
    start: ['另开会话', 'Start new session'], confirm: ['需要另开会话。历史只保留在原会话，不会发给新助手。',
      'This change needs a new session. History stays in the original session and is not forwarded.'],
    message: ['消息', 'Message'], send: ['发送', 'Send'],
    placeholder: ['输入消息，Shift + Enter 换行', 'Message the remote assistant · Shift + Enter for a new line'],
    permission: ['请求远端操作权限', 'Remote approval required'], allow: ['允许本次', 'Allow once'], deny: ['拒绝', 'Deny'],
    stop: ['停止', 'Stop'], stopping: ['等待远端确认停止…', 'Waiting for confirmation…'],
    resume: ['核对远端状态', 'Check remote status'], readOnly: ['只读', 'Read-only'],
    err_invalid: ['请核对主机、路径和选项。', 'Check the host, directory and options.'],
    'err_host-key': ['主机密钥未受信或已改变，请先用系统 SSH 核实。', 'Host key untrusted or changed. Verify it with system SSH first.'],
    err_auth: ['SSH 认证失败，请检查系统 SSH 配置。', 'Authentication failed. Check your system SSH configuration.'],
    err_timeout: ['连接超时。', 'Connection timed out.'], err_unreachable: ['主机不可达。', 'Host unreachable.'],
    err_missing: ['找不到目标或可执行文件。', 'Target or executable not found.'],
    err_path: ['目录无效或无法访问。', 'Invalid or inaccessible directory.'],
    err_storage: ['无法保存最新进度，请检查磁盘空间。', 'Cannot save progress. Check disk space.'],
    err_identity: ['远端绑定已改变，请重新登记。', 'Remote binding changed. Register it again.'],
    err_login: ['请先在远端登录助手。', 'Sign in to the assistant on the remote host.'],
    err_unsupported: ['当前版本不支持此协议。', 'This version does not support the protocol.'],
    'err_new-session': ['此会话不支持切换模型或档位。已保留原选择，请另开会话。',
      'This session cannot switch model or effort. The previous selection was kept. Start a new session.'],
    err_history: ['无法恢复远端历史，原会话保留为只读。', 'History unavailable. The original session is read-only.'],
    err_busy: ['目标正在使用，请稍后重试。', 'Target busy. Try again later.'],
    err_rejected: ['远端拒绝请求，请检查模型、档位与登录状态。', 'Model rejected or unavailable. Check model, effort and sign-in.'],
    err_unknown: ['执行结果未知，未重发请求。请核对远端状态或新建会话。', 'Outcome unknown. Nothing was resent. Check the remote status or start a new session.'],
    err_protocol: ['助手协议异常。', 'Assistant protocol error.'], err_stale: ['请求已过期，请刷新。', 'Request expired. Refresh to continue.'],
    err_duplicate: ['主机名称、项目或请求已存在。', 'Host name, project or request already exists.'], err_closed: ['连接已关闭。', 'Connection closed.'],
    err_readonly: ['此会话只读，请新建会话。', 'Session is read-only. Start a new session.'],
    catalogFailed: ['无法查询模型。请刷新或检查远端连接。', 'Cannot load models. Refresh or check the remote connection.'],
    catalogSettings: ['管理远端连接', 'Manage remote connections'],
    invalidId: ['请输入有效的模型 ID，或选择远端默认。', 'Enter a valid model ID or choose the remote default.'],
    modelEffort: ['跟随模型', 'Model default'],
  }
  const dictionaries = Object.fromEntries(['zh', 'en'].map((lang, i) => [lang,
    Object.fromEntries(Object.entries(labels).map(([key, value]) => [key, value[i]]))]))
  const remote = id => typeof id === 'string' && id.startsWith('nexus-')
  const names = { codex: 'Codex CLI', claude: 'Claude Code', agy: 'Google Antigravity CLI' }
  const css = `
    .nx { --nx-text:var(--dsw-alias-label-primary); --nx-muted:var(--dsw-alias-label-secondary);
      --nx-base:var(--dsw-alias-bg-base); --nx-accent:var(--dsw-alias-brand-primary);
      --nx-line:var(--dsw-alias-border-l3); --nx-hover:var(--dsw-alias-interactive-bg-hover);
      min-width:0; color:var(--nx-text); font-size:14px; line-height:1.55; overflow-wrap:anywhere }
    .nx,.nx * { box-sizing:border-box }
    .nx-env { order:-1; flex:0 1 auto; min-width:0; max-width:42% }
    .nx .nx-btn.nx-chip { min-height:28px; padding:4px 8px; font-size:13px; white-space:nowrap; overflow:hidden }
    .nx .nx-chip .nx-row { min-width:0; flex-wrap:nowrap; gap:5px }
    .nx .nx-chip svg { flex:none }
    .nx .nx-switch { gap:4px; margin-bottom:6px; padding-right:min(26%,144px) }
    .nx .nx-switch .nx-chip { max-width:48%; background:var(--dsw-alias-bg-layer-1); border:1px solid var(--nx-line) }
    .nx .nx-chip:hover { background:var(--nx-hover) }
    .nx-settings { display:grid; gap:16px; padding-block:8px 24px }
    .nx .nx-item { border-bottom:1px solid var(--nx-line); padding-block:8px }
    .nx .nx-path { text-align:left; overflow-wrap:anywhere; user-select:text }
    .nx .nx-browse { max-height:32dvh; overflow:auto; border-block:1px solid var(--nx-line); padding-block:6px }
    .nx .nx-browse .nx-btn { display:flex }
    .nx .nx-place { display:flex; align-items:end; gap:8px; min-width:0 }
    .nx .nx-place label { flex:1 }
    .nx .nx-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap }
    .nx .nx-end { justify-content:flex-end }
    .nx .nx-col { display:grid; grid-template-columns:minmax(0,1fr); gap:16px }
    .nx .nx-grow { min-width:0; flex:1 }
    .nx .nx-muted { font-size:13px; color:var(--nx-muted) }
    .nx [role=alert] { color:var(--dsw-alias-state-error-primary) }
    .nx .nx-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; border:0;
      min-height:34px; padding:6px 10px; border-radius:8px; font:inherit; color:inherit;
      background:transparent; cursor:pointer; max-width:100% }
    .nx .nx-nav { width:100%; justify-content:flex-start; text-align:left; padding-inline:8px }
    .nx .nx-list { max-height:28dvh; overflow:auto; padding:3px }
    .nx .nx-clip { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
    .nx .nx-nav svg { flex:none; color:var(--nx-muted) }
    .nx .nx-nav[aria-current] { font-weight:600 }
    .nx .nx-btn:hover:not(:disabled),.nx .nx-btn[aria-current] { background:var(--nx-hover) }
    .nx .nx-btn:disabled { cursor:default; opacity:.5 }
    .nx .nx-btn.nx-primary { background:var(--dsw-alias-button-primary-fill); color:var(--nx-base); font-weight:600 }
    .nx .nx-btn.nx-primary:hover:not(:disabled) { background:var(--dsw-alias-button-primary-hover) }
    .nx .nx-field { display:grid; grid-template-columns:minmax(0,1fr); gap:5px; font-size:13px }
    .nx .nx-field :is(input,select) { min-width:0; width:100%; font:inherit; font-size:14px; padding:8px 10px;
      background:var(--dsw-alias-bg-layer-1); color:inherit; border:1px solid var(--nx-line); border-radius:8px }
    .nx .nx-field :disabled { color:var(--nx-muted) }
    .nx :is(.nx-btn,input,textarea,select,summary):focus-visible { outline:2px solid var(--nx-accent); outline-offset:1px }
    .nx dialog { width:min(480px,calc(100vw - 32px)); max-height:calc(100dvh - 40px); margin:auto;
      padding:20px; color:var(--nx-text); background:var(--nx-base); border:1px solid var(--nx-line);
      border-radius:16px; overflow:auto; overscroll-behavior:contain; font:inherit }
    .nx dialog::backdrop { background:color-mix(in srgb,var(--nx-text) 25%,transparent) }
    .nx dialog h2 { margin:0; font-size:17px; font-weight:600 }
    .nx progress { display:block; width:100%; height:5px; accent-color:var(--nx-accent) }
    .nx.nx-turn { width:100%; font-size:15px; line-height:1.65; padding-block:12px; user-select:text }
    .nx .nx-message { white-space:pre-wrap; margin:8px 0; overflow-wrap:anywhere }
    .nx.nx-user { width:fit-content; max-width:88%; padding:10px 16px; border-radius:16px;
      white-space:pre-wrap; background:var(--dsw-alias-bg-layer-2); margin:12px 0 4px auto; user-select:text }
    .nx summary { cursor:pointer; font-size:13px; color:var(--nx-muted) }
    .nx pre { white-space:pre-wrap; word-break:break-word; font-size:13px; max-height:32dvh;
      overflow:auto; padding:12px; border-radius:8px; background:var(--dsw-alias-bg-layer-2); margin:6px 0 }
    .nx.nx-composer { width:min(calc(100% - 2 * var(--dsh-composer-side-clearance,16px)),var(--dsh-composer-card-max-width,800px));
      margin:8px auto; min-width:0 }
    .nx .nx-target { white-space:pre-wrap; font-size:13px; margin:0 12px 8px; max-height:12dvh; overflow:auto; user-select:text }
    .nx-switch + .nx-target { padding-right:min(26%,144px) }
    .nx .nx-card { border:1px solid var(--nx-line); border-radius:20px; padding:10px; background:var(--nx-base);
      box-shadow:0 2px 18px color-mix(in srgb,var(--nx-text) 6%,transparent) }
    .nx .nx-model { color:var(--nx-muted); font-size:13px; max-width:calc(100% - 52px) }
    .nx .nx-model::after { content:''; width:6px; height:6px; flex:none; border:solid currentColor;
      border-width:0 1px 1px 0; transform:translateY(-2px) rotate(45deg) }
    .nx .nx-card textarea { display:block; width:100%; resize:none; field-sizing:content; min-height:58px;
      max-height:min(30dvh,336px); font:inherit; font-size:15px; color:var(--nx-text); padding:4px 6px; border:0;
      background:transparent; border-radius:10px; margin-bottom:8px }
    .nx .nx-btn.nx-send { border-radius:50%; padding:0; width:36px; height:36px; min-height:36px;
      background:var(--dsw-alias-brand-primary-new-colorprimary-new-color); color:var(--dsw-alias-bg-base) }
    .nx .nx-approvals { max-height:36dvh; overflow:auto; padding:6px }
    .nx .nx-approvals section { border-left:2px solid var(--nx-accent); padding:4px 12px; margin:0 0 8px }
    .nx .nx-approvals pre { max-height:18dvh; unicode-bidi:isolate }
    .nx .nx-catalogs { max-height:40dvh; overflow:auto; padding:3px }
    .nx .nx-catalogs section + section { margin-top:16px }
    .nx .nx-catalogs .nx-btn[aria-pressed=true] { background:var(--nx-hover); font-weight:600 }
    .nx .nx-catalog-target { white-space:pre-wrap; user-select:text; max-height:12dvh; overflow:auto }
    @media (pointer:coarse) { .nx .nx-btn { min-height:44px } }
  `
  function icon(path) {
    return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', stroke: 'currentColor', fill: 'none',
      strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: path }))
  }
  function projectName(data, project) {
    return `${data.hosts.find(h => h.id === project.hostId)?.name} · ${project.name}`
  }
  function selection(t, item) {
    return [names[item.assistant], item.model || t('default'), item.effort].filter(Boolean).join(' · ')
  }
  function diagnostic(t, code, fallback) {
    const key = `err_${code}`
    return Object.hasOwn(labels, key) ? t(key) : fallback || t('disconnected')
  }
  function button(label, onClick, className = '', disabled = false, props = {}) {
    return h('button', { type: 'button', className: `nx-btn ${className}`, onClick, disabled, ...props }, label)
  }
  function field(label, value, set, props = {}, options) {
    const attr = { 'aria-label': label, value, onChange: e => set(e.target.value), ...props }
    return h('label', { className: 'nx-field' }, label, options
      ? h('select', attr, options.map(([id, text, disabled]) => h('option', { key: id, value: id, disabled }, text)))
      : h('input', attr))
  }
  function Dialog({ title, close, t, children, locked }) {
    const ref = useRef(null)
    useEffect(() => {
      const el = ref.current
      const previous = el?.ownerDocument.activeElement
      el?.showModal()
      return () => { el?.close(); if (previous?.isConnected) previous.focus({preventScroll:true}) }
    }, [])
    return h('dialog', { ref, 'aria-label': title, onCancel: e => { e.preventDefault(); if (!locked) close() } },
      h('div', { className: 'nx-col' }, h('div', { className: 'nx-row' }, h('h2', { className: 'nx-grow' }, title),
        button('×', close, '', locked, { 'aria-label': t('close') })), children))
  }
  function useAction(t) {
    const lock = useRef(false)
    const alive = useRef(false)
    useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
    const [busy, pending] = useState(false)
    const [error, fail] = useState('')
    async function run(action) {
      if (lock.current || !alive.current) return
      lock.current = true
      pending(true)
      fail('')
      try { await action(() => alive.current) } catch (e) { fail(diagnostic(t, e.code)) }
      finally { lock.current = false; pending(false) }
    }
    return { busy, run, feedback: busy ? h('progress', { 'aria-label': t('busy') }) : error && h('div', { role: 'alert' }, error) }
  }

  function apply(ctx) {
    ctx.effect(() => ctx.locale.register(ns, dictionaries), 'Nexus: translations')
    const controller = new AbortController()
    ctx.effect(() => () => controller.abort(), 'Nexus: cancel requests')
    async function request(op, params = {}) {
      const response = await fetch('/api/nexus', { method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-Nexus': '1' }, body: JSON.stringify({ op, ...params }) })
      const result = await response.json()
      if (!response.ok || result.error) throw Object.assign(new Error(result.error), { code: result.code })
      return result
    }
    // A composer and every command row in its transcript subscribe to the same local read.
    // Only the latest response may publish; writes never enter this refresh loop.
    function snapshot(read, interval) {
      const listeners = new Set()
      let state = {}, version = 0, timer
      async function refresh() {
        clearTimeout(timer)
        const ticket = ++version
        let next
        try { next = { data: await read() } } catch (error) { next = { ...state, error } }
        if (version !== ticket || controller.signal.aborted) return
        state = next
        listeners.forEach(fn => fn())
        if (listeners.size && interval && !state.error) timer = setTimeout(refresh, interval(state.data))
      }
      function subscribe(fn) {
        listeners.add(fn)
        if (listeners.size === 1) refresh()
        return () => {
          listeners.delete(fn)
          if (!listeners.size) {
            clearTimeout(timer)
            version++
            state = {}
          }
        }
      }
      return { refresh, read: () => state, use: () => useSyncExternalStore(subscribe, () => state) }
    }
    const index = snapshot(() => request('state'))
    const sessions = new Map()
    const drafts = new Map()
    function sessionStore(id) {
      if (!sessions.has(id)) sessions.set(id, snapshot(async () => {
        const result = await request('session', { id })
        if (result.session.id !== id) throw new Error('session')
        return result
      }, ({ session, turns }) => session.busy || turns.at(-1)?.status === 'running' ? 300 : 4000))
      return sessions.get(id)
    }
    async function checkHost(op, params) {
      try { await request(op, params) } finally { await index.refresh() }
    }
    function connection(t, { connection, assistants }) {
      if (!connection) return t('unchecked')
      if (connection !== 'ready') return connection === 'unknown' ? t('failedCheck')
        : `${t('failedCheck')} · ${diagnostic(t, connection)}`
      return Object.values(assistants).some(a => a.status === 'ready') ? t('verified') : `${t('verified')} · ${t('attention')}`
    }
    function HostForm({ t, host, aliases, saved, cancel }) {
      const [name, rename] = useState(host?.name ?? '')
      const [target, change] = useState(host?.target ?? '')
      const [paths, edit] = useState(host?.paths ?? {})
      const { busy, run, feedback } = useAction(t)
      const save = () => run(async live => {
        await checkHost('saveHost', { id: host?.id, name: name.trim() || target.trim(), target: target.trim(), paths })
        if (live()) saved(target.trim())
      })
      return h('div', { className: 'nx-col' },
        field(t('target'), target, change, { disabled: !!host || busy, list: 'nx-aliases', placeholder: t('targetHint') }),
        h('datalist', { id: 'nx-aliases' }, aliases.map(value => h('option', { key: value, value }))),
        field(t('name'), name, rename, { disabled: busy, placeholder: target }),
        host && h('div', { className: 'nx-col' }, t('executable'), Object.keys(host.assistants).map(key =>
          h('div', { key }, field(names[key], paths[key] ?? '', value => edit({ ...paths, [key]: value || undefined }), { disabled: busy })))),
        feedback, h('div', { className: 'nx-row nx-end' }, button(t('cancel'), cancel),
          button(t('save'), save, 'nx-primary', busy || !target.trim())))
    }
    const controls = 'conversation.composer.controls'
    function supported() {
      const seat = ctx.slots.spec?.(controls)
      return seat?.kind === 'chain' && seat.scope === 'session'
    }
    const manage = () => ctx.get('settingsNavigation')?.open({ section: ns })
    const origins = new Map()
    function openRemote(id, from, draft) {
      if (from) {
        const origin = remote(from) ? origins.get(from) : from
        if (origin) origins.set(id, origin)
        if (!remote(from)) {
          const binding = ctx.get('sessions')?.binding(from)
          if (binding) draft = ctx.get('conversation')?.input.for(binding.ctx).state.getSnapshot().draft
        }
      }
      if (draft) drafts.set(id, draft)
      ctx.uiWorkspace.openSession(id)
    }
    function Directory({ host, data, t, close, initial, enter }) {
      const hostId = host.id
      const [path, change] = useState(initial || '~')
      const [view, show] = useState({})
      const seq = useRef(0)
      const { busy, run, feedback } = useAction(t)
      const recent = data.projects.filter(p => p.hostId === hostId).sort((a,b) => b.lastUsedAt - a.lastUsedAt)
      function edit(value) { seq.current++; change(value); show({}) }
      async function browse(value) {
        const ticket = ++seq.current
        change(value); show({ loading:true })
        try {
          const { path: actual } = await request('resolve', { hostId, path:value })
          if (ticket !== seq.current) return
          const { paths } = await request('list', {hostId, path:actual})
          if (ticket !== seq.current) return
          change(actual); show({ paths, resolved: value !== actual && value !== '~' })
        } catch (e) {
          if (ticket === seq.current) show({ error:diagnostic(t, e.code) })
        }
      }
      useEffect(() => { browse(initial || '~'); return () => { seq.current++ } }, [])
      const confirm = () => run(async live => {
        seq.current++
        const { path: actual } = await request('resolve', { hostId, path })
        if (!live()) return
        if (actual !== path) { change(actual); show({resolved:true}); return }
        const {projectId} = await request('addProject', {hostId,path,confirmed:true})
        if (!live()) return
        const {id} = await request('create', {projectId,deferChoice:true})
        index.refresh()
        if (live()) enter(id)
      })
      const parent = path.slice(0,path.lastIndexOf('/')) || '/'
      return h(Dialog, { title:t('directory'), close, t, locked:busy },
        h('strong',null,host.name,' · ',host.target),
        h('form',{className:'nx-place',onSubmit:e=>{ e.preventDefault(); if (!busy && path) browse(path) }},
          field(t('path'),path,edit,{disabled:busy,dir:'ltr',spellCheck:false}),
          button(t('browse'),()=>browse(path),'',busy || !path)),
        h('div',{className:'nx-row'},button(t('up'),()=>browse(parent),'',busy || path==='/' || !path.startsWith('/')),
          button(t('home'),()=>browse('~'),'',busy),button(t('root'),()=>browse('/'),'',busy)),
        recent.length>0 && h('details',null,h('summary',null,t('recent')),recent.map(p=>
          button(p.path,()=>browse(p.path),'nx-nav nx-path',busy,{key:p.id}))),
        view.loading && h('progress',{'aria-label':t('loading')}),
        view.error && h('div',{role:'alert'},view.error),
        view.paths && h('div',{className:'nx-browse'},view.paths.length ? view.paths.map(item=>
          button(item.slice(item.lastIndexOf('/')+1),()=>browse(item),'nx-nav',busy,{key:item,title:item})) : t('noDirs')),
        h('div',{role:'status',className:'nx-path'},view.resolved ? t('resolved') : t('current'),h('div',{dir:'ltr'},path)),
        feedback, h('div',{className:'nx-row nx-end'},button(t('cancel'),close,'',busy),
          button(t(view.resolved?'confirmPath':'saveProject'),confirm,'nx-primary',busy || view.loading || !path)))
    }
    function Remove({ t, projects, data, host, cancel, close }) {
      const { busy, run, feedback } = useAction(t)
      const remove = () => run(async live => {
        const ids = projects.map(p => p.id)
        const sessions = data.sessions.filter(s => ids.includes(s.projectId)).map(s => s.id)
        await request(host ? 'removeHost' : 'removeProject', { id: host ? host.id : ids[0], projects: ids, sessions })
        await index.refresh()
        if (live()) close()
      })
      return h(Dialog, { t, title: t(host ? 'removeHost' : 'removeProject'), close: cancel },
        host && h('strong', null, `${host.name} · ${host.target}`), t('impact'),
        h('strong',null,`${projects.length}${t('projectCount')} · ${data.sessions.filter(s=>projects.some(p=>p.id===s.projectId)).length}${t('sessionCount')}`),
        projects.map(p => h('div', { key: p.id }, projectName(data, p), ' · ', p.path,
          data.sessions.filter(s => s.projectId === p.id).map(s => h('div', { className: 'nx-muted', key: s.id }, s.title)))),
        feedback, h('div', { className: 'nx-row nx-end' }, button(t('cancel'), cancel), button(t('unlink'), remove, 'nx-primary', busy)))
    }
    function Project({ project, data, t, close }) {
      const [removing, remove] = useState(false)
      const { busy, run, feedback } = useAction(t)
      const sessions = data.sessions.filter(s => s.projectId === project.id)
      const open = id => { ctx.uiWorkspace.openSession(id); close() }
      const create = () => run(async live => {
        const { id } = await request('create', { projectId: project.id, deferChoice:true })
        index.refresh()
        if (live()) open(id)
      })
      if (removing) return h(Remove, { t, data, projects: [project], cancel: () => remove(false), close })
      return h(Dialog, { t, title: projectName(data, project), close },
        h('div', null, project.path), h('div', { className: 'nx-row' },
          supported() ? button(t('newSession'), create, 'nx-primary', busy) : t('upgrade'), button(t('removeProject'), () => remove(true), '', busy)),
        feedback, h('section', null, h('strong', null, t('history')),
          sessions.map(s => button(`${s.title} · ${names[s.assistant] ?? 'Nexus'}`, () => open(s.id), 'nx-nav', busy, { key: s.id })),
          h('div', { className: 'nx-muted' }, t('exclusive'))))
    }
    function Manager({ data, t }) {
      const [target, choose] = useState(data.hosts[0]?.target)
      const [edit, editing] = useState(null)
      const host = data.hosts.find(item => item.target === target) ?? data.hosts[0]
      const { busy, run, feedback } = useAction(t)
      const done = value => { choose(value); editing(null) }
      const close = () => editing(null)
      const add = button(t('newHost'), () => editing('new'), 'nx-primary', busy)
      if (edit === 'remove' && host) return h(Remove, { t, projects:data.projects.filter(p=>p.hostId===host.id), data, host, close, cancel:close })
      if (edit) return h(Dialog, { title: t(edit === 'edit' ? 'editHost' : 'newHost'), close, t },
        h(HostForm, { t, host: edit === 'edit' ? host : null, aliases: data.aliases, saved: done, cancel:close }))
      if (!host) return h('div',null,add)
      return h('div', {className:'nx-col'},
        field(t('host'), host.target, choose, { disabled: busy }, data.hosts.map(item => [item.target, `${item.name} · ${item.target}`])),
        h('div', { className: 'nx-muted' }, connection(t, host)),
        h('div', { className: 'nx-row' }, add,
          button(t('editHost'), () => editing('edit'), '', busy), button(t('removeHost'), () => editing('remove'), '', busy)),
        Object.entries(host.assistants).map(([assistant, info]) => h('div', { className: 'nx-row nx-item', key: assistant },
          h('div', { className: 'nx-grow' }, names[assistant], h('div', { className: 'nx-muted' }, t(info.status), info.version && ` · ${info.version}`)),
          button(t('retest'), () => run(() => checkHost('testHost', { id: host.id, assistant })),
            '', busy, { 'aria-label': `${t('retest')} ${names[assistant]}` }))), feedback)
    }
    function status(t,error) {
      return error ? h('div',{role:'alert'},t('disconnected'),button(t('refresh'),index.refresh)) : t('loading')
    }
    function Settings({t}) {
      const {data,error}=index.use()
      return h('section',{className:'nx nx-settings'},h('style',null,css),h('h2',null,t('connections')),
        h('div',{className:'nx-muted'},t('hint')), !supported() && h('div',{role:'status'},t('upgrade')),
        data && !error ? h(Manager,{data,t}) : status(t,error))
    }
    function Sidebar({ t, busy }) {
      const { data, error } = index.use()
      const [open, show] = useState(false)
      const close = () => show(false)
      const project = data?.projects.find(p => p.id === open)
      return h('div', { className:'nx' }, h('style',null,css),
        button(icon('M3 4h18v12H3z M7 20h10 M12 16v4 M7 8l2 2-2 2 M12 12h4'),()=>{show(true);index.refresh()},'',busy,
          {'aria-label':t('projects'),title:t('projects'),'aria-haspopup':'dialog',style:{minHeight:28,width:28,padding:0}}),
        open && (project && !error ? h(Project,{t,project,data,close}) : h(Dialog,{t,title:t('projects'),close},
          !data || error ? status(t,error) : !data.projects.length ? t('empty') : data.projects.map(p=>
            button(h('span',{className:'nx-path'},projectName(data,p),h('div',{className:'nx-muted'},p.path)),()=>show(p.id),'nx-nav',false,
              {key:p.id,'aria-label':projectName(data,p),title:p.path})),button(t('manage'),()=>{close();manage()}))))
    }
    function Environment({ t, id, project, host, draft, locked }) {
      const {data,error}=index.use()
      const [open,show]=useState(null)
      const close=()=>show(null)
      const target=data?.hosts.find(item=>item.id===open)
      const local=()=>{
        close()
        const from=origins.get(id)
        if (from) ctx.uiWorkspace.openSession(from)
        else if (host) ctx.uiWorkspace.startSession(undefined,{clearPreviousDraft:false})
      }
      const title=host?.name ?? t('local')
      const trigger=(text,action,symbol,label)=>button(h('span',{className:'nx-row'},symbol,h('span',{className:'nx-clip'},text),'⌄'),action,'nx-chip',locked,
        {title:label,'aria-label':label,'aria-haspopup':'dialog'})
      return h('div',{className:host?'nx nx-row nx-switch':'nx nx-env'},!host && h('style',null,css),
        trigger(title,()=>{show(true);index.refresh()},icon('M3 4h18v12H3z M7 20h10 M12 16v4'),title),
        host && trigger(project.name,()=>show(host.id),icon('M3 5h7l2 3h9v12H3z'),project.path),
        open && (target && !error ? h(Directory,{key:target.id,t,host:target,data,close,
          initial:target.id===host?.id ? project.path : null,enter:next=>{close();openRemote(next,id,draft)}}) :
          h(Dialog,{t,title:t('environment'),close},button(t('local'),local,'nx-nav',false,{'aria-current':!host || undefined}),
            !data || error ? status(t,error) : data.hosts.map(item=>button(h('div',{className:'nx-path'},item.name,
              h('div',{className:'nx-muted'},item.target,' · ', connection(t, item))),
              ()=>show(item.id),'nx-nav',false,{key:item.id,'aria-label':item.name,'aria-current':host?.id===item.id || undefined})),
            button(t('manage'),()=>{close();manage()},'nx-nav'))))
    }
    function Workspace({t,useSessions,renderFactorySlot,open,anchorRef,selectedId,onPick,onClose}) {
      const id=useSessions(list=>Object.values(list.byId).find(s=>s.retainedBy.mainView)?.id)
      return h('div',{style:{display:'contents'}},supported() ? h(Environment,{key:id,id,t}) :
        h('span',{role:'status',style:{order:-1}},t('upgrade')),
        renderFactorySlot('workspace.picker',{open,anchorRef,selectedId,onPick,onClose}))
    }
    function useCatalogs(project, host, lastRejection) {
      // Activity preserves hook state but disconnects subscriptions. Each composer owns one
      // subscription; disconnecting it revokes both the visible options and in-flight callbacks.
      const [source] = useState(() => {
        let state = {}, notify
        function subscribe(listener) {
          notify = listener
          return () => { notify = undefined; state = {} }
        }
        function load(key, projectId) {
          const batch = {}
          state = { key, batch, groups: {} }
          notify?.()
          if (!key) return
          for (const assistant of Object.keys(names)) {
            const update = result => {
              if (batch !== state.batch) return
              state = { key, batch, groups: { ...state.groups, [assistant]: result } }
              notify?.()
            }
            request('catalog', { projectId, assistant }).then(
              catalog => update(Array.isArray(catalog.models) ? catalog : { error: { code: 'protocol' } }),
              error => update({ error }))
          }
        }
        return { subscribe, read: () => state, load }
      })
      const key = host && JSON.stringify([project.id, host.id, project.path, host.paths, lastRejection])
      const result = useSyncExternalStore(source.subscribe, source.read)
      useEffect(() => source.load(key, project?.id), [key])
      const fresh = () => !!key && key === result.key && result.batch === source.read().batch
      const refresh = () => { if (fresh()) source.load(key, project.id) }
      return { groups: key && key === result.key ? result.groups : {}, refresh, fresh }
    }
    function validChoice(groups, { assistant, model, effort }) {
      const catalog = groups[assistant]
      if (!catalog?.models) return false
      const match = catalog.models.find(m => m.id === model)
      if (match) return effort === undefined || !!match.efforts?.includes(effort)
      return !catalog.models.length && effort === undefined && (model === undefined ||
        (catalog.manual === true && typeof model === 'string' && /^[a-zA-Z0-9][\w.:/@+-]{0,199}$/.test(model)))
    }
    function catalogError(t, error) {
      return error.code === 'unknown' ? t('catalogFailed') : diagnostic(t, error.code, t('catalogFailed'))
    }
    function Picker({ t, session, store, close, target, locked, groups, refresh, fresh, current, host }) {
      const [edit, choose] = useState(null)
      const [confirm, ask] = useState(false)
      const { busy, run, feedback } = useAction(t)
      const { id } = session
      const selected = edit ?? current
      const { assistant, model, effort } = selected
      const efforts = groups[assistant]?.models?.find(m => m.id === model)?.efforts ?? []
      const valid = validChoice(groups, selected)
      const disabled = locked || busy || !valid
      const apply = () => run(async live => {
        if (disabled || !fresh() || store.read().data?.session !== session || store.read().error || index.read().error) return
        if (!confirm && session.hasHistory && assistant !== session.assistant) return ask(true)
        let next
        try {
          next = await request('select', { id, assistant, model, effort, confirm })
        } catch (e) {
          if (e.code === 'confirm') return ask(true)
          if (e.code === 'rejected' || e.code === 'stale') {
            ask(false)
            refresh()
          }
          throw e
        }
        await store.refresh()
        index.refresh()
        if (!live() || !fresh()) return
        close()
        if (next.id !== id) openRemote(next.id,id,drafts.get(id))
      })
      const heading = h('div', { className: 'nx-catalog-target' }, target)
      if (confirm) return h(Dialog, { t, title: t('start'), close, locked:busy }, heading, selection(t, selected),
        h('div', { role: 'status' }, t('confirm')), feedback,
        h('div', { className: 'nx-row nx-end' }, button(t('cancel'), close, '', busy), button(t('start'), apply, 'nx-primary', disabled)))
      return h(Dialog, { t, title: t('choose'), close, locked:busy }, heading,
        h('div', { className: 'nx-catalogs' }, Object.entries(names).map(([key, name]) => {
          const group = groups[key]
          return h('section', { key, 'aria-label': name }, h('strong', null, name),
            !group ? h('progress', { 'aria-label': t('loading') }) : group.error
              ? h('div', { className: 'nx-muted' }, host.assistants[key]?.status === 'missing' && group.error.code === 'unknown'
                ? t('missing') : catalogError(t, group.error))
              : (group.models.length ? group.models : [{}]).map(m => {
                const checked = valid && assistant === key && model === m.id
                const title = m.name && m.name !== m.id ? `${m.name} · ${m.id}` : m.id ?? t('default')
                return button([h('span', { className: 'nx-grow', key: 'title' }, title), checked && '✓'],
                  () => { if (!checked) choose({ assistant: key, model: m.id }) }, 'nx-nav', busy || locked,
                  { key: m.id ?? '', 'aria-pressed': checked, 'aria-label': `${name} · ${m.id ?? t('default')}` })
              }),
            group?.models?.length === 0 && group.manual === true && field(t('manual'), assistant === key ? model ?? '' : '',
              value => choose({ assistant: key, model: value }), { disabled: busy || locked, maxLength: 200 }))
        })),
        !!efforts.length && field(t('effort'), valid ? effort ?? '' : '-', value => choose({ assistant, model, effort: value || undefined }),
          { disabled: busy || locked }, [...(valid ? [] : [['-', t('invalidChoice'), true]]), ['', t('modelEffort')], ...efforts.map(value => [value, value])]),
        assistant && groups[assistant] && !valid && h('div', { role: 'alert' }, t(edit && groups[assistant].manual ? 'invalidId' : 'invalidChoice')),
        feedback, h('div', { className: 'nx-row' },
          button(t('refresh'), refresh, '', busy),
          Object.values(groups).some(g => g.error) && button(t('catalogSettings'), () => { close(); manage() }, '', busy),
          h('span', { className: 'nx-grow' }), button(t('cancel'), close, '', busy), button(t('apply'), apply, 'nx-primary', disabled)))
    }
    function Composer({ sessionId, part, t }) {
      if (part === 'workspace') return null
      return h(RemoteComposer, { key: sessionId, id: sessionId, t })
    }
    function RemoteComposer({ id, t }) {
      const store = sessionStore(id)
      const { data, error } = store.use()
      const registry = index.use()
      const [picker, show] = useState(false)
      const [attempt, retain] = useState(null)
      const [draft, setDraft] = useState(() => drafts.get(id) ?? '')
      const uncertain = !!store.uncertain
      const [stopping, wait] = useState(null)
      const { busy, run, feedback } = useAction(t)
      const retry = () => run(async () => {
        await Promise.all([store.refresh(), index.refresh()])
        if (!store.read().error && !index.read().error) {
          delete store.uncertain
          refresh()
        }
      })
      const offline = error || registry.error
      const project = registry.data?.projects.find(p => p.id === data?.session.projectId)
      const host = registry.data?.hosts.find(item => item.id === project?.hostId)
      // A driver may reject a turn after send acknowledged it, even while the user edits the next draft.
      const lastRejection = data?.turns.findLast(turn => turn.status === 'failed' && turn.events.some(e => e.code === 'rejected'))
      const { groups, refresh, fresh } = useCatalogs(project, host, lastRejection?.id)
      // A turn ID acknowledges receipt, not success. Follow just this submission across remounts.
      useEffect(() => {
        const sent = store.submitted
        if (!sent) return
        const turn = data?.turns.find(item => item.id === sent.turnId)
        if (!offline && (!turn || turn.status === 'running')) return
        delete store.submitted
        if (!drafts.has(id) && (offline || turn.status === 'failed' || turn.status === 'unknown')) write(sent.text)
      }, [data, offline])
      if (offline && (!data || !registry.data)) return h('div', { className: 'nx', role: 'alert' }, t('disconnected'), button(t('refresh'), retry))
      if (!data || !registry.data) return h('div', { role: 'status' }, t('loading'))
      const { session, turns } = data
      const target = host ? `${host.name} · ${project.path}` : t('detached')
      // Groups arrive independently. A later, slower result must not displace the visible choice.
      const first = Object.keys(groups).find(key => groups[key].models)
      const current = session.assistant || session.hasHistory ? session : host?.lastChoice ?? project?.lastChoice ?? attempt ??
        { assistant: first, model: groups[first]?.models[0]?.id }
      const valid = validChoice(groups, current)
      const label = !current.assistant ? t('choose') : valid || current.model ? selection(t, current) : `${names[current.assistant]} · ${t('pick')}`
      const active = turns.at(-1)?.status === 'running' ? turns.at(-1) : null
      const locked = busy || !!offline || uncertain || !!session.busy || !!active || !!session.readOnly || !host
      const pending = !groups[current.assistant] && Object.keys(groups).length < Object.keys(names).length
      const disabled = locked || picker || !draft.trim() || !valid
      function write(text) {
        if (text) drafts.set(id, text)
        else drafts.delete(id)
        setDraft(text)
      }
      const submit = (action, sending = false) => run(async live => {
        const latest = store.read()
        if (latest.error || latest.data !== data || index.read().error || offline || store.uncertain) return
        try {
          await action(live)
        } catch (e) {
          if (sending && (e.code === 'rejected' || e.code === 'stale')) refresh()
          if (!e.code) store.uncertain = true
          else throw e
        } finally { await store.refresh(); index.refresh() }
      })
      const send = () => !disabled && fresh() && drafts.get(id) === draft && submit(async live => {
        const { assistant, model, effort } = current
        if (!session.assistant) {
          // A rejected first selection must not silently preselect a different model on refresh.
          retain(current)
          const selected = await request('select', { id, assistant, model, effort })
          if (!live() || !fresh() || selected.id !== id || drafts.get(id) !== draft || store.read().error || index.read().error) return
        }
        const { turnId } = await request('send', { id, assistant, model, effort, text: draft, nonce: crypto.randomUUID() })
        if (drafts.get(id) === draft) {
          store.submitted = { turnId, text: draft }
          write('')
        }
      }, true)
      const answer = (approvalId, allow) => submit(() => request('answer', { id, turnId: active.id, approvalId, allow }))
      const waiting = active && stopping === active.id
      const stop = () => submit(async () => {
        wait(active.id)
        try { await request('stop', { id, turnId: active.id }) }
        catch (error) { wait(null); throw error }
      })
      const resume = () => submit(() => request('resume', { id }))
      const create = () => submit(async live => {
        const next = await request('create', { projectId: project.id, deferChoice: true })
        if (live()) ctx.uiWorkspace.openSession(next.id)
      })
      return h('section', { className: 'nx nx-composer' }, h('style', null, css),
        host && !session.hasHistory && !session.readOnly && h(Environment,{t,id,host,project,draft,locked}),
        h('div', { className: 'nx-target nx-muted', dir:'auto' }, target), feedback,
        (offline || uncertain) && h('div', { role: 'alert' }, t('disconnected'), uncertain && t('err_unknown'), button(t('refresh'), retry, '', busy)),
        session.readOnly && h('div', { role: 'status' }, `${t('readOnly')} · ${diagnostic(t, session.readOnlyCode, session.readOnly)}`,
          host && !offline && !uncertain && h('div', { className: 'nx-row' },
            button(t('resume'), resume, '', busy || session.busy), button(t('newSession'), create, '', busy))),
        !locked && !picker && !valid && (pending ? h('progress', { 'aria-label': t('loading') }) :
          h('div', { className: 'nx-row', role: 'alert' }, first ? t('invalidChoice') : t('unavailable'),
            groups[current.assistant]?.error && catalogError(t, groups[current.assistant].error), button(t('refresh'), refresh))),
        waiting && h('div', { role: 'status' }, t('stopping')),
        host && !waiting && !offline && !uncertain && !!active?.approvals.length && h('div', { className: 'nx-approvals' },
          active.approvals.map(item => h('section', { key: item.id },
            h('strong', null, t('permission')), h('div', { className: 'nx-muted' }, `${host.target} · ${project.path}`),
            h('pre', { dir: 'ltr' }, item.text), h('div', { className: 'nx-row nx-end' },
              button(t('deny'), () => answer(item.id, false), '', busy),
              button(t('allow'), () => answer(item.id, true), 'nx-primary', busy))))),
        h('div', { 'data-composer-card':'', 'data-composer-session':id }, h('div', { className:'nx-card' },
          h('textarea', { 'aria-label': t('message'), placeholder: t('placeholder'), value: draft, rows: 2, maxLength: 100000,
            onChange: e => write(e.target.value), onKeyDown: e => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
              e.preventDefault()
              if (!disabled) send()
            } }),
          h('div', { className: 'nx-row nx-end' },
          button(h('span', { className: 'nx-clip' }, label), () => show(true), 'nx-model', locked,
            { title: label, 'aria-label': label, 'aria-haspopup': 'dialog' }),
          active ? button(icon('M5 5h14v14H5z'), stop, 'nx-send', busy || waiting || !!offline || uncertain,
            { title: t('stop'), 'aria-label': t('stop') })
            : button(icon('M12 20V4 M4 12l8-8 8 8'), send, 'nx-send', disabled, { title: t('send'), 'aria-label': t('send') })))),
        picker && host && h(Picker, { t, store, groups, refresh, fresh, current, session, target, host, locked, close: () => show(false) }))
    }
    // In 0.4.0-rc.1 a transcript containing only generic command nodes stays in the
    // empty hero layout. Project the human input separately, like the native /goal.
    const inputKind = 'nexus-input'
    ctx.uiConversation.events.register({
      kind: inputKind, target: 'chat',
      match: event => event.type === 'command/run' && event.data.name === ns && event.data.args?.trim()
        ? { id: String(event.data.commandId), role: 'start' } : null,
      start: (_, { event }) => ({ seq: event.seq, turnId: event.data.args.trim() }),
      update: context => context.state,
      buildViewNode: ({ state, start, key, id }) => state ? {
        key, id, kind: inputKind, target: 'chat', visibility: 'visible', anchorSeq: state.seq - 0.1,
        location: start?.location ?? { kind: 'unresolved' }, data: { turnId: state.turnId },
      } : null,
    })
    function Input({ sessionId, node }) {
      return remote(sessionId) && h(Turn, { key: sessionId, sessionId, turnId: node.data.turnId, input: true })
    }
    function Command({ sessionId, t, node }) {
      if (!remote(sessionId) || !node.args?.trim()) return h('div', null, node.outcome?.text || t('missingTurn'))
      return h(Turn, { key: sessionId, sessionId, t, turnId: node.args.trim() })
    }
    function Turn({ t, sessionId, turnId, input }) {
      const store = sessionStore(sessionId)
      const { data, error } = store.use()
      const turn = data?.turns.find(item => item.id === turnId)
      if (input) return turn ? h('div', { className: 'nx nx-user' }, turn.text) : null
      if (!turn) return h('div', { role: 'status' }, error ? t('disconnected') : data ? t('missingTurn') : t('loading'),
        (error || data) && button(t('refresh'), store.refresh))
      const events = []
      for (const event of turn.events) {
        if (event.type === 'text' && events.at(-1)?.type === 'text') events.at(-1).text += event.text
        else events.push({ ...event })
      }
      const status = (error && turn.status === 'running') || turn.status === 'unknown' ? 'uncertain' : turn.status
      return h('article', { className: 'nx nx-turn' },
        h('div', { className: 'nx-muted' }, selection(t, turn), ' · ', h('span', { role: 'status' }, t(status))),
        events.map(({ type, text, code }, key) => {
          if (type === 'tool') return h('details', { key }, h('summary', null, t('tool'), ' · ', text.split('\n', 1)[0].slice(0, 80)), h('pre', null, text))
          if (type === 'usage') return h('div', { key, className: 'nx-muted' }, t('usage'), ' · ', text)
          return h('div', { key, className: 'nx-message', role: type === 'error' ? 'alert' : undefined },
            type === 'error' ? diagnostic(t, code, text) : text)
        }))
    }
    function slot(name, options, component) {
      ctx.slots.inject(name, () => ctx.slots.register({ name, locale: ns, ...options }, component))
    }
    slot('settings.section', { id:ns, order:30, label:()=>ctx.locale.bind(ns)('connections') },Settings)
    slot('sidebar.workspaces.header.action', {id:ns},Sidebar)
    slot('conversation.hero.workspace', {priority:-10},Workspace)
    slot(controls, {
      priority: -20, select: ({ sessionId }) => remote(sessionId) ? { sessionId } : null,
    }, Composer)
    slot('conversation.composer', {
      priority:-20,select:({sessionId})=>remote(sessionId) && !supported() ? {sessionId} : null,
    }, ({t})=>h('div',{role:'alert'},t('upgrade')))
    slot('conversation.chat.commandview', { key: ns }, Command)
    slot('conversation.chat.node', { key: inputKind }, Input)
  }
  return { inject: ['slots', 'locale', 'uiWorkspace', 'uiConversation'], apply }
} })
