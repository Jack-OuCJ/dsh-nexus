import { randomUUID } from 'node:crypto'

const fail = (code, message) => { throw Object.assign(new Error(message), {code}) }
const unknown = '执行结果未知，未重发请求。请核对远端状态或新建会话。'
function unverified(s) {
  if (!s.turns.length || s.readOnly) return
  s.readOnly = '无法核对原生会话，保留只读记录。请重试或新建会话。'
  s.readOnlyCode = 'unverified'
}
const choice = ({assistant, model, effort}) => ({assistant, model, effort})
const same = (a,b) => a.assistant === b.assistant && a.model === b.model && a.effort === b.effort
const key = s => JSON.stringify([s.hostId,s.assistant,s.nativeId])

// Only durable identifiers, events and intent cross restarts. Never serialize a live permission capability.
export class Nexus {
  active = new Map()
  creating = new Set()
  closed = false
  #choiceOrder = 0

  constructor({data, registry, ssh, drivers, save, create, anchor}) {
    Object.assign(this, {data, registry, ssh, drivers, save, create, anchor})
    for (const s of data.sessions) {
      this.#choiceOrder = Math.max(this.#choiceOrder,s.pendingChoice?.order ?? 0,s.acceptedOrder ?? 0,s.beforeFirst?.order ?? 0)
      if (s.turns.length && ![s.nativeId,s.executable].every(id=>typeof id === 'string' && id.trim())) {
        s.readOnly = '原生会话绑定不完整，仅保留历史。'
        s.readOnlyCode = 'history'
      }
      for (const t of s.turns) if (t.status === 'running' || t.status === 'unknown') {
        t.status = 'unknown'
        s.readOnly ||= unknown
      }
    }
  }

  canRemove(projectIds) {
    if (projectIds.some(id => this.creating.has(id)) ||
        this.data.sessions.some(s => projectIds.includes(s.projectId) && this.active.has(s.id))) {
      fail('busy','有会话正在使用此项目，请先停止。')
    }
  }

  summary(s) {
    const {id,projectId,readOnly,title} = s
    const readOnlyCode = readOnly ? (s.readOnlyCode ?? (readOnly === unknown ? 'unknown' : 'history')) : undefined
    return {id,projectId,readOnly,readOnlyCode,title,...choice(s),busy:this.active.has(id),hasHistory:s.turns.length > 0}
  }

  // Derive preferences from live candidates, never from a chain of rollback
  // snapshots. A refusal only withdraws its own candidate, in either order.
  preferences() {
    const latest = new Map()
    for (const s of this.data.sessions) {
      const candidate = s.pendingChoice?.listed ? s.pendingChoice : s.beforeFirst
      const order = candidate?.order ?? s.acceptedOrder
      if (order > (latest.get(s.hostId)?.order ?? 0)) {
        latest.set(s.hostId,{order,value:candidate?.listed ?? s.accepted})
      }
    }
    return latest
  }

  async dispatch(input) {
    if (this.closed) fail('closed','Nexus 已关闭')
    const {op,id,projectId} = input
    if (op === 'state') {
      const aliases = await this.ssh.aliases()
      const preferences = this.preferences()
      const hosts = this.data.hosts.map(host=>({...host,lastChoice:preferences.get(host.id)?.value ?? host.lastChoice}))
      const projects = this.data.projects.map(project=>({...project,lastUsedAt:project.lastUsedAt ?? 0}))
      return {aliases,hosts,projects,sessions:this.data.sessions.map(s=>this.summary(s))}
    }
    if (op === 'create') return this.newSession(projectId,{deferChoice:input.deferChoice === true})
    if (!['session','select','send','stop','answer','resume'].includes(op)) return this.registry.dispatch(input)
    const s = this.data.sessions.find(s=>s.id === id)
    if (!s) fail('missing','未找到此会话')
    const live = this.active.get(id)
    if (op === 'session') {
      return { session:this.summary(s), turns:s.turns.map(({nativeTurnId,nonce,...t})=>({ ...t,
        ...(live?.turn?.id === t.id && live.stopping && {stopping:true}),
        approvals: live?.turn?.id === t.id ? [...live.approvals].map(([id,{text}])=>({id,text})) : [],
      })) }
    }
    if (op === 'stop' || op === 'answer') return this.control(live,input)
    if (live) fail('busy','本轮正在执行，不能改变目标。')
    // A registry archive remains final even when the executable path changes back.
    if (s.readOnly && (op !== 'resume' || this.summary(s).readOnlyCode === 'history')) fail('readonly',s.readOnly)
    const work = {controller:new AbortController(), approvals:new Map()}
    this.active.set(id,work)
    try {
      if (op === 'select') return await this.select(s,input)
      if (op === 'resume') return await this.resume(s,work)
      return await this.send(s,input,work)
    } finally {
      if (!work.running) this.release(s,work)
    }
  }

