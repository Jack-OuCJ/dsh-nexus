import { randomUUID } from 'node:crypto'
import { posix, win32 } from 'node:path'

function fail(code, message) {
  throw Object.assign(new Error(message), { code })
}

function requestKey(id) {
  if (typeof id !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) fail('invalid', 'Invalid probe ID')
  return id.toLowerCase()
}

const assistants = ['codex', 'claude', 'agy']
const connectionErrors = ['host-key', 'auth', 'identity', 'timeout', 'unreachable']
const maxProbes = 128
const reservationMs = 30000
const drivePath = /^[a-z]:[\\/]/i

function probeCode(code, stage) {
  if (connectionErrors.includes(code) || ['environment', 'powershell', 'path', 'closed', 'invalid', 'duplicate', 'busy', 'stale', 'storage'].includes(code)) return code
  // Unparseable SSH command output isn't evidence of a broken assistant protocol.
  return stage === 'path' ? 'path' : stage === 'environment' || stage === 'ssh' ? 'environment' : 'unknown'
}

function text(value) {
  return typeof value === 'string' && value.isWellFormed() && value.trim() && !/[\x00-\x1f\x7f]/.test(value)
}

function absolute(path, environment) {
  return text(path) && (environment?.platform === 'windows' ? drivePath.test(path) : path.startsWith('/'))
}

function environment(value) {
  if (value?.platform === 'windows' ? value.shell !== 'PowerShell'
    : !['linux', 'darwin', 'posix'].includes(value?.platform) || value.shell !== '/bin/sh') {
    fail('environment', 'Invalid remote environment')
  }
  return value
}

function executablePaths(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('invalid', 'Invalid paths')
  const paths = {}
  for (const [key, path] of Object.entries(input)) {
    if (!assistants.includes(key)) fail('invalid', 'Invalid assistant')
    if (path === '') continue
    if (!text(path) || (!path.startsWith('/') && !drivePath.test(path))) fail('invalid', 'Expected an absolute executable path')
    paths[key] = path
  }
  return paths
}

export class Registry {
  #probes = new WeakMap()
  #reservations = new Map()
  #recent = new Set()
  #requests = new Map()
  #saves = new Map()
  #shutdown = new AbortController()

  constructor({ ssh, data, save, drivers, canRemove }) {
    Object.assign(this, { ssh, data, save, drivers, canRemove })
    this.enabled = assistants.filter(key => typeof drivers[key] === 'function')
  }

  host(id) {
    return this.data.hosts.find(host => host.id === id) ?? fail('invalid', 'Host not found')
  }

  project(id) {
    return this.data.projects.find(project => project.id === id) ?? fail('invalid', 'Project not found')
  }

  dispose() {
    this.#shutdown.abort(Object.assign(Error('Registry closed'), { code: 'closed' }))
    this.#reservations.clear()
    this.#recent.clear()
    this.#requests.clear()
  }

  #current(host, project) {
    if (this.#shutdown.signal.aborted) fail('closed', 'Registry closed')
    if ((host && !this.data.hosts.includes(host)) || (project && !this.data.projects.includes(project))) {
      fail('identity', 'Remote binding changed; refresh and try again')
    }
  }

