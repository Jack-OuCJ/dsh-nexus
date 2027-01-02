import { isUtf8 } from 'node:buffer'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isIPv6 } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import * as windows from './windows.js'

const binary = '/usr/bin/ssh'
const options = [
  '-T', '-a', '-x', '-S', 'none', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes',
  '-oClearAllForwardings=yes', '-oPermitLocalCommand=no', '-oUpdateHostKeys=no',
  '-oConnectTimeout=10', '-oServerAliveInterval=15', '-oServerAliveCountMax=2',
]

function failure(code, stage = 'ssh') {
  return Object.assign(new Error(`SSH: ${code}`), { code, ...(code === 'timeout' && { stage }) })
}

function diagnostic(error, stderr, stage) {
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return failure(stage === 'assistants' ? 'unknown' : stage)
  // OpenSSH can exit 255 on SIGTERM too. Distinguish its own timeout
  // diagnostic from a local execFile deadline during a remote command.
  if (error.code === 255 && /timed out|timeout/i.test(stderr)) return failure('timeout')
  if (error.killed) {
    if (['environment', 'powershell', 'path'].includes(stage)) return failure(stage)
    return failure('timeout', stage === 'assistants' ? stage : 'ssh')
  }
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
  const win = host.environment?.platform === 'windows'
  if (!validText(override) || !(win ? windows.absolute(override) : override.startsWith('/'))) throw failure('invalid')
  return override
}

function launch(host, marker, assistant, args, path) {
  const file = executable(host, assistant)
  if (host.environment?.platform === 'windows') return windows.assistant(marker, file, args, path, assistant === 'claude')
  // Resuming Claude must not silently execute a deferred tool from an earlier turn.
  const env = assistant === 'claude' ? 'export CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME=1; ' : ''
  const cwd = path ? enter + '[ "$PWD" = "$1" ] || exit 72; shift; ' : ''
  const script = cwd + env + `command -v "$1" >/dev/null || { echo ${marker}missing; exit 127; }; ` +
    `echo ${marker}ok; exec "$@"`
  return { command: command(script, ...(path ? [path] : []), file, ...args) }
}

function startupFailure(code, win) {
  if (win) return failure('powershell')
  if (code === 72) return failure('path')
  return failure('environment')
}

function boundary(data, marker) {
  const index = data.indexOf(marker)
  if (index < 0) return
  const start = index + marker.length
  const end = data.indexOf(10, start)
  if (end < 0 || end - start > 10) return
  const status = data.toString('utf8', start, end).replace(/\r$/, '')
  if (status === 'ok') return { bytes: data.subarray(end + 1) }
  return { error: failure(['path', 'missing', 'invalid', 'launch'].includes(status) ? status : 'unknown') }
}

function payload({ code, stdout }, marker, stage, win) {
  const result = boundary(stdout, marker)
  if (!result) throw startupFailure(code, win)
  if (result.error) throw result.error
  if (code || !isUtf8(result.bytes)) throw failure(stage)
  return result.bytes.toString()
}

