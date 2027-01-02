window.__ModuleLoader__.load({ id: 'dsh-nexus', factory(require) {
  const { createElement: h, useEffect, useRef, useState, useSyncExternalStore } = require('react')
  const UI = require('@deepseek-ai/dsh-client-olumi-ui/client')
  const ns = 'nexus'
  const labels = {
    connections: ['远端连接', 'Remote connections'], manage: ['管理远端连接', 'Manage remote connections'],
    hint: ['管理 SSH 主机与编程助手，不用于设备配对。', 'Manage SSH hosts and coding assistants here, separately from device pairing.'],
    upgrade: ['请升级 olumi 以使用远端环境', 'Upgrade olumi to use remote environments'],
    local: ['本地', 'Local environment'], environment: ['选择环境', 'Choose environment'],
    localHint: ['当前设备', 'This device'],
    details: ['查看明细', 'View details'],
    inUse: ['有会话正在运行或等待审批，请结束后再解除关联。','End the active turn or approval before unlinking.'],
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
    err_timeout: ['SSH 连接超时。', 'SSH connection timed out.'], err_unreachable: ['主机不可达。', 'Host unreachable.'],
    assistantTimeout: ['助手响应超时，请检查远端助手后重试。', 'Assistant check timed out. Check the remote assistant and retry.'],
    err_missing: ['找不到目标或可执行文件。', 'Target or executable not found.'],
    err_path: ['目录无效或无法访问。', 'Invalid or inaccessible directory.'],
    err_storage: ['无法保存最新进度，请检查磁盘空间。', 'Cannot save progress. Check disk space.'],
    err_internal: ['无法完成请求，请刷新并核对当前状态。','Request failed. Refresh and check the current state.'],
    err_identity: ['远端绑定已改变，请重新登记。', 'Remote binding changed. Register it again.'],
    err_login: ['请先在远端登录助手。', 'Sign in to the assistant on the remote host.'],
    err_unsupported: ['当前版本不支持此协议。', 'This version does not support the protocol.'],
    'err_new-session': ['此会话不支持切换模型或档位。已保留原选择，请另开会话。',
      'This session cannot switch model or effort. The previous selection was kept. Start a new session.'],
    err_history: ['无法恢复远端历史，原会话保留为只读。', 'History unavailable. The original session is read-only.'],
    err_unverified: ['无法核对原生会话，历史暂时只读。请重试或另开会话。', 'History unavailable. Check again or start a new session.'],
    err_environment: ['SSH 已连接，但无法识别远端运行环境。请检查非交互登录环境后重试。','SSH connected. Check the non-interactive login shell and try again.'],
    err_powershell: ['SSH 已连接到 Windows。请确认远端能运行 powershell.exe，然后重试。','SSH connected to Windows. Check that powershell.exe can run, then try again.'],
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
    manageHost: ['管理', 'Manage'], autoDetect: ['自动识别 Windows、macOS 和 Linux。', 'Windows, macOS and Linux are detected automatically.'],
    useSSH: ['使用已有的 SSH 配置连接主机，打开远端项目和编程助手。', 'Use your existing SSH configuration to open remote projects and coding assistants.'],
    specifyPaths: ['指定助手路径', 'Set assistant paths'], autoFind: ['自动查找', 'Detect automatically'],
    nameHint: ['留空时使用 SSH 目标', 'Defaults to the SSH target'], targetFixed: ['更换 SSH 目标请另加主机。', 'Add another host to change the SSH target.'],
    pathImpact: ['修改路径后，该助手的已有会话将转为只读。', 'If you change a path, that assistant’s history will become read-only.'],
    assistantsTitle: ['编程助手', 'Coding assistants'],
    retrySave: ['重新测试并保存', 'Retest and save'],
    shellFailed: ['PowerShell 启动失败', 'PowerShell failed to start'], saveFailed: ['保存失败', 'Save failed'],
    probeFailed: ['检测失败', 'Check failed'], runtimeFailed: ['运行环境检测失败', 'Runtime check failed'],
    homeFailed: ['目录检测失败', 'Directory check failed'], sshFailed: ['SSH 检测失败', 'SSH check failed'],
    sshPassed: ['SSH 认证通过', 'SSH authentication passed'], runtimePassed: ['运行环境检测通过', 'Runtime check passed'],
    homePassed: ['主目录检测通过', 'Home directory check passed'],
    checkNetwork: ['请检查主机和网络后重试。', 'Check the host and network and retry.'],
    checkHome: ['请检查远端主目录及访问权限。', 'Check the remote home directory and access permissions.'],
    checking_ssh: ['正在验证 SSH…', 'Checking SSH…'], checking_environment: ['正在检测运行环境…', 'Checking runtime…'],
    checking_path: ['正在检查主目录…', 'Checking home directory…'], checking_assistants: ['正在检测编程助手…', 'Checking assistants…'],
    checking_storage: ['正在保存…', 'Saving…'],
    waitingSave: ['取消未确认，正在等待保存结果…', 'Cancellation not confirmed. Waiting for the save result…'],
    launch: ['启动失败，请检查助手路径和执行权限。','Launch failed. Check the executable path and permissions.'],
    err_launch: ['无法启动助手，请检查路径和执行权限。','Cannot start the assistant. Check the executable path and permissions.'],
    testConnection: ['测试连接', 'Test connection'], lastChecked: ['上次检测', 'Last checked'],
    noCheckTime: ['暂无检测时间', 'No check time recorded'],
    openDirectory: ['打开目录', 'Open directory'],
    pickerTitle: ['助手与模型', 'Assistant and model'], pickerSettings: ['主机设置', 'Host settings'],
    effortDefault: ['默认', 'Default'], effort_low: ['低', 'Low'], effort_medium: ['中', 'Medium'], effort_high: ['高', 'High'],
  }
  const dictionaries = Object.fromEntries(['zh', 'en'].map((lang, i) => [lang,
    Object.fromEntries(Object.entries(labels).map(([key, value]) => [key, value[i]]))]))
  const remote = id => typeof id === 'string' && id.startsWith('nexus-')
  const names = { codex: 'Codex CLI', claude: 'Claude Code', agy: 'Google Antigravity CLI' }
  const css = `
    .nx { --nx-text:var(--dsw-alias-label-primary); --nx-muted:var(--dsw-alias-label-secondary);
      --nx-base:var(--dsw-alias-bg-base); --nx-accent:var(--dsw-alias-state-business-primary);
      --nx-line:var(--dsw-alias-border-l3); --nx-hover:var(--dsw-alias-interactive-bg-hover);
      min-width:0; color:var(--nx-text); font:var(--dsw-font-s-14); overflow-wrap:anywhere }
    .nx, .nx * { box-sizing:border-box }
    .nx-env,.nx-switch { display:flex; align-items:center; gap:var(--olumi-gap-inline); min-width:0 }
    .nx-env { order:-1; flex:none; max-width:42% }
    .nx-switch { width:100%; max-width:100% }
    .nx-switch > span:first-child { max-width:46% }
    .nx .nx-chip { flex:1; overflow:hidden; text-overflow:ellipsis; justify-content:flex-start }
    .nx .nx-path { display:block; text-align:left; white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; min-width:0 }
    .nx-path > .nx-muted { display:block }
    .nx .nx-browse,.nx .nx-recent { max-height:30dvh; overflow:auto; border-block:1px solid var(--nx-line); padding-block:var(--olumi-gap-inline) }
    .nx .nx-recent { max-height:16dvh }
    .nx .nx-place { display:flex; align-items:end; gap:var(--olumi-gap-inline); min-width:0 }
    .nx .nx-place label { flex:1 }
    .nx-row { display:flex; align-items:center; gap:var(--olumi-gap-inline); flex-wrap:wrap }
    .nx-end { justify-content:flex-end }
    .nx-col { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--olumi-gap-field); min-width:0 }
    .nx-grow { min-width:0; flex:1 }
    .nx-muted { font:var(--dsw-font-xs-13); color:var(--dsw-alias-label-secondary) }
    .nx [role=alert] { color:var(--dsw-alias-state-error-primary) }
    .nx-btn { max-width:100%; min-width:0 }
    .nx .nx-nav { display:flex; width:100%; height:auto; min-height:36px; padding:var(--olumi-gap-inline);
      justify-content:flex-start; text-align:left; white-space:normal; overflow-wrap:anywhere }
    .nx .nx-nav > * { min-width:0; max-width:100% }
    .nx-clip { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0 }
    .nx-field { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--olumi-gap-tight); font:var(--dsw-font-xs-13); min-width:0 }
    .nx-field input { width:100%; min-width:0 }
    .nx :is(textarea,summary):focus-visible { outline:2px solid var(--dsw-focus-ring-color,var(--nx-accent)); outline-offset:2px }
    .nx.nx-turn { width:100%; font-size:15px; line-height:1.65; padding-block:12px; user-select:text }
    .nx .nx-message { white-space:pre-wrap; margin:8px 0; overflow-wrap:anywhere }
    .nx.nx-user { width:fit-content; max-width:88%; padding:10px 16px; border-radius:var(--dsw-radius-lg);
      white-space:pre-wrap; background:var(--dsw-alias-bg-layer-2); margin:12px 0 4px auto; user-select:text }
    .nx summary { cursor:pointer; font:var(--dsw-font-xs-13); color:var(--nx-muted) }
    .nx pre { white-space:pre-wrap; word-break:break-word; font-size:13px; max-height:32dvh; user-select:text;
      overflow:auto; padding:12px; border-radius:var(--dsw-radius-sm); background:var(--dsw-alias-bg-layer-2); margin:6px 0 }
    .nx.nx-composer { width:min(calc(100% - 2 * var(--dsh-composer-side-clearance,16px)),var(--olumi-composer-width));
      margin:var(--olumi-gap-inline) auto; min-width:0 }
    .nx .nx-target { display:flex; align-items:center; gap:var(--olumi-gap-inline); max-height:10dvh; overflow:auto; padding-inline:var(--olumi-gap-inline) }
    @container olumi-composer (width > 420px) { .nx .nx-target { max-width:52cqw } }
    .nx .nx-target svg { flex:none }
    .nx .nx-model { max-width:100%; min-width:0; color:var(--nx-muted) }
    .nx.nx-composer textarea { display:block; width:100%; resize:none; field-sizing:content; max-height:min(30dvh,336px);
      color:inherit; background:transparent; border:0; padding:0; font-size:calc(15px + var(--dsh-content-font-delta,0px)) }
    .nx .nx-new-input { min-height:3em }
    .nx .nx-chat-input { min-height:1.5em }
    .nx-chat-controls { display:flex; justify-content:flex-end; gap:var(--olumi-gap-inline); align-items:center; margin-top:var(--olumi-gap-tight) }
    .nx-chat-controls .nx-model { height:auto; min-height:28px }
    .nx-chat-controls .nx-clip { white-space:normal; overflow-wrap:anywhere }
    .nx .nx-send { border-radius:50%; padding:0; width:36px; height:36px }
    .nx .nx-approvals { max-height:36dvh; overflow:auto; padding:var(--olumi-gap-inline) }
    .nx .nx-approvals section { border-inline-start:2px solid var(--nx-accent); padding:var(--olumi-gap-inline) var(--olumi-gap-field) }
    .nx .nx-approvals pre { max-height:18dvh; unicode-bidi:isolate }
    @media (pointer:coarse) { .nx .nx-btn { min-height:44px } }
    .nx-hosts { container:nx-hosts / inline-size }
    .nx-host-intro { justify-content:space-between }
    .nx-host-intro .nx-muted { max-width:36em }
    .nx-host { border:1px solid var(--dsw-alias-settings-card-stroke); border-radius:var(--dsw-radius-lg);
      background:var(--dsw-alias-settings-card-fill); min-width:0 }
    .nx-host-head { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:center;
      gap:var(--olumi-gap-inline); padding:var(--olumi-gap-inline) var(--olumi-gap-field) }
    .nx-host .nx-host-toggle { display:flex; min-width:0; height:auto; padding:var(--olumi-gap-inline) 0;
      text-align:start; gap:var(--olumi-gap-field); overflow-wrap:anywhere; white-space:normal }
    .nx-host-toggle svg,.nx-host-foot svg { flex:none }
    .nx-host-toggle strong { font:var(--dsw-font-base-strong-16) }
    .nx-machine { display:inline-flex; color:var(--nx-muted) }
    .nx-machine svg { width:40px; height:40px; stroke-width:1.1 }
    .nx-host-summary { display:block; font:var(--dsw-font-xxs-12); color:var(--nx-muted); margin-top:var(--olumi-gap-tight) }
    .nx-host-assistants { margin-inline:var(--olumi-gap-field); padding-block:var(--olumi-gap-field);
      border-top:1px solid var(--nx-line); display:grid; gap:var(--olumi-gap-inline) }
    .nx-host-assistant { display:grid; grid-template-columns:auto minmax(0,1fr); gap:var(--olumi-gap-inline); align-items:center }
    .nx-host-assistant > svg { color:var(--nx-muted) }
    .nx-host-foot { padding:var(--olumi-gap-inline) var(--olumi-gap-field); border-top:1px solid var(--nx-line);
      border-radius:0 0 var(--dsw-radius-lg) var(--dsw-radius-lg); background:var(--dsw-alias-bg-layer-1) }
    .nx-host-foot .nx-muted { font:var(--dsw-font-xxs-12) }
    .nx-host .nx-btn.nx-open-directory { font-weight:600 }
    .nx-host-detail > :is(.nx-check-error,[role=status]) { margin:0 var(--olumi-gap-field) var(--olumi-gap-field) }
    .nx-check-error { display:grid; gap:var(--olumi-gap-inline); padding:var(--olumi-gap-field); border-radius:var(--dsw-radius-sm);
      background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent) }
    @container nx-hosts (max-width:460px) {
      .nx-host-intro { flex-direction:column; align-items:flex-start }
      .nx-host-head { grid-template-columns:minmax(0,1fr) auto; gap:var(--olumi-gap-tight); padding:var(--olumi-gap-inline) }
      .nx-host-status { grid-row:2; grid-column:1/-1; padding-inline-start:40px }
      .nx-host .nx-host-toggle { gap:var(--olumi-gap-inline) }
      .nx-machine svg { width:32px; height:32px }
      .nx-host-assistant { align-items:start }
      .nx-host-assistants { gap:var(--olumi-gap-field) }
      .nx-host-foot .nx-muted { flex-basis:100% }
      .nx-host-foot { padding:var(--olumi-gap-inline) }
    }
    @media (prefers-reduced-motion:no-preference) {
      .nx-host-detail { animation:nx-host-in var(--olumi-popup-duration) ease-out }
      @keyframes nx-host-in { from { opacity:0 } }
    }
    .nx-picker-anchor { display:inline-flex; min-width:0; max-width:100% }
    .nx-picker-anchor .nx-model { min-width:0; max-width:100%; color:var(--dsw-alias-label-secondary); font:var(--dsw-font-xs-13) }
    .nx.nx-picker { flex:none; width:min(320px,calc(100vw - 40px)); max-width:100%; padding:var(--olumi-gap-tight);
      font:var(--dsw-font-xs-13); color:var(--dsw-alias-label-primary) }
    .nx-picker > .nx-row { padding-inline:var(--olumi-gap-tight) }
    .nx-picker strong { font:var(--dsw-font-s-14); font-weight:600 }
    .nx-picker .nx-catalog-target { font:var(--dsw-font-xxs-12); color:var(--dsw-alias-label-secondary); padding-inline:var(--olumi-gap-tight);
      white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; max-height:12dvh; overflow:auto }
    .nx-picker .nx-btn { min-width:0; min-height:32px; height:auto; padding:var(--olumi-gap-tight) var(--olumi-gap-inline);
      border-radius:var(--olumi-menu-row-radius); white-space:normal; overflow-wrap:anywhere }
    .nx-picker .nx-btn:focus-visible { outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary)); outline-offset:-2px }
    .nx-picker .nx-btn.nx-primary { color:var(--dsw-alias-label-primary-foreground); padding-inline:var(--olumi-gap-field); border-radius:var(--dsw-radius-sm) }
    .nx-agents,.nx-effort > div { display:flex; gap:var(--olumi-gap-tight); margin-block:var(--olumi-gap-tight) }
    .nx-picker :is(.nx-agents,.nx-effort) .nx-btn { flex:1; padding-inline:var(--olumi-gap-tight); font:var(--dsw-font-xxs-12) }
    .nx-agents .nx-btn > span { min-width:0; display:flex; align-items:center; justify-content:center; gap:var(--olumi-gap-tight); flex-wrap:wrap }
    .nx-agents .nx-btn:nth-child(2) svg,.nx-models .nx-nav svg { color:var(--dsw-alias-brand-primary) }
    .nx-picker .nx-btn[aria-pressed=true] { background:var(--dsw-alias-interactive-bg-hover); font-weight:600 }
    .nx-models { max-height:28dvh; overflow:auto; padding-bottom:var(--olumi-gap-tight); border-bottom:1px solid var(--dsw-alias-border-l3) }
    .nx-models .nx-nav > span { width:100% }
    .nx-models [role=status],.nx-picker [role=alert] { padding:var(--olumi-gap-inline) }
    .nx-effort { padding:var(--olumi-gap-field) var(--olumi-gap-tight) var(--olumi-gap-tight); font:var(--dsw-font-xxs-12); color:var(--dsw-alias-label-secondary) }
    .nx-effort > div { background:var(--dsw-alias-bg-layer-1); border-radius:var(--dsw-radius-sm); flex-wrap:wrap }
    .nx-picker .nx-effort .nx-btn { flex-basis:3em }
    .nx-picker .nx-effort .nx-btn[aria-pressed=true] { background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); box-shadow:var(--dsw-elevation-stroke) }
    .nx-picker > .nx-row:last-child { margin-top:var(--olumi-gap-inline) }
    @media (pointer:coarse) { .nx-picker .nx-btn { min-height:44px } }
  `
  const terminal = 'M3 4h18v12H3z M7 20h10 M12 16v4 M7 8l2 2-2 2 M12 12h4'
  const folder = 'M3 5h7l2 3h9v12H3z'
  function icon(path, size = 16) {
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', stroke: 'currentColor', fill: 'none',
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
    return h(UI.Button, { type: 'button', className: `nx-btn ${className}`, onClick, disabled,
      variant:className.includes('nx-primary') ? 'primary' : 'ghost', ...props }, label)
  }
  function field(label, value, set, props = {}, options) {
    return h(options ? 'div' : 'label', { className: 'nx-field' }, label, options
      ? h(UI.Select, {label,value,onChange:set,...props,options:options.map(([id,text,disabled])=>({value:id,label:text,disabled}))})
      : h(UI.Input, { 'aria-label': label, value, onChange: e => set(e.target.value), ...props }))
  }
  function Dialog({ title, close, t, children, locked, actions, wide }) {
    return h(UI.Dialog, { title, open:true, wide, onClose:()=>{ if (!locked) close() },
      actions:actions ?? button(t('close'),close,'',locked) }, h('div',{className:'nx nx-col'},children))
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
      try { await action(() => alive.current) } catch (e) { fail(e.code === 'timeout' && e.stage === 'assistants' ? t('assistantTimeout') : diagnostic(t, e.code)) }
      finally { lock.current = false; pending(false) }
    }
    return { busy, run, feedback: busy ? h(UI.StatusIndicator, {state:'ongoing',label:t('busy')}) : error && h(UI.Feedback,{title:error}) }
  }

  function apply(ctx) {
    ctx.effect(() => ctx.locale.register(ns, dictionaries), 'Nexus: translations')
    const controller = new AbortController()
    ctx.effect(() => () => controller.abort(), 'Nexus: cancel requests')
    async function request(op, params = {}) {
      const response = await fetch('/api/nexus', { method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-Nexus': '1' }, body: JSON.stringify({ op, ...params }) })
      const result = await response.json()
      if (!response.ok || result.error) throw Object.assign(new Error(result.error), { code: result.code, stage:result.stage })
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
    const probeStages = ['ssh', 'environment', 'path', 'assistants', 'storage']
    function probeReason(t, code) {
      if (code === 'unknown') return t('checkNetwork')
      const hint = ['timeout', 'unreachable'].includes(code) ? 'checkNetwork' : code === 'path' ? 'checkHome' : null
      return [diagnostic(t, code), hint && t(hint)].filter(Boolean).join(' ')
    }
    function probeError(t, {stage, code}) {
      const title = code === 'powershell' ? 'shellFailed' : code === 'storage' ? 'saveFailed'
        : ['invalid','busy','duplicate','stale'].includes(code) ? 'probeFailed'
        : ({ssh:'sshFailed', environment:'runtimeFailed', path:'homeFailed'})[stage] ?? 'probeFailed'
      const passed = ['sshPassed', 'runtimePassed', 'homePassed'].filter((_, i) => i < probeStages.indexOf(stage))
      return h('div', {className:'nx-check-error'},
        passed.length > 0 && h(UI.StatusIndicator, {state:'done', label:passed.map(key => t(key)).join(' · ')}),
        h(UI.Feedback, {title:t(title), description:probeReason(t,code)}))
    }
    function useProbe(t) {
      const active = useRef(null)
      const [stage, progress] = useState(null)
      const [error, fail] = useState(null)
      function abandon() {
        const probe = active.current
        if (!probe) return
        active.current = null
        clearTimeout(probe.timer)
        if (probe.started && !probe.finished && !probe.cancelling) request('cancelProbe', {requestId:probe.id}).catch(() => {})
      }
      useEffect(() => { progress(null); return abandon }, [])
      async function stop(close) {
        const probe = active.current
        if (!probe) return close?.()
        if (probe.finished || probe.cancelling) return
        probe.cancelling = true
        probe.onCancelled = close
        clearTimeout(probe.timer)
        if (probe.started) {
          const result = await request('cancelProbe',{requestId:probe.id}).catch(()=>null)
          if (active.current !== probe || probe.finished) return
          if (!result?.cancelled) {
            probe.cancelling = false
            progress('waitingSave')
            return
          }
        }
        active.current = null
        progress(null)
        close?.()
      }
      async function start(op, params, done) {
        if (active.current) return
        const probe = active.current = {id:crypto.randomUUID()}
        const requestId = probe.id
        fail(null)
        progress('busy')
        async function poll() {
          clearTimeout(probe.timer)
          const result = await request('probeStatus', {requestId}).catch(() => null)
          if (active.current !== probe || probe.finished || probe.cancelling) return
          if (probeStages.includes(result?.stage)) progress(`checking_${result.stage}`)
          probe.timer = setTimeout(poll, 350)
        }
        let failure
        try {
          await request('prepareProbe',{requestId})
          if (active.current !== probe) {
            await request('cancelProbe',{requestId})
            return
          }
          probe.started = true
          probe.timer = setTimeout(poll, 250)
          await request(op, {...params, requestId})
        } catch (e) { failure = e }
        if (active.current !== probe) return
        if (probe.cancelling && ['closed','stale'].includes(failure?.code)) {
          active.current = null
          progress(null)
          probe.onCancelled?.()
          return
        }
        probe.finished = true
        clearTimeout(probe.timer)
        if (!failure || op === 'testHost') await index.refresh()
        if (active.current !== probe) return
        active.current = null
        progress(null)
        // The refreshed record owns persisted failures. A later successful edit
        // must not leave a second copy of an obsolete error on its card.
        if (failure) {
          const record = op === 'testHost' && index.read().data?.hosts.find(host => host.id === params.id)
          if (!failure.code || record?.connection !== failure.code) fail(failure)
        } else done?.()
      }
      const feedback = stage ? h(UI.StatusIndicator, {state:'ongoing', label:t(stage)}) : error && probeError(t,error)
      return {busy:!!stage, start, error, feedback, stop}
    }
    function connection(t, { connection, assistants }) {
      if (!connection) return t('unchecked')
      if (['environment','powershell','path'].includes(connection)) return `${t('sshPassed')} · ${probeReason(t, connection)}`
      if (connection !== 'ready') return connection === 'unknown' ? t('failedCheck')
        : `${t('failedCheck')} · ${probeReason(t, connection)}`
      return Object.values(assistants).some(a => a.status === 'ready') ? t('verified') : `${t('verified')} · ${t('attention')}`
    }
    function HostForm({ t, host, aliases, saved, cancel }) {
      const [name, rename] = useState(host?.name ?? '')
      const [target, change] = useState(host?.target ?? '')
      const [paths, edit] = useState(host?.paths ?? {})
      const [expanded, expand] = useState(false)
      const { busy, start, error, feedback, stop } = useProbe(t)
      const close = () => stop(cancel)
      const save = () => start('saveHost', {id:host?.id, name:name.trim() || target.trim(), target:target.trim(), paths},
        () => saved(target.trim()))
      return h(UI.Dialog, { open:true, onClose:close, title:t(host ? 'editHost' : 'newHost'), actions:[
        button(t('cancel'), close, '', false, {key:'cancel'}),
        button(t(error ? 'retrySave' : 'save'), save, 'nx-primary', busy || !target.trim(), {key:'save'}),
      ] }, h('div', {className:'nx nx-col'},
        h('div', {className:'nx-muted'}, t(host ? 'targetFixed' : 'autoDetect')),
        host ? field(t('target'), target, change, {readOnly:true}) : h('div', {className:'nx-field'}, t('target'),
          h(UI.Combobox, { label:t('target'), value:target, onChange:change, allowCustom:true, busy,
            options:aliases.map(value => ({value, label:value})), emptyLabel:t('targetHint') }),
          h('span', {className:'nx-muted'}, t('targetHint'))),
        field(t('name'), name, rename, {disabled:busy, placeholder:target || t('nameHint'), 'data-modal-autofocus':host ? true : undefined}),
        h('div', null, button(t('specifyPaths'), () => expand(!expanded), '', busy,
          {'aria-expanded':expanded, icon:icon(expanded ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6')})),
        expanded && h(UI.SettingsGroup, {title:t('executable')},
          host && h('span', {className:'nx-muted'}, t('pathImpact')),
          Object.keys(names).map(key => h('div', {key}, field(names[key], paths[key] ?? '',
            value => edit({...paths, [key]:value || undefined}), {disabled:busy, placeholder:t('autoFind'), spellCheck:false, dir:'ltr'})))),
        feedback))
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
      const windows = host.environment?.platform === 'windows'
      const root = windows ? path.match(/^[a-z]:[\\/]/i)?.[0] : '/'
      const separator = windows ? '\\' : '/'
      const normalized = windows ? path.replaceAll('/', separator) : path
      const parent = root && path.startsWith(root) && path !== root
        ? normalized.slice(0, Math.max(root.length, normalized.lastIndexOf(separator,normalized.length-2))) : null
      return h(Dialog, { title:t('directory'), close, t, locked:busy, wide:true,
        actions:[button(t('cancel'),close,'',busy,{key:'cancel'}),
          button(t(view.resolved?'confirmPath':'saveProject'),confirm,'nx-primary',busy || !!view.loading || !path,{key:'select'})] },
        h(UI.ListRow,{icon:icon(terminal),label:host.name,description:host.target}),
        h('form',{className:'nx-place',onSubmit:e=>{ e.preventDefault(); if (!busy && path) browse(path) }},
          field(t('path'),path,edit,{disabled:busy,dir:'ltr',spellCheck:false,'data-modal-autofocus':true,
            onKeyDown:e=>{if(e.key==='Enter' && (e.nativeEvent.isComposing || e.nativeEvent.keyCode===229)) e.preventDefault()}}),
          button(t('browse'),()=>browse(path),'',busy || !path)),
        h('div',{className:'nx-row'},button(t('up'),()=>browse(parent),'',busy || !parent),
          button(t('home'),()=>browse('~'),'',busy),button(t('root'),()=>browse(root),'',busy || !root)),
        recent.length>0 && h('div',{className:'nx-recent'},h('strong',null,t('recent')),recent.map(p=>
          button(p.path,()=>browse(p.path),'nx-nav nx-path',busy,{key:p.id,title:p.path}))),
        view.loading && h(UI.StatusIndicator,{state:'ongoing',label:t('loading')}),
        view.error && h(UI.Feedback,{title:view.error}),
        view.paths && h('div',{className:'nx-browse'},view.paths.length ? view.paths.map(item=>
          button(h(UI.ListRow,{icon:icon(folder),label:item.slice(item.lastIndexOf(separator)+1)}),
            ()=>browse(item),'nx-nav',busy,{key:item,title:item})) : t('noDirs')),
        h('div',{role:'status',className:'nx-path'},view.resolved ? t('resolved') : t('current'),h('div',{dir:'ltr'},path)),
        feedback)
    }
    function Remove({ t, projects, data, host, cancel, close }) {
      const { busy, run, feedback } = useAction(t)
      const affected = data.sessions.filter(s=>projects.some(p=>p.id===s.projectId))
      const inUse = affected.some(s=>s.busy)
      const remove = () => run(async live => {
        const ids = projects.map(p => p.id)
        const sessions = data.sessions.filter(s => ids.includes(s.projectId)).map(s => s.id)
        await request(host ? 'removeHost' : 'removeProject', { id: host ? host.id : ids[0], projects: ids, sessions })
        await index.refresh()
        if (live()) close()
      })
      return h(Dialog, { t, title: t(host ? 'removeHost' : 'removeProject'), close: cancel, locked:busy,
        actions:[button(t('cancel'),cancel,'',busy,{key:'cancel','data-modal-autofocus':true}),
          button(t('unlink'),remove,'nx-primary',busy || inUse,{key:'unlink'})] },
        host && h('strong', null, `${host.name} · ${host.target}`), t('impact'),
        h('strong',null,`${projects.length}${t('projectCount')} · ${affected.length}${t('sessionCount')}`),
        !!projects.length && h('details',null,h('summary',null,t('details')),projects.map(p =>
          h('div', { key: p.id,className:'nx-path' }, projectName(data, p), ' · ', p.path,
            affected.filter(s=>s.projectId===p.id).map(s=>h('div',{className:'nx-muted',key:s.id},s.title))))),
        inUse && h(UI.Feedback,{title:t('inUse')}), feedback)
    }
    function Project({ project, data, t, close }) {
      const [removing, remove] = useState(false)
      const { busy, run, feedback } = useAction(t)
      const sessions = data.sessions.filter(s => s.projectId === project.id)
      const open = id => { ctx.uiWorkspace.openSession(id); close() }
      const history = s => run(async live => {
        if (s.hasHistory && !s.busy && !s.readOnly) {
          try { await request('resume',{id:s.id}) }
          catch (error) {
            // A rejected verification locks the persisted history. A lost response is not a verdict.
            if (!error.code) throw error
          }
          await sessionStore(s.id).refresh()
        }
        if (live()) open(s.id)
      })
      const create = () => run(async live => {
        const { id } = await request('create', { projectId: project.id, deferChoice:true })
        index.refresh()
        if (live()) open(id)
      })
      if (removing) return h(Remove, { t, data, projects: [project], cancel: () => remove(false), close })
      return h(Dialog, { t, title: projectName(data, project), close, locked:busy, wide:true,
        actions:[button(t('removeProject'), () => remove(true), '', busy || sessions.some(s=>s.busy),{key:'remove'}),
          button(t('close'),close,'',busy,{key:'close'}),
          supported() ? button(t('newSession'),create,'nx-primary',busy,{key:'create'}) : t('upgrade')] },
        h('div', {className:'nx-path'}, project.path),
        feedback, h('section', null, h('strong', null, t('history')),
          sessions.map(s => button(h(UI.ListRow,{label:s.title,description:names[s.assistant] ?? 'Nexus'},
            s.readOnly ? t('readOnly') : s.busy ? t('running') : null), () => history(s), 'nx-nav', busy,
            { key: s.id, 'aria-label':`${s.title} · ${names[s.assistant] ?? 'Nexus'}` })),
          h('div', { className: 'nx-muted' }, t('exclusive'))))
    }
    function Manager({ data, t, enter }) {
      const [target, choose] = useState(data.hosts[0]?.target)
      const [edit, editing] = useState(null)
      const done = value => { choose(value); editing(null) }
      const close = () => editing(null)
      let dialog
      if (edit?.action === 'directory') dialog = h(Directory, {t, host:edit.host, data, close, enter})
      else if (edit?.action === 'remove') dialog = h(Remove, {t, host:edit.host, data,
        projects:data.projects.filter(p => p.hostId === edit.host.id), close, cancel:close})
      else if (edit) dialog = h(HostForm, {t, host:edit.host, aliases:data.aliases, saved:done, cancel:close})
      return h('div', {className:'nx-col nx-hosts'},
        h('div', {className:'nx-row nx-host-intro'}, h('span', {className:'nx-grow nx-muted'}, t('useSSH')),
          button(t('newHost'), () => editing({action:'add'}), 'nx-primary', false, {icon:icon('M12 5v14M5 12h14')})),
        data.hosts.map(host => h(HostCard, {key:host.id, t, host, editing, expanded:host.target === target,
          removeDisabled:data.sessions.some(s=>s.busy && data.projects.some(p=>p.id===s.projectId && p.hostId===host.id)),
          toggle:() => choose(target === host.target ? null : host.target)})),
        dialog)
    }
    function machine(platform) {
      const path = platform === 'linux' ? 'M3 3h18v5H3z M3 10h18v5H3z M3 17h18v5H3z M6 5.5h5m-5 7h5m-5 7h5 M18 5.5h.1M18 12.5h.1M18 19.5h.1'
        : platform === 'darwin' ? 'M2 12l6-5h14v7l-6 4H2z M2 12h14l6-5 M16 12v6 M5 15h3m4 0h.1'
        : 'M2 4h15v13H2z M19 4h3v15h-3 M5 8l2 2-2 2m4 0h4 M9 17v3m-5 0h10'
      return h('span', {className:'nx-machine'}, icon(path))
    }
    const assistantIcons = {
      codex:'M7 3h10l5 9-5 9H7l-5-9z M7 9l3 3-3 3m5 0h4',
      claude:'M12 2v20M2 12h20M5 5l14 14M5 19L19 5M8 3l8 18M3 16l18-8M3 8l18 8M8 21l8-18',
      agy:'M2 20L10 5q2-4 4 0l8 15-10-5z',
    }
    function HostCard({ t, host, editing, expanded, toggle, removeDisabled }) {
      const [menu, show] = useState(false)
      const trigger = useRef(null)
      const {busy, start, feedback, error, stop} = useProbe(t)
      const {platform, shell, version} = host.environment ?? {}
      const system = {windows:'Windows', darwin:'macOS', linux:'Linux', posix:'POSIX'}[platform]
      const summary = [host.target, system, [shell,version].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
      const failed = !!host.connection && host.connection !== 'ready'
      const stage = ['environment','powershell'].includes(host.connection) ? 'environment' : host.connection === 'path' ? 'path' : 'ssh'
      const failureLabel = {ssh:'failedCheck', environment:'runtimeFailed', path:'homeFailed'}[stage]
      const label = t(failed ? failureLabel : host.connection ? 'verified' : 'unchecked')
      return h('article', {className:'nx-host'},
        h('div', {className:'nx-host-head'},
          h(UI.Button, {className:'nx-host-toggle', 'aria-label':host.name, 'aria-expanded':expanded, onClick:toggle},
            machine(platform), h('span', {className:'nx-grow'}, h('strong', null, host.name),
              h('span', {className:'nx-host-summary'}, summary)),
            icon(expanded ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6')),
          h('div', {className:'nx-host-status'}, h(UI.StatusIndicator, {state:failed ? 'warning' : host.connection ? 'done' : 'idle', label})),
          h(UI.Popover, {open:menu, onOpen:() => show(true), onClose:() => show(false),
            trigger:{ref:trigger, size:'sm', 'aria-label':`${t('manageHost')} ${host.name}`, disabled:busy, icon:icon('M4 12h1m6 0h1m6 0h1')},
            items:[{id:'edit', label:t('editHost')}, {id:'remove', label:t('removeHost'), disabled:removeDisabled}],
            onSelect:action => { show(false); trigger.current?.focus(); editing({action, host}) }})),
        expanded && h('div', {className:'nx-host-detail'},
          !failed && h('div', {className:'nx-host-assistants'},
            h('span', {className:'nx-muted'}, t('assistantsTitle')),
            Object.entries(host.assistants).map(([assistant, info]) => h('div', {className:'nx-host-assistant',key:assistant},
              icon(assistantIcons[assistant]), h(UI.SettingsRow, {label:names[assistant], description:info.version},
                h(UI.StatusIndicator, {state:info.status === 'ready' ? 'done' : 'warning',
                  label:t(info.status === 'protocol' ? 'err_protocol' : info.status)}),
                button(t('retest'), () => start('testHost', {id:host.id, assistant}),
                  '', busy, {size:'sm', 'aria-label':`${t('retest')} ${names[assistant]}`}))))),
          failed && !busy && !error && probeError(t, {code:host.connection,stage}),
          feedback,
          h('div', {className:'nx-row nx-host-foot'},
            h('span', {className:'nx-row nx-grow nx-muted'}, icon('M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2'),
              host.checkedAt ? `${t('lastChecked')} · ${new Date(host.checkedAt).toLocaleString()}` : t('noCheckTime')),
            busy ? button(t('cancel'), () => stop()) : button(t('testConnection'), () => start('testHost', {id:host.id, connectionOnly:true}), '', false,
              {icon:icon('M20 10a8 8 0 1 0 0 5M20 4v6h-6')}),
            supported() && !failed && button(t('openDirectory'), () => editing({action:'directory', host}), 'nx-open-directory', busy,
              {icon:icon('M3 5h7l2 3h9v12H3z')}))))
    }
    function status(t,error) {
      return error ? h('div',{role:'alert'},t('disconnected'),button(t('refresh'),index.refresh)) : t('loading')
    }
    function Settings({t, close, useSessions}) {
      const {data,error}=index.use()
      useEffect(()=>{ if (index.read().data) index.refresh() },[])
      const from = useSessions(list => Object.values(list.byId).find(s => s.retainedBy.mainView)?.id)
      const enter = id => { close(); openRemote(id, from) }
      return h('section',{className:'nx nx-settings'},h('style',null,css),h(UI.SettingsLayout,{title:t('connections')},
        !supported() && h('div',{role:'status'},t('upgrade')),
        data && h(Manager,{data,t,enter}), (!data || error) && status(t,error)))
    }
    function Sidebar({ t, busy }) {
      const { data, error } = index.use()
      const [open, show] = useState(false)
      const close = () => show(false)
      const project = data?.projects.find(p => p.id === open)
      return h('div', { className:'nx' }, h('style',null,css),
        button(icon('M3 4h18v12H3z M7 20h10 M12 16v4 M7 8l2 2-2 2 M12 12h4'),()=>{show(true);index.refresh()},'',busy,
          {'aria-label':t('projects'),title:t('projects'),'aria-haspopup':'dialog',style:{minHeight:28,width:28,padding:0}}),
        open && (project && !error ? h(Project,{t,project,data,close}) : h(Dialog,{t,title:t('projects'),close,wide:true,
          actions:[button(t('manage'),()=>{close();manage()},'',false,{key:'manage'}),button(t('close'),close,'',false,{key:'close'})]},
          !data || error ? status(t,error) : !data.projects.length ? h(UI.EmptyState,{title:t('empty')}) : data.hosts.map(host=>{
            const projects=data.projects.filter(p=>p.hostId===host.id)
            return !!projects.length && h('section',{key:host.id},h(UI.ListRow,{icon:icon(terminal),label:host.name,description:host.target}),
              projects.map(p=>button(h('span',{className:'nx-path'},p.name,h('span',{className:'nx-muted'},p.path)),()=>show(p.id),'nx-nav',false,
                {key:p.id,'aria-label':projectName(data,p),title:p.path})))
          }))))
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
      const options=[{value:'local',label:t('local'),description:t('localHint'),icon:icon('M3 4h18v12H3z M7 20h10 M12 16v4')},
        ...(data?.hosts ?? []).map(item=>({value:item.id,label:item.name,icon:icon(terminal),disabled:!!error,
          description:`${item.target} · ${connection(t,item)}`})),
        {value:'settings',label:t('manage'),icon:icon('M4 7h4m4 0h8 M4 17h8m4 0h4 M8 5h4v4H8z M12 15h4v4h-4z')}]
      function pick(value) {
        if (locked) return
        if (value==='local') { if(host) local(); return }
        if (value==='settings') return manage()
        show(value)
      }
      return h('div',{className:host?'nx nx-row nx-switch':'nx nx-env'},!host && h('style',null,css),
        h(UI.ContextPicker,{label:t('environment'),value:host?.id ?? 'local',options,onChange:pick,disabled:locked}),
        h('span',{'aria-hidden':true,className:'nx-muted'},'/'),
        host && button(project.name,()=>pick(host.id),'nx-chip',locked,
          {icon:icon(folder),size:'sm',title:project.path,'aria-label':project.path,'aria-haspopup':'dialog'}),
        error && button(t('refresh'),index.refresh),
        target && !error && h(Directory,{key:target.id,t,host:target,data,close,
          initial:target.id===host?.id ? project.path : null,enter:next=>{close();openRemote(next,id,draft)}}))
    }
    function Workspace({t,useSessions,renderFactorySlot,open,anchorRef,selectedId,onPick,onClose}) {
      const id=useSessions(list=>Object.values(list.byId).find(s=>s.retainedBy.mainView)?.id)
      return h('div',{style:{display:'contents'}},supported() ? h(Environment,{key:id,id,t}) :
        h('span',{role:'status',style:{order:-1}},t('upgrade')),
        renderFactorySlot('workspace.picker',{open,anchorRef,selectedId,onPick,onClose}))
    }
    function useCatalogs(store, project, host, lastRejection) {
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
          // Keep only the suggested IDs with the session draft, never the validation result.
          if (key && key !== store.candidate?.key) store.candidate = { key }
          state = { key, batch, groups: {}, suggested: key ? store.candidate.suggested : undefined }
          notify?.()
          if (!key) return
          for (const assistant of Object.keys(names)) {
            const update = result => {
              if (batch !== state.batch) return
              if (key !== store.candidate.key) return
              if (result.models) store.candidate.suggested ??= { assistant, model: result.models[0]?.id }
              const { suggested } = store.candidate
              state = { key, batch, suggested, groups: { ...state.groups, [assistant]: result } }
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
      return { groups: key && key === result.key ? result.groups : {},
        suggested:key && key === result.key ? result.suggested : undefined, refresh, fresh }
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
      if (error.code === 'timeout') return error.stage === 'ssh' ? probeReason(t, error.code) : t('assistantTimeout')
      return error.code === 'unknown' ? t('catalogFailed') : diagnostic(t, error.code, t('catalogFailed'))
    }
    function Picker({ open, onOpen, label, close, t, session, store, target, locked, groups, refresh, fresh, current, host }) {
      const anchor = useRef(null)
      const restore = useRef(false)
      const generation = useRef(0)
      const revision = generation.current
      const [attempt, setAttempt] = useState(null)
      const { busy, run, feedback } = useAction(t)
      const { id } = session
      useEffect(() => {
        if (!open && !busy && restore.current) {
          restore.current = false
          anchor.current?.focus({ preventScroll: true })
        }
      }, [open, busy])
      const dismiss = () => {
        if (busy) return
        generation.current++
        close()
      }
      const apply = (selected, confirm = false) => run(async live => {
        if (revision !== generation.current || locked || !validChoice(groups, selected) || !fresh() ||
          store.read().data?.session !== session || store.read().error || index.read().error) return
        const { assistant, model, effort } = selected
        const ask = () => {
          generation.current++
          anchor.current?.focus({ preventScroll: true })
          setAttempt({ selected, confirm: true })
        }
        if (!confirm && session.hasHistory && assistant !== session.assistant) return ask()
        setAttempt({ selected, confirm })
        let next
        try {
          next = await request('select', { id, assistant, model, effort, confirm })
        } catch (e) {
          if (!live() || !fresh()) return
          if (e.code === 'confirm') return ask()
          if (e.code === 'rejected' || e.code === 'stale') {
            setAttempt({ selected, confirm: false })
            refresh()
          }
          throw e
        }
        await store.refresh()
        index.refresh()
        if (!live() || !fresh()) return
        generation.current++
        restore.current = next.id === id
        close()
        if (next.id !== id) openRemote(next.id,id,drafts.get(id))
      })
      const confirm = open && attempt?.confirm
      return h('span', { className: 'nx-picker-anchor' },
        h(UI.Popover, { open: open && !confirm, onOpen: () => { setAttempt(null); onOpen() }, onClose: dismiss,
          side: 'top', align: 'end', trigger: { ref: anchor, size: 'sm', className: 'nx-model', disabled: locked || busy,
            title: label, 'aria-label': label, children: h('span', { className: 'nx-clip' }, label) } },
          open && !confirm && h(ModelChoices, { t, target, locked, groups, refresh, current, host, busy, apply, anchor,
            initial: attempt?.selected, feedback: attempt && feedback, close: dismiss })),
        confirm && h(Dialog, { t, title: t('start'), close: dismiss, locked: busy,
          actions: [button(t('cancel'), dismiss, '', busy, { key: 'cancel' }),
            button(t('start'), () => apply(attempt.selected, true), 'nx-primary', locked || busy || !validChoice(groups, attempt.selected), { key: 'start' })] },
          h('div', { className: 'nx-catalog-target' }, target), selection(t, attempt.selected),
          h('div', { role: 'status' }, t('confirm')), feedback))
    }
    function ModelChoices({ t, target, locked, groups, refresh, current, host, busy, apply, anchor, initial, feedback, close }) {
      const [edit, choose] = useState(initial)
      const selected = edit ?? current
      const { assistant = 'codex', model, effort } = selected
      const group = groups[assistant]
      const efforts = group?.models?.find(m => m.id === model)?.efforts ?? []
      const valid = validChoice(groups, selected)
      const disabled = locked || busy
      const agents = {
        codex: ['Codex', 'M6 3h12l4 9-4 9H6l-4-9z M8 9l3 3-3 3 M13 15h3'],
        claude: ['Claude', 'M12 2v20 M2 12h20 M5 5l14 14 M5 19L19 5 M8 3l8 18 M3 8l18 8 M3 16l18-8 M8 21l8-18'],
        agy: ['Antigravity', 'M2 19L10 5q2-3 4 0l8 14-10-5z'],
      }
      const manual = group?.models?.length === 0 && group.manual === true
      return h('div', { className: 'nx nx-picker', role: 'group', 'aria-label': t('pickerTitle'),
        // Keep native tab traversal and editing keys. Menu owns Escape and button navigation.
        onKeyDown: event => {
          if (event.key === 'Tab' || (event.target.tagName === 'INPUT' && event.key !== 'Escape')) event.stopPropagation()
        },
        onBlur: event => {
          if (event.relatedTarget?.nodeType && event.relatedTarget !== anchor.current && !event.currentTarget.contains(event.relatedTarget)) close()
        },
      },
        h('div', { className: 'nx-row' }, h('strong', { className: 'nx-grow' }, t('pickerTitle')),
          button(icon('M20 4v6h-6 M20 10a8 8 0 1 0-1 7'), refresh, '', disabled, { title: t('refresh'), 'aria-label': t('refresh') })),
        h('div', { className: 'nx-catalog-target', dir: 'auto', title: target }, target),
        h('div', { className: 'nx-agents', role: 'group', 'aria-label': t('assistant') }, Object.entries(agents).map(([key, [text, path]]) =>
          button(h('span', null, icon(path), text), () => {
            if (key !== assistant) choose(key === current.assistant ? null : { assistant: key, model: groups[key]?.models?.[0]?.id })
          }, '', disabled, { key, title: names[key], 'aria-label': names[key], 'aria-pressed': key === assistant }))),
        h('div', { className: 'nx-models', key: assistant },
          !group ? h('div', { role: 'status' }, t('loading')) : group.error
            ? h('div', { role: 'status' }, host?.assistants[assistant]?.status === 'missing' && group.error.code === 'unknown'
              ? t('missing') : catalogError(t, group.error))
            : (group.models.length ? group.models : [{}]).map(m => {
              const checked = valid && model === m.id
              const title = `${names[assistant]} · ${m.id ?? t('default')}`
              return button(h(UI.ListRow, { label: m.name || m.id || t('default') }, checked && icon('M5 12l4 4L19 6')),
                () => { if (!checked) choose({ assistant, model: m.id }) }, 'nx-nav', disabled,
                { key: m.id ?? '', title, 'aria-pressed': checked, 'aria-label': title })
            }),
          manual && field(t('manual'), model ?? '', value => choose({ assistant, model: value }), { disabled, maxLength: 200 })),
        !!efforts.length && h('div', { className: 'nx-effort', role: 'group', 'aria-label': t('effort') }, t('effort'),
          h('div', null, [undefined, ...efforts].map(value => {
            const key = value === undefined ? 'effortDefault' : `effort_${value}`
            return button(Object.hasOwn(labels, key) ? t(key) : value, () => choose({ assistant, model, effort: value }), '', disabled,
              { key, 'aria-pressed': valid && effort === value })
          }))),
        group?.models && !valid && !feedback && h('div', { role: 'alert' }, t(edit && manual ? 'invalidId' : 'invalidChoice')),
        feedback, h('div', { className: 'nx-row' },
          button(t('pickerSettings'), () => { close(); manage() }, '', busy), h('span', { className: 'nx-grow' }),
          button(t('apply'), () => apply(selected), 'nx-primary', disabled || !valid)))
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
      const { groups, suggested, refresh, fresh } = useCatalogs(store, project, data?.session.readOnly ? undefined : host, lastRejection?.id)
      // A turn ID acknowledges receipt, not success. Follow just this submission across remounts.
      useEffect(() => {
        const sent = store.submitted
        if (!sent) return
        const turn = data?.turns.find(item => item.id === sent.turnId)
        if (offline || !turn || turn.status === 'running') return
        delete store.submitted
        if (!drafts.has(id) && turn.status === 'failed') write(sent.text)
      }, [data, offline])
      if (offline && (!data || !registry.data)) return h('div', { className: 'nx', role: 'alert' }, t('disconnected'), button(t('refresh'), retry))
      if (!data || !registry.data) return h('div', { role: 'status' }, t('loading'))
      const { session, turns } = data
      const target = host ? `${host.name} · ${project.path}` : t('detached')
      // Groups arrive independently. A later, slower result must not displace the visible choice.
      const first = Object.keys(groups).find(key => groups[key].models)
      const current = session.assistant || session.hasHistory ? session : host?.lastChoice ?? project?.lastChoice ?? attempt ?? suggested ?? {}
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
      const waiting = active && (active.stopping || stopping === active.id)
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
      const context = !session.hasHistory && !session.readOnly && host
        ? h(Environment,{t,id,host,project,draft,locked}) : null
      const modelPicker = h(Picker,{open:picker,onOpen:()=>show(true),label,t,store,groups,refresh,fresh,current,session,target,host,locked,close:()=>show(false)})
      const location = h('div', { className:'nx-target nx-muted',dir:'auto',title:target },icon(terminal),
        h('span',{className:'nx-path'},target, host && host.name!==host.target && ` · ${host.target}`))
      const sendControl = active ? button(icon('M5 5h14v14H5z'), stop, 'nx-send nx-primary', busy || waiting || !!offline || uncertain,
        { title: t('stop'), 'aria-label': t('stop') }) : button(icon('M12 20V4 M4 12l8-8 8 8'), send, 'nx-send nx-primary', disabled,
        { title:t('send'),'aria-label':t('send') })
      return h('section', { className: 'nx nx-composer' }, h('style', null, css), feedback,
        (offline || uncertain) && h('div', { role: 'alert' }, t('disconnected'), uncertain && t('err_unknown'), button(t('refresh'), retry, '', busy)),
        session.readOnly && h('div', { role: 'status' }, `${t('readOnly')} · ${diagnostic(t, session.readOnlyCode, session.readOnly)}`,
          host && !offline && !uncertain && h('div', { className: 'nx-row' },
            session.readOnlyCode !== 'history' && button(t('resume'), resume, '', busy || session.busy),
            button(t('newSession'), create, '', busy))),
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
        h('div',session.hasHistory ? null : {'data-composer-card':'','data-composer-session':id},
          h(UI.ComposerLayout,{context,tools:location,send:sendControl,model:session.hasHistory ? null : modelPicker},
          h('textarea', { 'aria-label': t('message'), placeholder: t('placeholder'), value:draft, rows:session.hasHistory ? 1 : 2,
            className:session.hasHistory ? 'nx-chat-input' : 'nx-new-input',maxLength:100000,
            readOnly:!!session.readOnly || uncertain || !host,
            onChange: e => write(e.target.value), onKeyDown: e => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
              e.preventDefault()
              if (!disabled) send()
            } }))),
        session.hasHistory && h('div',{className:'nx-chat-controls'},modelPicker))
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
        if (event.code === 'unknown' && data.session.readOnlyCode === 'unknown' && turn === data.turns.at(-1)) continue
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
    const sectionLabel = () => `${ctx.locale.bind(ns)('connections')} · SSH`
    slot('settings.section', { id:ns, order:30, label:sectionLabel },Settings)
    slot('settings.section.icon', { id:ns, label:sectionLabel },({size})=>icon(terminal,size))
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
