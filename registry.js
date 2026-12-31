import { randomUUID } from 'node:crypto'
import { basename } from 'node:path/posix'

function fail(code, message) {
  throw Object.assign(new Error(message), { code })
}

const assistants = ['codex', 'claude', 'agy']
const connectionErrors = ['host-key', 'auth', 'identity', 'timeout', 'unreachable']

function text(value) {
  return typeof value === 'string' && value.trim() && !/[\x00-\x1f\x7f]/.test(value)
}

function executablePaths(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('invalid', 'Invalid paths')
  const paths = {}
  for (const [key, path] of Object.entries(input)) {
    if (!assistants.includes(key)) fail('invalid', 'Invalid assistant')
    if (path === '') continue
    if (!text(path) || !path.startsWith('/')) fail('invalid', 'Expected an absolute executable path')
    paths[key] = path
  }
  return paths
}

export class Registry {
  #probes = new WeakMap()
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
    this.#shutdown.abort()
  }

  #current(host, project) {
    if (this.#shutdown.signal.aborted) fail('closed', 'Registry closed')
    if ((host && !this.data.hosts.includes(host)) || (project && !this.data.projects.includes(project))) {
      fail('identity', 'Remote binding changed; refresh and try again')
    }
  }

  async verify(projectId) {
    this.#current()
    const project = this.project(projectId)
    const host = this.host(project.hostId)
    // canonical also checks the SSH configuration against the stored identity.
    const path = await this.ssh.canonical(host, project.path)
    this.#current(host, project)
    if (path !== project.path) fail('path', 'Remote project path changed')
    return { host, project }
  }

  async dispatch(input) {
    this.#current()
    switch (input.op) {
      case 'saveHost': return this.#saveHost(input)
      case 'testHost': return this.#testHost(input)
      case 'resolve': {
        const host = this.host(input.hostId)
        const path = await this.ssh.canonical(host,input.path)
        this.#current(host)
        return {path}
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
        const paths = await this.ssh.list(host, input.path)
        this.#current(host)
        return { paths }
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
      throw error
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
      if (ids.includes(session.projectId) && !session.readOnly) changes.push([session, 'readOnly', '已移除远端项目，仅保留历史。'])
    }
    return this.#commit(changes)
  }

  async #addProject({ hostId, path: input, confirmed }) {
    const host = this.host(hostId)
    const path = await this.ssh.canonical(host, input)
    this.#current(host)
    if (confirmed && input !== path) fail('path','Directory changed during confirmation')
    const { projects } = this.data
    const existing = projects.find(item => item.hostId === hostId && item.path === path)
    const lastUsedAt = Date.now()
    if (existing) {
      this.#commit([[existing, 'lastUsedAt', lastUsedAt]])
      return { projectId: existing.id }
    }
    const project = { id: randomUUID(), hostId, path, name: basename(path) || '/', lastUsedAt }
    this.#commit([[this.data, 'projects', [...projects, project]]])
    return { projectId: project.id }
  }

  async #saveHost({ id, name, target, paths: input = {} }) {
    if (!text(name) || !text(target)) fail('invalid', 'Host name and SSH target required')
    const paths = executablePaths(input)
    const previous = id === undefined ? undefined : this.host(id)
    const originalName = previous?.name
    if (previous && previous.target !== target) fail('identity', 'Save a new host for a different target')
    const changed = previous ? assistants.filter(key => paths[key] !== previous.paths[key]) : []
    if (changed.length) this.canRemove(this.#projectsOf(previous))
    // identify connects. For edits, let canonical check the existing pin
    // before dialing rather than connecting to a potentially changed alias.
    const identity = previous ? previous.identity : await this.ssh.identify(target)
    this.#current(previous)
    const host = { id: id ?? randomUUID(), name: name.trim(), target, identity, paths, assistants: {} }
    const keys = changed.length ? this.enabled.filter(key => changed.includes(key)) : this.enabled
    // A display-name edit shares the existing binding's probe order. It must
    // not invalidate an in-flight session verification or a later retest.
    const rename = previous && !changed.length
    const { results, request } = await this.#inspect(rename ? previous : host, previous, keys)
    this.#current(previous)
    if (previous?.name !== originalName) fail('stale', 'Host changed; refresh and try again')
    if (!previous && this.data.hosts.some(item => item.target === target)) fail('invalid', 'Host already registered')
    if (this.data.hosts.some(item => item !== previous && item.name.normalize() === host.name.normalize())) {
      fail('duplicate','Host name already registered')
    }
    host.assistants = { ...previous?.assistants, ...results }
    const current = this.#probes.get(previous ?? host).connection === request
    if (rename) {
      const changes = [[previous, 'name', host.name], [previous, 'assistants', host.assistants]]
      if (current) changes.push([previous, 'connection', 'ready'])
      return this.#commit(changes)
    }
    if (!current) fail('stale', 'Host changed; refresh and try again')
    host.connection = 'ready'
    const { hosts } = this.data
    const updated = previous ? hosts.map(item => item === previous ? host : item) : [...hosts, host]
    const changes = [[this.data, 'hosts', updated]]
    if (changed.length) {
      // A preference survives a command edit, not its validity in a particular project.
      host.lastChoice = previous.lastChoice
      const ids = this.#projectsOf(previous)
      this.canRemove(ids)
      for (const session of this.data.sessions) {
        if (!session.readOnly && ids.includes(session.projectId) && changed.includes(session.assistant) && session.turns?.length) {
          changes.push([session, 'readOnly', '助手可执行路径已变更，请新建会话。'])
        }
      }
    }
    return this.#commit(changes)
  }

  async #testHost({ id, assistant }) {
    const host = this.host(id)
    if (assistant !== undefined && !this.enabled.includes(assistant)) fail('invalid', 'Invalid assistant')
    const { results, request } = await this.#inspect(host, host, assistant ? [assistant] : this.enabled)
    this.#current(host)
    const changes = []
    if (Object.keys(results).length) changes.push([host, 'assistants', { ...host.assistants, ...results }])
    if (this.#probes.get(host).connection === request) changes.push([host, 'connection', 'ready'])
    return changes.length ? this.#commit(changes) : {}
  }

  async #inspect(host, binding, keys) {
    // All diagnostics check the same SSH binding, but a single-command retest
    // only supersedes its own assistant in a concurrent full refresh.
    const latest = this.#probes.get(binding ?? host) ?? {}
    this.#probes.set(binding ?? host, latest)
    const request = latest.connection = Symbol()
    for (const key of keys) latest[key] = request
    try {
      const cwd = await this.ssh.canonical(host, '.')
      this.#current(binding)
      const results = await Promise.all(keys.map(key => this.#assistant(host, binding, cwd, key)))
      return { request, results: Object.fromEntries(results.filter(([key]) => latest[key] === request)) }
    } catch (error) {
      this.#current(binding)
      if (binding && latest.connection === request) {
        const connection = connectionErrors.includes(error.code) ? error.code : 'unknown'
        this.#commit([[binding, 'connection', connection]])
      }
      throw error
    }
  }

  async #assistant(host, binding, cwd, key) {
    const result = {}
    try {
      result.version = await this.ssh.version(host, key)
      this.#current(binding)
      await this.#catalog(host, cwd, key)
      result.status = 'ready'
    } catch (error) {
      if (['host-key', 'auth', 'identity', 'closed', 'unreachable'].includes(error.code)) throw error
      // The directory check already connected. A slow CLI is not an SSH timeout.
      result.status = ['login', 'missing', 'unsupported', 'timeout'].includes(error.code) ? error.code : 'unknown'
    }
    return [key, result]
  }

  async #catalog(host, cwd, assistant, forModel) {
    const driver = await this.drivers[assistant]({
      cwd,
      open: args => this.ssh.open(host, cwd, assistant, args),
      emit: event => { if (event.type === 'approval') event.answer(false) },
      signal: this.#shutdown.signal,
    })
    try {
      return await driver.catalog({ forModel })
    } finally {
      driver.close()
    }
  }
}