  async newSession(projectId,{selected,deferChoice,pending} = {}) {
    if (this.creating.has(projectId)) fail('busy','正在新建会话')
    this.creating.add(projectId)
    try {
      const {host,project} = await this.registry.verify(projectId)
      const id = `nexus-${randomUUID()}`
      const s = {id,projectId,hostId:host.id,path:project.path,turns:[],title:'新会话'}
      const preferred = this.preferences().get(host.id)?.value ?? host.lastChoice ?? project.lastChoice
      if (!selected && !deferChoice && preferred) {
        try { await this.validate(projectId,preferred); Object.assign(s,choice(preferred)) }
        catch { /* A stale capability is never a default. */ }
      }
      if (this.closed) fail('closed','Nexus 已关闭')
      await this.create(id)
      if (this.closed) fail('closed','Nexus 已关闭')
      const previous = project.lastUsedAt
      project.lastUsedAt = Date.now()
      this.data.sessions.push(s)
      try {
        if (selected) this.saveChoice(s,selected,pending)
        else this.save()
      } catch (error) {
        this.data.sessions.pop()
        project.lastUsedAt = previous
        throw error
      }
      return {id}
    } finally { this.creating.delete(projectId) }
  }

  async validate(projectId,selected,resetEffort = false) {
    const {assistant,model,effort} = selected
    if (!Object.hasOwn(this.drivers,assistant) || typeof assistant !== 'string') fail('invalid','请选择可用助手')
    const {models,manual,defaultEffort} = await this.registry.dispatch({op:'catalog',projectId,assistant,
      ...(resetEffort && {forModel:model})})
    const match = models.find(m=>m.id === model)
    const custom = !models.length && manual === true && typeof model === 'string' && /^[a-zA-Z0-9][\w.:/@+-]{0,199}$/.test(model)
    if ((!match && !custom && (model !== undefined || models.length)) ||
        (effort !== undefined && !match?.efforts?.includes(effort))) fail('rejected','模型或档位已失效，请重新选择。')
    if (this.closed) fail('closed','Nexus 已关闭')
    if (resetEffort && !match?.efforts?.includes(defaultEffort)) fail('new-session','无法核实原会话的默认推理强度，请另开会话。')
    return {defaultEffort,manual:custom}
  }

  async select(s,input) {
    const selected = choice(input)
    const fresh = s.turns.length && selected.assistant !== s.assistant
    if (fresh && input.confirm !== true) fail('confirm','需要确认新建会话')
    const order = ++this.#choiceOrder
    const {manual} = await this.validate(s.projectId,selected)
    const pending = {order,listed:manual ? undefined : selected}
    if (fresh) return this.newSession(s.projectId,{selected,pending})
    this.saveChoice(s,selected,pending)
    return {id:s.id}
  }

  saveChoice(s,selected,pending) {
    const host = this.registry.host(s.hostId)
    const previous = choice(s)
    const {beforeFirst,pendingChoice} = s
    // An unlisted manual ID belongs only to its session until a turn succeeds.
    if (!s.accepted && !same(previous,selected)) {
      if (pendingChoice?.listed) s.beforeFirst = pendingChoice
      else if (!beforeFirst) {
        const listed = previous.assistant && !pendingChoice ? previous :
          this.preferences().get(host.id)?.value ?? host.lastChoice ?? this.registry.project(s.projectId).lastChoice
        if (listed) s.beforeFirst = {listed}
      }
    }
    Object.assign(s,selected,{pendingChoice:pending})
    try { this.save() } catch (error) {
      Object.assign(s,previous,{beforeFirst,pendingChoice})
      throw error
    }
  }

  rollbackChoice(s) {
    const previous = s.accepted ?? s.beforeFirst?.listed
    // Even a rejected submitted turn binds its assistant. A different one
    // must go through the same confirmed fork as any other history.
    if (previous && (!s.turns.length || previous.assistant === s.assistant)) Object.assign(s,choice(previous))
    delete s.pendingChoice
    // The previous listed choice can still be the host preference even when
    // this session is now bound to a different assistant.
    if (s.beforeFirst?.order) {
      if (!same(s,previous)) return
      s.pendingChoice = s.beforeFirst
    }
    delete s.beforeFirst
  }