// Consume login-shell output up to our per-exec boundary, even across packet
// splits. After that point the stream is entirely the native assistant's.
function stream(child, marker, input) {
  let pending = Buffer.alloc(0)
  let started = false
  let stderr = ''
  let finish
  child.stderr.on('data', chunk => {
    if (!started) stderr = (stderr + chunk).slice(-8192)
  })
  child.once('error', () => {
    if (!started) child.startupError = failure('unreachable')
  })
  child.once('close', code => {
    if (!started && !child.startupError) {
      if (code === 255) child.startupError = diagnostic({ code }, stderr)
      else child.startupError = startupFailure(code, !!input)
    }
    finish?.()
  })
  child.stdout = child.stdout.pipe(new Transform({
    transform(chunk, encoding, done) {
      if (started) return done(null, chunk)
      if (child.startupError) return done()
      const data = Buffer.concat([pending, chunk])
      const result = boundary(data, marker)
      if (!result) {
        pending = data.subarray(-marker.length - 10)
        return done()
      }
      pending = null
      if (result.error) {
        child.startupError = result.error
        return done()
      }
      started = true
      done(null, result.bytes)
    },
    flush(done) {
      // Let OpenSSH supply the exit status before wire observes startup EOF.
      if (started || child.startupError) done()
      else finish = done
    },
  }))
  if (input) child.stdin.write(input)
  return child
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

  #run(args, command, signal, stage, { input, marker } = {}) {
    signal?.throwIfAborted()
    return new Promise((resolve, reject) => {
      const child = execFile(binary, [...args, command], { timeout: 15000, signal, encoding: 'buffer' }, (error, stdout, stderr) => {
        if (this.#disposed) reject(failure('unreachable'))
        else if (signal?.aborted) reject(signal.reason)
        // OpenSSH and remote commands can both exit 255. Once our launcher has
        // replied, stderr can be the CLI's own diagnostic, not an SSH failure.
        else if (error?.code === 255 && marker && boundary(stdout, marker)) {
          if (error.killed) reject(diagnostic(error, '', stage))
          else resolve({ code: error.code, stdout })
        } else if (error && (error.killed || typeof error.code !== 'number' || error.code === 255)) {
          reject(diagnostic(error, stderr, stage))
        } else resolve({ code: error?.code ?? 0, stdout })
      })
      this.#track(child)
      child.stdin?.on('error', () => {}).end(input)
    })
  }

  async identify(target, signal) {
    signal?.throwIfAborted()
    const { args, identity } = this.#resolve(target)
    await this.#run(args, 'echo nexus', signal, 'unreachable')
    return identity
  }

  #checked(host) {
    const { args, identity } = this.#resolve(host?.target)
    if (identity !== host.identity) throw failure('identity')
    return args
  }

  async environment(host, signal) {
    const marker = `nexus-${randomUUID()}-`
    const probe = command('echo "$1"; uname -s || :', marker)
    const { code, stdout } = await this.#run(this.#checked(host), probe, signal, 'environment')
    if (!code && stdout.includes(marker + '\n')) {
      const os = stdout.toString().split(marker).at(-1).trim()
      const platform = os === 'Linux' ? 'linux' : os === 'Darwin' ? 'darwin' : 'posix'
      return { platform, shell: '/bin/sh' }
    }
    const cmd = await this.#run(this.#checked(host), `cmd.exe /d /c echo ${marker}%OS%`, signal, 'environment')
    if (cmd.code || !cmd.stdout.toString().trimEnd().endsWith(marker + 'Windows_NT')) throw failure('environment')
    const ps = await this.#run(this.#checked(host), windows.probe(marker), signal, 'powershell')
    const version = ps.stdout.toString().split(marker)[1]?.trim()
    if (ps.code || !/^\d+(?:\.\d+){1,3}$/.test(version)) throw failure('powershell')
    return { platform: 'windows', shell: 'PowerShell', version }
  }

  async #directory(host, path, list, signal) {
    if (!validText(path)) throw failure('invalid')
    const win = host?.environment?.platform === 'windows'
    const marker = `nexus-${randomUUID()}-`
    let remote
    if (win) {
      if (/^[\\/]|:/.test(path) && !windows.absolute(path)) throw failure('path')
      remote = windows.directory(marker, path, list)
    } else {
      const script = list ? '[ -r . ] || exit 72; for d in ./* ./.[!.]* ./..?*; do ' +
        '[ -d "$d" ] || continue; printf "%s\\0" "${PWD%/}/${d#./}"; done' : 'pwd -P'
      remote = { command: command(browse + `echo ${marker}ok; ` + script, directory(path)) }
    }
    const result = await this.#run(this.#checked(host), remote.command, signal, 'path', { input: remote.input, marker })
    const output = payload(result, marker, 'path', win)
    const absolute = win ? windows.absolute : value => value.startsWith('/')
    if (!list) {
      const path = win ? output : output.replace(/\n$/, '')
      if (!validText(path) || !absolute(path)) throw failure('path')
      return path
    }
    const paths = output.split('\0')
    if (paths.pop() !== '' || !paths.every(absolute)) throw failure('path')
    return paths.filter(validText)
  }

  async canonical(host, path, signal) {
    return this.#directory(host, path, false, signal)
  }

  async list(host, path, signal) {
    return this.#directory(host, path, true, signal)
  }

  async version(host, assistant, signal) {
    const options = this.#checked(host)
    const marker = `nexus-${randomUUID()}-`
    const remote = launch(host, marker, assistant, ['--version'])
    const result = await this.#run(options, remote.command, signal, 'assistants', { input: remote.input, marker })
    const output = payload(result, marker, 'unknown', !!remote.input)
    const version = output.replace(/\r?\n$/, '')
    if (!validText(version) || !version.trim() || version.length > 512) throw failure('protocol')
    return version
  }

  open(host, path, assistant, args) {
    const win = host?.environment?.platform === 'windows'
    if (!validText(path) || !(win ? windows.absolute(path) : path.startsWith('/')) || !Array.isArray(args) || !args.every(validText)) {
      throw failure('invalid')
    }
    const options = this.#checked(host)
    const marker = `nexus-${randomUUID()}-`
    const remote = launch(host, marker, assistant, args, path)
    const child = this.#track(spawn(binary, [...options, remote.command]))
    return stream(child, marker, remote.input)
  }

  dispose() {
    this.#disposed = true
    for (const child of this.#children) child.kill('SIGKILL')
  }
}