  // Old snapshots have only an identity pin. Upgrade on remote access, never
  // on local reads, and never replace a newer diagnostic or the live binding.
  async #directory(host, path, operation, project) {
    const { signal } = this.#shutdown
    if (!host.environment && this.ssh.environment) {
      const detected = environment(await this.ssh.environment(host, signal))
      this.#current(host, project)
      if (!host.environment) this.#commit([[host, 'environment', detected]])
    }
    const result = await this.ssh[operation](host, path, signal)
    this.#current(host, project)
    return result
  }

  async verify(projectId) {
    this.#current()
    const project = this.project(projectId)
    const host = this.host(project.hostId)
    // canonical also checks the SSH configuration against the stored identity.
    const path = await this.#directory(host, project.path, 'canonical', project)
    this.#current(host, project)
    if (path !== project.path) fail('path', 'Remote project path changed')
    return { host, project }
  }

  async dispatch(input) {
    this.#current()
    switch (input.op) {
      case 'prepareProbe': {
        const id = requestKey(input.requestId)
        const now = Date.now()
        for (const [key, expires] of this.#reservations) {
          if (expires <= now) this.#consumeReservation(key)
        }
        if (this.#reservations.has(id) || this.#requests.has(id) || this.#recent.has(id)) fail('duplicate', 'Probe already reserved')
        if (this.#reservations.size + this.#requests.size >= maxProbes) fail('busy', 'Too many probes')
        this.#reservations.set(id, now + reservationMs)
        return {}
      }
      case 'saveHost':
      case 'testHost': return this.#probe(input)
      case 'probeStatus': {
        const probe = this.#requests.get(requestKey(input.requestId))
        return probe && !probe.signal.aborted ? { stage: probe.stage } : {}
      }
      case 'cancelProbe': {
        const id = requestKey(input.requestId)
        if (this.#consumeReservation(id)) return { cancelled: true }
        const probe = this.#requests.get(id)
        if (!probe || probe.signal.aborted || probe.stage === 'storage') return { cancelled: false }
        probe.controller.abort(Object.assign(Error('Probe cancelled'), { code: 'closed' }))
        return { cancelled: true }
      }
      case 'resolve': {
        const host = this.host(input.hostId)
        return { path: await this.#directory(host, input.path, 'canonical') }
      }
      case 'catalog': {
        const { assistant, projectId } = input
        if (!this.enabled.includes(assistant)) fail('invalid', 'Invalid assistant')
        const { host, project } = await this.verify(projectId)
        this.#current(host, project)
        const catalog = await this.#catalog(host, project.path, assistant, input.forModel)
        this.#current(host, project)
        return catalog
      }
      case 'list': {
        const host = this.host(input.hostId)
        return { paths: await this.#directory(host, input.path, 'list') }
      }
      case 'addProject': return this.#addProject(input)
      case 'removeHost': return this.#remove(input,this.#projectsOf(this.host(input.id)), input.id)
      case 'removeProject': return this.#remove(input,[this.project(input.id).id])
      default: fail('invalid', 'Unknown registry operation')
    }
  }

  #projectsOf(host) {
    return this.data.projects.filter(project => project.hostId === host.id).map(project => project.id)
  }

  // The synchronous store and session manager share these objects. Undo just
  // the changed fields if persistence fails, without replacing live sessions.
  #commit(changes) {
    const previous = changes.map(([object, key]) => Object.getOwnPropertyDescriptor(object, key))
    for (const [object, key, value] of changes) object[key] = value
    try {
      this.save()
      return {}
    } catch (error) {
      changes.forEach(([object, key], i) => {
        if (previous[i]) Object.defineProperty(object, key, previous[i])
        else delete object[key]
      })
      throw Object.assign(new Error('Cannot save registry', { cause: error }), { code: 'storage', stage: 'storage' })
    }
  }

  #remove(confirmed, ids, hostId) {
    this.canRemove(ids)
    const { hosts, projects, sessions } = this.data
    const affected = sessions.filter(s => ids.includes(s.projectId)).map(s => s.id)
    const matches = (a,b) => Array.isArray(a) && a.length === b.length && b.every((id,i)=>a[i] === id)
    if (!matches(confirmed.projects,ids) || !matches(confirmed.sessions,affected)) {
      fail('stale', 'Removal scope changed; refresh before confirming')
    }
    const changes = [[this.data, 'projects', projects.filter(project => !ids.includes(project.id))]]
    if (hostId) changes.push([this.data, 'hosts', hosts.filter(host => host.id !== hostId)])
    for (const session of sessions) {
      if (ids.includes(session.projectId)) {
        changes.push([session, 'readOnly', '已移除远端项目，仅保留历史。'], [session, 'readOnlyCode', 'history'])
      }
    }
    return this.#commit(changes)
  }

  async #addProject({ hostId, path: input, confirmed }) {
    const host = this.host(hostId)
    const path = await this.#directory(host, input, 'canonical')
    this.#current(host)
    if (confirmed && input !== path) fail('path','Directory changed during confirmation')
    const { projects } = this.data
    const existing = projects.find(item => item.hostId === hostId && item.path === path)
    const lastUsedAt = Date.now()
    if (existing) {
      this.#commit([[existing, 'lastUsedAt', lastUsedAt]])
      return { projectId: existing.id }
    }
    const paths = host.environment?.platform === 'windows' ? win32 : posix
    const project = { id: randomUUID(), hostId, path, name: paths.basename(path) || paths.parse(path).root, lastUsedAt }
    this.#commit([[this.data, 'projects', [...projects, project]]])
    return { projectId: project.id }
  }

  // Starting and cancelling compete for the same one-shot reservation. No
  // await between consuming it and registering the active operation.
  #consumeReservation(id) {
    const expires = this.#reservations.get(id)
    if (!this.#reservations.delete(id)) return false
    // Also fence duplicate prepare deliveries, without retaining UUIDs forever.
    this.#recent.add(id)
    if (this.#recent.size > maxProbes) this.#recent.delete(this.#recent.values().next().value)
    return expires > Date.now()
  }

  async #probe(input) {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, this.#shutdown.signal])
    const probe = { controller, signal, stage: 'ssh', retest: input.op === 'testHost' }
    let key
    try {
      if (input.requestId !== undefined) {
        const id = requestKey(input.requestId)
        if (this.#requests.has(id)) fail('duplicate', 'Probe already running')
        if (!this.#consumeReservation(id)) fail('stale', 'Probe has no active reservation')
        this.#requests.set(id, probe)
        key = id
      }
      // Release the caller even if an adapter ignores abort. The stage checks
      // below still fence off every later command and write by that adapter.
      const cancelled = new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      const work = probe.retest ? this.#testHost(input, probe) : this.#saveHost(input, probe)
      return await Promise.race([work, cancelled])
    } catch (error) {
      if (signal.aborted) throw Object.assign(Error('Probe cancelled'), { code: 'closed', stage: probe.stage })
      const failedAt = probe.failedAt ?? probe.stage
      const code = probeCode(error?.code, failedAt)
      const stage = connectionErrors.includes(code) ? 'ssh' : ['environment', 'powershell'].includes(code) ? 'environment'
        : ['path', 'storage'].includes(code) ? code : failedAt
      throw Object.assign(Error('Host probe failed', { cause: error }), { code, stage })
    } finally {
      if (key) this.#requests.delete(key)
      if (this.#saves.get(input.target) === probe) this.#saves.delete(input.target)
      controller.abort()
    }
  }

  async #saveHost({ id, name, target, paths: input = {} }, probe) {
    if (id === undefined && (name === undefined || (typeof name === 'string' && !name.trim()))) name = target
    if (!text(name) || !text(target)) fail('invalid', 'Host name and SSH target required')
    const paths = executablePaths(input)
    const previous = id === undefined ? undefined : this.host(id)
    const originalName = previous?.name
    if (!previous && this.data.hosts.some(item => item.target === target)) fail('invalid', 'Host already registered')
    if (previous && previous.target !== target) fail('identity', 'Save a new host for a different target')
    const pending = this.#saves.get(target)
    if (pending && !pending.signal.aborted) fail('duplicate', 'Host save already running')
    this.#saves.set(target, probe)
    const changed = previous ? assistants.filter(key => paths[key] !== previous.paths[key]) : []
    if (changed.length) this.canRemove(this.#projectsOf(previous))
    // identify connects. For edits, let environment check the existing pin
    // before dialing rather than connecting to a potentially changed alias.
    const identity = previous ? previous.identity : await this.ssh.identify(target, probe.signal)
    probe.signal.throwIfAborted()
    this.#current(previous)
    const host = { id: id ?? randomUUID(), name: name.trim(), target, identity, paths, assistants: {} }
    const keys = changed.length ? this.enabled.filter(key => changed.includes(key)) : this.enabled
    // A display-name edit shares the existing binding's probe order. It must
    // not invalidate an in-flight session verification or a later retest.
    const rename = previous && !changed.length
    const { results, request } = await this.#inspect(host, previous, keys, probe)
    probe.signal.throwIfAborted()
    this.#current(previous)
    probe.stage = 'storage'
    if (previous?.name !== originalName) fail('stale', 'Host changed; refresh and try again')
    if (this.data.hosts.some(item => item !== previous && item.name.normalize() === host.name.normalize())) {
      fail('duplicate','Host name already registered')
    }
    host.assistants = { ...previous?.assistants, ...results }
    const current = this.#probes.get(previous ?? host).connection === request
    if (rename) {
      const changes = [[previous, 'name', host.name], [previous, 'assistants', host.assistants]]
      if (current) changes.push(...this.#checked(previous, host))
      return this.#commit(changes)
    }
    if (!current) fail('stale', 'Host changed; refresh and try again')
    host.connection = 'ready'
    host.checkedAt = Date.now()
    const { hosts } = this.data
    const updated = previous ? hosts.map(item => item === previous ? host : item) : [...hosts, host]
    const changes = [[this.data, 'hosts', updated]]
    if (changed.length) {
      // A preference survives a command edit, not its validity in a particular project.
      host.lastChoice = previous.lastChoice
      const ids = this.#projectsOf(previous)
      this.canRemove(ids)
      for (const session of this.data.sessions) {
        if (ids.includes(session.projectId) && changed.includes(session.assistant) && session.turns?.length) {
          changes.push([session, 'readOnly', '助手可执行路径已变更，请新建会话。'], [session, 'readOnlyCode', 'history'])
        }
      }
    }
    return this.#commit(changes)
  }

  #checked(host, candidate) {
    const changes = [[host, 'connection', 'ready'], [host, 'checkedAt', Date.now()]]
    if (candidate.environment) changes.push([host, 'environment', candidate.environment])
    return changes
  }

  async #testHost({ id, assistant, connectionOnly = false }, probe) {
    const host = this.host(id)
    if (typeof connectionOnly !== 'boolean' || (connectionOnly && assistant !== undefined)) fail('invalid', 'Invalid probe')
    if (assistant !== undefined && !this.enabled.includes(assistant)) fail('invalid', 'Invalid assistant')
    const candidate = { ...host }
    const keys = connectionOnly ? [] : assistant ? [assistant] : this.enabled
    const { results, request } = await this.#inspect(candidate, host, keys, probe)
    probe.signal.throwIfAborted()
    this.#current(host)
    probe.stage = 'storage'
    const changes = []
    if (Object.keys(results).length) changes.push([host, 'assistants', { ...host.assistants, ...results }])
    if (this.#probes.get(host).connection === request) changes.push(...this.#checked(host, candidate))
    return changes.length ? this.#commit(changes) : {}
  }

  async #inspect(host, binding, keys, probe) {
    const { signal } = probe
    // All diagnostics check the same SSH binding, but a single-command retest
    // only supersedes its own assistant in a concurrent full refresh.
    const latest = this.#probes.get(binding ?? host) ?? {}
    this.#probes.set(binding ?? host, latest)
    const request = latest.connection = Symbol()
    for (const key of keys) latest[key] = request
    try {
      if (this.ssh.environment) {
        probe.stage = 'environment'
        host.environment = environment(await this.ssh.environment(host, signal))
        signal.throwIfAborted()
        this.#current(binding)
      }
      probe.stage = 'path'
      if (!probe.retest && Object.values(host.paths).some(path => !absolute(path, host.environment))) {
        fail('invalid', 'Executable path does not match remote platform')
      }
      const cwd = await this.ssh.canonical(host, '.', signal)
      signal.throwIfAborted()
      this.#current(binding)
      if (!absolute(cwd, host.environment)) fail('path', 'Invalid remote home')
      if (keys.length) probe.stage = 'assistants'
      const results = await Promise.all(keys.map(key => this.#assistant(host, binding, cwd, key, signal)))
      return { request, results: Object.fromEntries(results.filter(([key]) => latest[key] === request)) }
    } catch (error) {
      signal.throwIfAborted()
      this.#current(binding)
      if (binding && latest.connection === request && (!this.ssh.environment || probe.retest)) {
        const connection = probeCode(error?.code, probe.stage)
        const changes = [[binding, 'connection', connection]]
        if (this.ssh.environment) changes.push([binding, 'checkedAt', Date.now()])
        probe.failedAt = probe.stage
        probe.stage = 'storage'
        this.#commit(changes)
      }
      throw error
    }
  }

  async #assistant(host, binding, cwd, key, signal) {
    const result = {}
    try {
      result.version = await this.ssh.version(host, key, signal)
      signal.throwIfAborted()
      this.#current(binding)
      await this.#catalog(host, cwd, key, undefined, signal)
      result.status = 'ready'
    } catch (error) {
      signal.throwIfAborted()
      if (['host-key', 'auth', 'identity', 'closed', 'unreachable', 'environment', 'powershell', 'path'].includes(error.code)) throw error
      // Each CLI invocation opens its own SSH connection, even after a successful directory check.
      if (error.code === 'timeout' && error.stage === 'ssh') throw error
      result.status = ['login', 'missing', 'unsupported', 'timeout', 'launch'].includes(error.code) ? error.code : 'unknown'
      if (result.version && error.code === 'protocol') result.status = 'protocol'
    }
    return [key, result]
  }

  async #catalog(host, cwd, assistant, forModel, signal = this.#shutdown.signal) {
    const driver = await this.drivers[assistant]({
      cwd,
      open: args => { signal.throwIfAborted(); return this.ssh.open(host, cwd, assistant, args) },
      emit: event => { if (event.type === 'approval') event.answer(false) },
      signal,
    })
    try {
      signal.throwIfAborted()
      return await driver.catalog({ forModel })
    } finally {
      driver.close()
    }
  }
}