  async start(s,work,inspect) {
    if (inspect && !inspect.nativeTurnId) fail('unknown',unknown)
    const {host,project} = await this.registry.verify(s.projectId)
    const executable = host.paths[s.assistant] ?? s.assistant
    if (host.id !== s.hostId || project.path !== s.path || (s.executable && s.executable !== executable)) {
      fail('identity','主机、目录或助手已变更，请新建会话。')
    }
    if (s.nativeId && this.data.sessions.some(other=>other !== s && key(other) === key(s))) fail('busy','原生会话已被占用')
    const signal = work.controller.signal
    signal.throwIfAborted()
    const driver = work.driver = await this.drivers[s.assistant]({
      open:args=>{ signal.throwIfAborted(); return this.ssh.open(host,s.path,s.assistant,args) },
      cwd:s.path,signal,emit:event=>this.record(s,work,event),
    })
    // dispose() may already have released the work during the handshake.
    if (signal.aborted) {
      driver.close()
      signal.throwIfAborted()
    }
    if (inspect) {
      if (!driver.inspect) fail('unknown',unknown)
      const status = await driver.inspect(s.nativeId,inspect.nativeTurnId)
      signal.throwIfAborted()
      if (!['completed','stopped','failed'].includes(status)) fail('unknown',unknown)
      return {status}
    }
    // Applying a choice can mutate the remote session. Only send may do that.
    const {model,effort} = work.selection ?? {}
    const actual = await driver.start({nativeId:s.nativeId,...work.selection})
    signal.throwIfAborted()
    if (!actual.nativeId || typeof actual.nativeId !== 'string' || (s.nativeId && actual.nativeId !== s.nativeId)) fail('history','无法核对原生会话')
    if (this.data.sessions.some(other=>other !== s && key(other) === key({...s,nativeId:actual.nativeId}))) fail('busy','原生会话已被占用')
    if ((model && actual.model && actual.model !== model) || (effort && actual.effort && actual.effort !== effort)) {
      fail('rejected','远端拒绝所选模型或档位')
    }
    return {...actual,executable}
  }

