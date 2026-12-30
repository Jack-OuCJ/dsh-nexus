window.__ModuleLoader__.load({ id: 'dsh-nexus', factory(require) {
  const { createElement: h, useEffect, useRef, useState, useSyncExternalStore } = require('react')
  const ns = 'nexus'
  const labels = {
    add: ['添加远端项目', 'Add remote project'],
    loading: ['正在加载…', 'Loading…'],
    busy: ['处理中…', 'Working…'], cancel: ['取消', 'Cancel'], close: ['关闭', 'Close'],
    host: ['主机', 'Host'], newHost: ['添加主机', 'Add host'], editHost: ['编辑主机', 'Edit host'],
    name: ['显示名称', 'Display name'], target: ['SSH 目标', 'SSH target'],
    targetHint: ['选择 SSH 别名或输入 user@host', 'Select an SSH alias or enter user@host'],
    executable: ['助手绝对路径（可选）', 'Absolute executable paths (optional)'],
    save: ['测试并保存', 'Test and save'], retest: ['重新测试', 'Retest'],
    ready: ['可用', 'Ready'], missing: ['未安装', 'Not installed'], login: ['未登录', 'Not signed in'],
    unsupported: ['版本不支持', 'Unsupported version'], unknown: ['状态未知', 'Status unknown'],
    disconnected: ['连接已中断，请核对状态。', 'Connection lost. Check the current state.'],
    refresh: ['刷新', 'Refresh'],
    path: ['远端目录', 'Remote directory'], browse: ['浏览', 'Browse'], saveProject: ['添加项目', 'Add project'],
    resolved: ['请核对解析后的完整路径。', 'Verify the resolved path.'], confirmPath: ['确认添加', 'Confirm project'],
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
    .nx-sidebar { flex:1; min-width:0 }
    .nx-local { display:flex; align-items:center; gap:6px }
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
    .nx .nx-add { margin-top:6px }
    .nx .nx-projects { max-height:22dvh; overflow:auto; padding:3px }
    .nx .nx-list { max-height:28dvh; overflow:auto; padding:3px }
    .nx .nx-clip { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
    .nx .nx-nav svg { flex:none; color:var(--nx-muted) }
    .nx .nx-nav[aria-current] { font-weight:600 }
    .nx .nx-rail { width:36px; padding:0; justify-content:center }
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
      margin:16px auto; min-width:0; background:var(--nx-base) }
    .nx .nx-target { white-space:pre-wrap; font-size:13px; margin:0 12px 8px; max-height:12dvh; overflow:auto }
    .nx .nx-card { border:1px solid var(--nx-line); border-radius:20px; padding:10px; background:var(--nx-base);
      box-shadow:0 2px 18px color-mix(in srgb,var(--nx-text) 6%,transparent) }
    .nx .nx-model { color:var(--nx-muted); font-size:13px; max-width:calc(100% - 52px) }
    .nx .nx-model::after { content:''; width:6px; height:6px; flex:none; border:solid currentColor;
      border-width:0 1px 1px 0; transform:translateY(-2px) rotate(45deg) }
    .nx .nx-card textarea { display:block; width:100%; resize:vertical; field-sizing:content; min-height:58px;
      max-height:min(30dvh,336px); font:inherit; font-size:15px; color:var(--nx-text); padding:4px 6px; border:0;
      background:transparent; border-radius:10px; margin-bottom:8px }
    .nx .nx-btn.nx-send { border-radius:50%; padding:0; width:36px; height:36px; min-height:36px;
      background:var(--dsw-alias-brand-primary-new-colorprimary-new-color); color:var(--dsw-alias-bg-base) }
    .nx .nx-approvals { max-height:36dvh; overflow:auto; padding:6px }
    .nx .nx-approvals section { border-left:2px solid var(--nx-accent); padding:4px 12px; margin:0 0 8px }
    .nx .nx-approvals pre { max-height:18dvh; unicode-bidi:isolate }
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
  function Dialog({ title, close, t, children }) {
    const ref = useRef(null)
    useEffect(() => {
      const el = ref.current
      const previous = el?.ownerDocument.activeElement
      el?.showModal()
      return () => { el?.close(); if (previous?.isConnected) previous.focus({preventScroll:true}) }
    }, [])
    return h('dialog', { ref, 'aria-label': title, onCancel: e => { e.preventDefault(); close() } },
      h('div', { className: 'nx-col' }, h('div', { className: 'nx-row' }, h('h2', { className: 'nx-grow' }, title),
        button('×', close, '', false, { 'aria-label': t('close') })), children))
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
    function HostForm({ t, host, aliases, saved, cancel }) {
      const [name, rename] = useState(host?.name ?? '')
      const [target, change] = useState(host?.target ?? '')
      const [paths, edit] = useState(host?.paths ?? {})
      const { busy, run, feedback } = useAction(t)
      const save = () => run(async live => {
        await request('saveHost', { id: host?.id, name: name.trim() || target.trim(), target: target.trim(), paths })
        await index.refresh()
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
    function Directory({ hostId, t, close }) {
      const [path, change] = useState('/')
      const [paths, list] = useState(null)
      const [confirm, ask] = useState(false)
      const { busy, run, feedback } = useAction(t)
      const browse = () => run(async () => list((await request('list', { hostId, path })).paths))
      const add = () => run(async live => {
        if (!confirm) {
          const result = await request('resolve', {hostId,path})
          if (!live()) return
          if (path !== result.path) { change(result.path); list(null); ask(true); return }
        }
        await request('addProject', { hostId, path, confirmed:true })
        await index.refresh()
        if (live()) close()
      })
      return h('div', { className: 'nx-col' },
        field(t('path'), path, value => { change(value); list(null); ask(false) }, { disabled: busy }),
        confirm && h('div', {role:'status'}, t('resolved'), ' ', path),
        paths && h('div', { className: 'nx-list' }, paths.length ? paths.map(item =>
          button(item, () => { change(item); list(null); ask(false) }, 'nx-nav', busy, { key: item })) : t('noDirs')),
        feedback, h('div', { className: 'nx-row nx-end' }, button(t('browse'), browse, '', busy || !path),
          button(t(confirm ? 'confirmPath' : 'saveProject'), add, 'nx-primary', busy || !path)))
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
        const { id } = await request('create', { projectId: project.id })
        index.refresh()
        if (live()) open(id)
      })
      if (removing) return h(Remove, { t, data, projects: [project], cancel: () => remove(false), close })
      return h(Dialog, { t, title: projectName(data, project), close },
        h('div', null, project.path), h('div', { className: 'nx-row' },
          button(t('newSession'), create, 'nx-primary', busy), button(t('removeProject'), () => remove(true), '', busy)),
        feedback, h('section', null, h('strong', null, t('history')),
          sessions.map(s => button(`${s.title} · ${names[s.assistant] ?? 'Nexus'}`, () => open(s.id), 'nx-nav', busy, { key: s.id })),
          h('div', { className: 'nx-muted' }, t('exclusive'))))
    }
    function Manager({ data, t, close, openProject }) {
      const [target, choose] = useState(data.hosts[0]?.target)
      const [edit, editing] = useState(data.hosts.length ? null : 'new')
      const host = data.hosts.find(item => item.target === target) ?? data.hosts[0]
      const { busy, run, feedback } = useAction(t)
      const done = value => { choose(value); editing(null) }
      const projects = data.projects.filter(p => p.hostId === host?.id)
      if (edit === 'remove' && host) return h(Remove, { t, projects, data, host, close, cancel: () => editing(null) })
      if (edit || !host) return h(Dialog, { title: t(edit === 'edit' ? 'editHost' : 'newHost'), close, t },
        h(HostForm, { t, host: edit === 'edit' ? host : null, aliases: data.aliases, saved: done,
          cancel: host ? () => editing(null) : close }))
      return h(Dialog, { title: t('add'), close, t },
        field(t('host'), host.target, choose, { disabled: busy }, data.hosts.map(item => [item.target, `${item.name} · ${item.target}`])),
        h('div', { className: 'nx-row' }, button(t('newHost'), () => editing('new'), '', busy),
          button(t('editHost'), () => editing('edit'), '', busy), button(t('removeHost'), () => editing('remove'), '', busy)),
        Object.entries(host.assistants).map(([assistant, info]) => h('div', { className: 'nx-row', key: assistant },
          h('div', { className: 'nx-grow' }, names[assistant], h('div', { className: 'nx-muted' }, t(info.status), info.version && ` · ${info.version}`)),
          button(t('retest'), () => run(async () => {
            await request('testHost', { id: host.id, assistant }); await index.refresh()
          }), '', busy, { 'aria-label': `${t('retest')} ${names[assistant]}` }))), feedback,
        h(Directory, { hostId: host.id, t, close, key: host.id }),
        projects.length > 0 && h('div', { className: 'nx-list' }, projects.map(p =>
          button(p.path, () => openProject(p.id), 'nx-nav', busy, { key: p.id }))))
    }
    function Sidebar({ t, children, wide, useSessions, usePanelInfo }) {
      const { data, error } = index.use()
      const [open, show] = useState(false)
      const active = useSessions(list => Object.values(list.byId).find(s => s.retainedBy.mainView)?.id)
      const current = usePanelInfo(p => p.activePanelId === null) && data?.sessions.find(s => s.id === active)?.projectId
      const close = () => show(false)
      const openProject = id => { show(id); index.refresh() }
      const project = data?.projects.find(p => p.id === open)
      const addIcon = icon('M3 5h7l2 3h9v12H3z M9 14h6 M12 11v6')
      return h('div', { className: 'nx nx-sidebar' }, h('style', null, css), h('div', { className: 'nx-local' }, children),
        button(h('span', { className: 'nx-row' }, addIcon, wide && t('add')), () => openProject(true), `nx-add ${wide ? 'nx-nav' : 'nx-rail'}`, false,
          { 'aria-label': t('add'), title: t('add'), 'aria-haspopup': 'dialog' }),
        wide && !!data?.projects.length && h('div', { className: 'nx-projects' }, data.projects.map(p =>
          h('button', { className: 'nx-btn nx-nav', type: 'button', key: p.id, title: p.path,
            'aria-current': current === p.id ? 'page' : undefined, 'aria-haspopup': 'dialog', onClick: () => openProject(p.id) },
          icon('M3 4h18v12H3z M7 20h10 M12 16v4 M7 8l2 2-2 2 M12 12h4'), h('span', { className: 'nx-clip' }, projectName(data, p))))),
        open && (data && !error ? project ? h(Project, { project, data, t, close }) : h(Manager, { t, data, close, openProject }) : h(Dialog, { t, title: t('add'), close },
          error ? h('div', { role: 'alert' }, t('disconnected'), button(t('refresh'), index.refresh)) : t('loading'))))
    }
    function Picker({ t, session, host, store, close, target, locked }) {
      const all = Object.entries(host.assistants)
      const ready = key => host.assistants[key]?.status === 'ready'
      const [assistant, choose] = useState(ready(session.assistant) ? session.assistant : all.find(([key]) => ready(key))?.[0])
      const [model, pick] = useState(session.assistant === assistant ? session.model ?? '' : '')
      const [effort, reason] = useState(session.assistant === assistant ? session.effort ?? '' : '')
      const [result, setResult] = useState(null)
      const [revision, reload] = useState(0)
      const [confirm, ask] = useState(false)
      const { busy, run, feedback } = useAction(t)
      const { id, projectId } = session
      useEffect(() => {
        if (!assistant) return
        let live = true
        request('catalog', { projectId, assistant }).then(
          catalog => { if (live) setResult({ catalog }) },
          error => { if (live) setResult({ error }) })
        return () => { live = false }
      }, [projectId, assistant, revision])
      const catalog = result?.catalog
      const models = catalog?.models ?? []
      const match = models.find(m => m.id === model)
      const efforts = match?.efforts ?? []
      const manual = catalog?.manual && !match
      const invalid = (!!model && !match && !manual) || (!!effort && !efforts.includes(effort))
      const disabled = locked || busy || !catalog || !ready(assistant) || invalid || (!!models.length && !model)
      const apply = () => run(async live => {
        if (disabled) return
        if (!confirm && session.hasHistory && assistant !== session.assistant) return ask(true)
        let selected
        try {
          selected = await request('select', { id, assistant, model: model || undefined, effort: effort || undefined, confirm })
        } catch (e) {
          if (e.code === 'confirm') return ask(true)
          throw e
        }
        await store.refresh()
        index.refresh()
        if (!live()) return
        close()
        if (selected.id !== id) ctx.uiWorkspace.openSession(selected.id)
      })
      if (confirm) return h(Dialog, { t, title: t('start'), close }, target, selection(t, { assistant, model, effort }),
        h('div', { role: 'status' }, t('confirm')), feedback,
        h('div', { className: 'nx-row nx-end' }, button(t('cancel'), close), button(t('start'), apply, 'nx-primary', disabled)))
      const pickModel = value => { pick(value); reason('') }
      return h(Dialog, { t, title: t('choose'), close },
        field(t('assistant'), assistant ?? '', key => { setResult(null); choose(key); pickModel('') }, { disabled: busy },
          all.map(([key, info]) => [key, `${names[key]} · ${t(info.status)}`, !ready(key)])),
        !assistant ? h('div', { role: 'alert' }, t('unavailable')) : h('div', { className: 'nx-col' },
          !result && h('progress', { 'aria-label': t('loading') }),
          result?.error && h('div', { role: 'alert' }, diagnostic(t, result.error.code)),
          catalog && (models.length ? field(t('model'), match ? model : '', pickModel, { disabled: busy }, [
            ['', catalog.manual ? t('manual') : t('pick'), !catalog.manual],
            ...models.map(m => [m.id, m.name && m.name !== m.id ? `${m.name} · ${m.id}` : m.id]),
          ]) : h('div', null, t('default'))),
          manual && field(t('manual'), model, pickModel, { disabled: busy }),
          !!efforts.length && field(t('effort'), effort, reason, { disabled: busy },
            [['', t('default')], ...efforts.map(value => [value, value])]),
          catalog && invalid && h('div', { role: 'alert' }, t('invalidChoice'),
            button(t('reset'), () => pickModel(''), '', busy))),
        feedback, h('div', { className: 'nx-row' },
          button(t('refresh'), () => { setResult(null); reload(n => n + 1); index.refresh() }, '', busy),
          h('span', { className: 'nx-grow' }), button(t('cancel'), close), button(t('apply'), apply, 'nx-primary', disabled)))
    }
    function Composer({ sessionId, t }) {
      return h(RemoteComposer, { key: sessionId, id: sessionId, t })
    }
    function RemoteComposer({ id, t }) {
      const store = sessionStore(id)
      const { data, error } = store.use()
      const registry = index.use()
      const [picker, show] = useState(false)
      const [draft, setDraft] = useState(() => drafts.get(id) ?? '')
      const [uncertain, check] = useState(false)
      const [stopping, wait] = useState(null)
      const { busy, run, feedback } = useAction(t)
      const retry = async () => { await Promise.all([store.refresh(), index.refresh()]); check(false) }
      const offline = error || registry.error
      if (offline && (!data || !registry.data)) return h('div', { className: 'nx', role: 'alert' }, t('disconnected'), button(t('refresh'), retry))
      if (!data || !registry.data) return h('div', { role: 'status' }, t('loading'))
      const { session, turns } = data
      const project = registry.data.projects.find(p => p.id === session.projectId)
      const host = registry.data.hosts.find(item => item.id === project?.hostId)
      const target = host ? `${host.name} · ${project.path}` : t('detached')
      const label = session.assistant ? selection(t, session) : t('choose')
      const active = turns.at(-1)?.status === 'running' ? turns.at(-1) : null
      const locked = busy || !!offline || uncertain || !!session.busy || !!active || !!session.readOnly || !host
      const disabled = locked || !draft.trim() || !session.assistant || host.assistants[session.assistant]?.status !== 'ready'
      function write(text) {
        if (text) drafts.set(id, text)
        else drafts.delete(id)
        setDraft(text)
      }
      const submit = action => run(async live => {
        const latest = store.read()
        if (latest.error || latest.data !== data || offline || uncertain) return
        try {
          await action(live)
        } catch (e) {
          if (!e.code) check(true)
          else throw e
        } finally { await store.refresh(); index.refresh() }
      })
      const send = () => submit(async () => {
        if (disabled) return
        const { assistant, model, effort } = session
        await request('send', { id, assistant, model, effort, text: draft, nonce: crypto.randomUUID() })
        if (drafts.get(id) === draft) write('')
      })
      const answer = (approvalId, allow) => submit(() => request('answer', { id, turnId: active.id, approvalId, allow }))
      const waiting = active && stopping === active.id
      const stop = () => submit(async () => {
        wait(active.id)
        try { await request('stop', { id, turnId: active.id }) }
        catch (error) { wait(null); throw error }
      })
      const resume = () => submit(() => request('resume', { id }))
      const create = () => submit(async live => {
        const next = await request('create', { projectId: project.id })
        if (live()) ctx.uiWorkspace.openSession(next.id)
      })
      return h('section', { className: 'nx nx-composer' }, h('style', null, css),
        h('div', { className: 'nx-target' }, target), feedback,
        (offline || uncertain) && h('div', { role: 'alert' }, t('disconnected'), button(t('refresh'), retry)),
        session.readOnly && h('div', { role: 'status' }, `${t('readOnly')} · ${diagnostic(t, session.readOnlyCode, session.readOnly)}`,
          host && !offline && !uncertain && h('div', { className: 'nx-row' },
            button(t('resume'), resume, '', busy || session.busy), button(t('newSession'), create, '', busy))),
        waiting && h('div', { role: 'status' }, t('stopping')),
        host && !waiting && !offline && !uncertain && !!active?.approvals.length && h('div', { className: 'nx-approvals' },
          active.approvals.map(item => h('section', { key: item.id },
            h('strong', null, t('permission')), h('div', { className: 'nx-muted' }, `${host.target} · ${project.path}`),
            h('pre', { dir: 'ltr' }, item.text), h('div', { className: 'nx-row nx-end' },
              button(t('deny'), () => answer(item.id, false), '', busy),
              button(t('allow'), () => answer(item.id, true), 'nx-primary', busy))))),
        h('div', { className: 'nx-card' },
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
            : button(icon('M12 20V4 M4 12l8-8 8 8'), send, 'nx-send', disabled, { title: t('send'), 'aria-label': t('send') }))),
        picker && host && h(Picker, { t, store, host, session, target, locked, close: () => show(false) }))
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
    slot('sidebar.session.action', { id: ns }, Sidebar)
    slot('conversation.composer', {
      priority: -20, select: ({ sessionId }) => remote(sessionId) ? { sessionId } : null,
    }, Composer)
    slot('conversation.chat.commandview', { key: ns }, Command)
    slot('conversation.chat.node', { key: inputKind }, Input)
  }
  return { inject: ['slots', 'locale', 'uiWorkspace', 'uiConversation'], apply }
} })
