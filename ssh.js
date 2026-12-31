import { execFile, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isIPv6 } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'

const binary = '/usr/bin/ssh'
const options = [
  '-T', '-a', '-x', '-S', 'none', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes',
  '-oClearAllForwardings=yes', '-oPermitLocalCommand=no', '-oUpdateHostKeys=no',
  '-oConnectTimeout=10', '-oServerAliveInterval=15', '-oServerAliveCountMax=2',
]

function failure(code) {
  return Object.assign(new Error(`SSH: ${code}`), { code })
}

function diagnostic(error, stderr) {
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return failure('protocol')
  if (error.code === 126 || error.code === 127) return failure('missing')
  if (error.code === 72) return failure('path')
  if (typeof error.code === 'number' && error.code !== 255) return failure('protocol')
  if (error.killed || /timed out|timeout/i.test(stderr)) return failure('timeout')
  if (/host key verification failed|host identification has changed/i.test(stderr)) return failure('host-key')
  if (/permission denied|authentication failed|too many authentication failures/i.test(stderr)) return failure('auth')
  return failure('unreachable')
}

function validText(value) {
  return typeof value === 'string' && value.length > 0 && value.isWellFormed() && !/[\x00-\x1f\x7f]/.test(value)
}

// OpenSSH sends a single command string to the remote login shell. Only fixed
// scripts run via sh; variable data always travels as quoted positional args.
function command(script, ...args) {
  const quote = value => `'${value.replaceAll("'", "'\\''")}'`
  return ['/bin/sh', '-c', script, 'nexus', ...args].map(quote).join(' ')
}

const enter = 'unset CDPATH; cd -P "$1" >/dev/null || exit 72; '
// The login shell may have changed directory. Anchor relative browsing in the
// remote account's home; never fall back to the shell cwd if HOME is absent.
const browse = 'case "$1" in /*) ;; *) ' +
  'case "$HOME" in /*) cd -P "$HOME" >/dev/null || exit 72 ;; *) exit 72 ;; esac ;; esac; ' + enter

function directory(path) {
  if (!validText(path)) throw failure('invalid')
  if (path === '~') return '.'
  if (path.startsWith('~/')) return `.${path.slice(1)}`
  return path.startsWith('/') ? path : `./${path}`
}

function executable(host, assistant) {
  if (!['codex', 'claude', 'agy'].includes(assistant)) throw failure('invalid')
  const override = host.paths?.[assistant]
  if (override === undefined) return assistant
  if (!validText(override) || !override.startsWith('/')) throw failure('invalid')
  return override
}

function validTarget(value) {
  if (typeof value !== 'string' || value.length > 512) return false
  const parts = value.split('@')
  const host = parts.pop()
  const name = /^[\w][\w.-]*$/
  return (parts.length === 0 || (parts.length === 1 && name.test(parts[0]))) &&
    (name.test(host) || isIPv6(host))
}

export class SSH {
  #children = new Set()
  #disposed = false

  constructor({ configFile } = {}) {
    this.configFile = configFile
  }

  async aliases() {
    const source = await readFile(this.configFile ?? join(homedir(), '.ssh', 'config'), 'utf8')
      .catch(() => '')
    const names = new Map()
    for (const line of source.split(/\r?\n/)) {
      const host = /^\s*host(?:\s*=\s*|\s+)([^#]*)/i.exec(line)
      if (!host) continue
      for (const token of host[1].match(/"[^"]*"|[^\s]+/g) ?? []) {
        const name = token.replace(/^"(.*)"$/, '$1')
        const key = name.toLowerCase()
        if (validTarget(name) && !name.includes('@') && !names.has(key)) names.set(key, name)
      }
    }
    return [...names.values()]
  }

  #resolve(target) {
    if (this.#disposed) throw failure('unreachable')
    if (!validTarget(target)) throw failure('invalid')
    const args = this.configFile ? ['-F', this.configFile, ...options] : [...options]
    // open() must return a ChildProcess synchronously. Resolve local config only;
    // the actual connection and remote execution always run asynchronously.
    const result = spawnSync(binary, [...args, '-G', '--', target], { encoding: 'utf8', timeout: 3000 })
    if (result.status !== 0) throw failure(result.error?.code === 'ETIMEDOUT' ? 'timeout' : 'invalid')
    const fields = result.stdout.split('\n').filter(line =>
      /^(user|hostname|port|hostkeyalias|proxyjump|proxycommand) /.test(line))
    const { hostname, user, port } = Object.fromEntries(fields.map(line => {
      const split = line.indexOf(' ')
      return [line.slice(0, split), line.slice(split + 1)]
    }))
    if (!hostname || !user || !port) throw failure('invalid')
    const identity = createHash('sha256').update([target, ...fields].join('\n')).digest('hex')
    // Pin the resolved destination against config changes between -G and exec.
    args.push(`-oHostName=${hostname}`, '-p', port, '-l', user, '--', target)
    return { args, identity }
  }

  #track(child) {
    this.#children.add(child)
    child.once('close', () => this.#children.delete(child))
    return child
  }

  #run(args, command) {
    return new Promise((resolve, reject) => {
      const child = execFile(binary, [...args, command], { timeout: 15000 }, (error, stdout, stderr) => {
        if (this.#disposed) reject(failure('unreachable'))
        else if (error) reject(diagnostic(error, stderr))
        else resolve(stdout)
      })
      this.#track(child)
      child.stdin?.end()
    })
  }

  async identify(target) {
    const { args, identity } = this.#resolve(target)
    await this.#run(args, 'true')
    return identity
  }

  #checked(host) {
    const { args, identity } = this.#resolve(host?.target)
    if (identity !== host.identity) throw failure('identity')
    return args
  }

  async canonical(host, path) {
    const output = await this.#run(this.#checked(host), command(browse + 'pwd -P', directory(path)))
    const absolute = output.replace(/\n$/, '')
    if (!validText(absolute) || !absolute.startsWith('/')) throw failure('protocol')
    return absolute
  }

  async list(host, path) {
    const script = browse + '[ -r . ] || exit 72; for d in ./* ./.[!.]* ./..?*; do ' +
      '[ -d "$d" ] || continue; printf "%s\\0" "${PWD%/}/${d#./}"; done'
    const output = await this.#run(this.#checked(host), command(script, directory(path)))
    const paths = output.split('\0')
    if (paths.pop() !== '' || paths.some(path => !path.startsWith('/'))) throw failure('protocol')
    return paths.filter(validText)
  }

  async version(host, assistant) {
    const output = await this.#run(this.#checked(host), command('exec "$1" --version', executable(host, assistant)))
    const version = output.replace(/\r?\n$/, '')
    if (!validText(version) || !version.trim() || version.length > 512) throw failure('protocol')
    return version
  }

  open(host, path, assistant, args) {
    if (!validText(path) || !path.startsWith('/') || !Array.isArray(args) || !args.every(validText)) {
      throw failure('invalid')
    }
    const options = this.#checked(host)
    // Resuming Claude must not silently execute a deferred tool from an earlier turn.
    const environment = assistant === 'claude' ? 'export CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME=1; ' : ''
    const script = enter + '[ "$PWD" = "$1" ] || exit 72; shift; ' + environment + 'exec "$@"'
    const remote = command(script, path, executable(host, assistant), ...args)
    return this.#track(spawn(binary, [...options, remote]))
  }

  dispose() {
    this.#disposed = true
    for (const child of this.#children) child.kill('SIGKILL')
  }
}