  async send(s,input,work) {
    const {text,nonce} = input
    if (!same(s,input) || !s.assistant) fail('stale','目标已改变，请刷新后重选。')
    if (typeof text !== 'string' || !text.trim() || text.length > 100000 || typeof nonce !== 'string' || !/^[a-f0-9-]{36}$/i.test(nonce)) fail('invalid','消息或请求标识无效')
    if (s.turns.some(t=>t.nonce === nonce)) fail('duplicate','此请求已提交')
    const selected = choice(s)
    let actual, restoring = false
    try {
      const resetEffort = s.assistant === 'agy' && s.nativeId && !s.effort && s.accepted?.effort && s.accepted.model === s.model
      const {defaultEffort} = await this.validate(s.projectId,selected,resetEffort)
      work.selection = {model:selected.model,effort:selected.effort ?? defaultEffort}
      restoring = !!s.nativeId
      actual = await this.start(s,work)
    } catch (e) {
      work.controller.signal.throwIfAborted()
      this.rollbackChoice(s)
      if (['history','identity','path'].includes(e.code) || (restoring && !['new-session','rejected'].includes(e.code))) unverified(s)
      this.save()
      throw e
    }
    const t = {id:randomUUID(),nonce,text,...selected,model:actual.model ?? s.model,effort:actual.effort ?? s.effort,
      status:'running',events:[]}
    const previous = {title:s.title,nativeId:s.nativeId,executable:s.executable,pendingChoice:s.pendingChoice}
    if (!s.pendingChoice && !s.acceptedOrder) s.pendingChoice = {order:++this.#choiceOrder}
    s.nativeId = actual.nativeId
    s.executable = actual.executable
    if (!s.turns.length) s.title = text.trim().slice(0,48)
    s.turns.push(t)
    work.turn = t
    // Persist intent and the native binding before creating the presentation row.
    // No remote prompt is sent until both writes have succeeded.
    try {
      this.save()
      await this.anchor(s.id,t.id)
      work.controller.signal.throwIfAborted()
    } catch (error) {
      if (!this.closed) {
        s.turns.pop()
        Object.assign(s,previous)
        this.save()
      }
      throw error
    }
    work.running = true
    void this.execute(s,t,work,selected)
    return {turnId:t.id}
  }

  async execute(s,t,work,selected) {
    try {
      const result = await work.driver.turn({text:t.text,model:selected.model,effort:selected.effort,
        onId: id=>{ if (work.running) { t.nativeTurnId = id; this.save() } },
      })
      if (!work.running) return
      if (!['completed','stopped','failed'].includes(result.status)) throw Error('unknown')
      if (result.model) t.model = result.model
      if (result.effort) t.effort = result.effort
      this.finish(s,t,result.status)
    } catch (error) {
      if (!work.running) return
      if (error.code === 'rejected') {
        this.finish(s,t,'failed')
        t.events.push({type:'error',code:'rejected',text:'远端拒绝请求，请检查模型、档位与登录状态。'})
      } else this.uncertain(s,t)
    } finally {
      this.release(s,work)
    }
  }

  finish(s,t,status) {
    t.status = status
    // Running and uncertain sessions both lock the requested choice. The turn
    // itself may contain a resolved remote default that wasn't requested.
    if (status === 'failed') this.rollbackChoice(s)
    else {
      s.accepted = choice(s)
      if (s.pendingChoice) s.acceptedOrder = s.pendingChoice.order
      delete s.pendingChoice
      delete s.beforeFirst
    }
  }

  uncertain(s,t) {
    t.status = 'unknown'
    s.readOnly = unknown
    t.events.push({type:'error',code:'unknown',text:unknown})
  }

  record(s,work,event) {
    if (!work.running || this.active.get(s.id) !== work) return
    const {type,text} = event
    if (type === 'revoked') {
      for (const [id,pending] of work.approvals) {
        if (pending.answer === event.answer) work.approvals.delete(id)
      }
      return
    }
    if (type === 'approval') {
      if (!text || work.stopping) return event.answer(false)
      work.approvals.set(randomUUID(),event)
      return
    }
    if (!['text','tool','usage','error'].includes(type) || typeof text !== 'string') return
    const events = work.turn.events
    if (type === 'text' && events.at(-1)?.type === 'text') events.at(-1).text += text
    else events.push({type,text})
    work.flush ??= setTimeout(()=>{
      work.flush = undefined
      try { this.save() } catch { work.controller.abort() }
    },250)
  }

  async control(work,{op,turnId,approvalId,allow}) {
    if (!work?.running || work.turn.id !== turnId || work.stopping) fail('stale','本轮已失效')
    if (op === 'answer') {
      const pending = work.approvals.get(approvalId)
      if (!pending || typeof allow !== 'boolean') fail('stale','审批已过期')
      work.approvals.delete(approvalId)
      await pending.answer(allow)
    } else {
      work.stopping = true
      work.approvals.clear()
      work.timeout = setTimeout(()=>work.controller.abort(),10000)
      try { await work.driver.interrupt() } catch { work.controller.abort() }
    }
    return {}
  }

  async resume(s,work) {
    const last = s.turns.at(-1)
    const inspect = last?.status === 'unknown' ? last : undefined
    let result
    try {
      if (!s.nativeId) fail('history','没有原生会话 ID')
      result = await this.start(s,work,inspect)
    } catch (error) {
      work.controller.signal.throwIfAborted()
      if (!s.readOnly && s.turns.length) {
        unverified(s)
        this.save()
      }
      throw error
    }
    const previous = {...s}
    if (inspect) {
      // Keep the old turn and its events intact until the snapshot commits.
      const terminal = {...last,events:last.events.filter(event=>event.code !== 'unknown')}
      s.turns = s.turns.with(-1,terminal)
      this.finish(s,terminal,result.status)
    }
    delete s.readOnly
    delete s.readOnlyCode
    try { this.save() } catch (error) {
      for (const field of Object.keys(s)) if (!Object.hasOwn(previous,field)) delete s[field]
      Object.assign(s,previous)
      throw error
    }
    return {}
  }

  release(s,work) {
    if (this.active.get(s.id) !== work) return
    work.running = false
    clearTimeout(work.flush)
    clearTimeout(work.timeout)
    work.approvals.clear()
    this.active.delete(s.id)
    work.controller.abort()
    work.driver?.close()
    // A full disk must not crash the host in a detached stream callback. The
    // previous durable intent stays 'running', hence read-only on cold restore.
    if (work.turn) {
      try { this.save() } catch {
        s.readOnlyCode = 'storage'
        s.readOnly = '无法保存最新进度。请检查磁盘空间。'
      }
    }
  }

  dispose() {
    this.closed = true
    for (const s of this.data.sessions) {
      const work = this.active.get(s.id)
      if (!work) continue
      if (work.turn) this.uncertain(s,work.turn)
      this.release(s,work)
    }
    this.registry.dispose()
    this.ssh.dispose()
  }
}
