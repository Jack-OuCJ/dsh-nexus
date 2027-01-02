import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { text } from 'node:stream/consumers'
import { test } from 'node:test'
import { SSH } from '../ssh.js'
import { Registry } from '../registry.js'
import { endpoints } from './support/ssh.js'

async function setup(t) {
  const hosts = await endpoints()
  const ssh = new SSH(hosts)
  t.after(async () => {
    ssh.dispose()
    await hosts.close()
  })
  return { ...hosts, ssh }
}

test('H1: only concrete OpenSSH aliases can be selected; option-like targets never run', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'nexus-config-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const configFile = join(dir, 'config')
  await writeFile(configFile, `# Host not-an-alias
Host studio build *.example !private # ignored
  HostName 127.0.0.1
host = "STUDIO" "lab-2" node? -V
Host *
`)
  const ssh = new SSH({ configFile })
  t.after(() => ssh.dispose())
  assert.deepEqual(await ssh.aliases(), ['studio', 'build', 'lab-2'])
  for (const target of ['-V', 'host -v', '-oProxyCommand=true', 'bad\nhost', '-login@studio', 'a@b@c', 'x;true', '', null]) {
    await assert.rejects(ssh.identify(target), { code: 'invalid' })
  }
})

test('A1: identify authenticates each target and refuses wrong keys without disclosing SSH logs', async t => {
  const { ssh, knownHosts } = await setup(t)
  const [studio, build] = await Promise.all(['studio', 'build'].map(target => ssh.identify(target)))
  assert.ok(studio && build)
  assert.notEqual(studio, build)
  assert.equal(await ssh.identify('studio'), studio)
  await assert.rejects(ssh.identify('wrong@studio'), { code: 'auth' })
  const keys = await readFile(knownHosts, 'utf8')
  const [first, second] = keys.split('\n')
  await writeFile(knownHosts, first.split(' ')[0] + second.slice(second.indexOf(' ')) + '\n')
  await assert.rejects(ssh.identify('studio'), error => {
    assert.equal(error.code, 'host-key')
    assert.ok(!error.message.includes(knownHosts))
    return true
  })
  await assert.rejects(ssh.identify('build'), { code: 'host-key' })
})

test('H1: an effective username with spaces must never authenticate as its prefix', async t => {
  const { ssh, configFile } = await setup(t)
  const config = await readFile(configFile, 'utf8')
  await writeFile(configFile, config.replace('User fixture', 'User "fixture other"'))
  await assert.rejects(ssh.identify('studio'), { code: 'auth' })
})

test('SSH authentication survives a CMD command failure; unknown systems never report assistant errors', async t => {
  const { ssh, studio } = await setup(t)
  const attempts = []
  studio.replay = (command, channel) => {
    attempts.push(command)
    channel.stderr.write('PRIVATE command not found')
    channel.exit(1)
    channel.end()
  }
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  assert.equal(typeof host.identity, 'string')
  await assert.rejects(ssh.environment(host), { code: 'environment', message: 'SSH: environment' })
  assert.ok(!attempts.includes('true'))
  studio.replay = null
  const env = await ssh.environment(host)
  assert.equal(env.platform, process.platform)
  assert.equal(env.shell, '/bin/sh')
  await assert.rejects(ssh.environment({ ...host, identity: 'changed' }), { code: 'identity' })
})

test('SSH errors and cancellation stop detection before the next interpreter', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  let attempts = 0
  for (const [code, message] of [['timeout', 'Connection timed out'], ['auth', 'Permission denied'], ['host-key', 'Host key verification failed']]) {
    studio.replay = (_, channel) => {
      attempts++
      channel.stderr.write('PRIVATE: ' + message)
      channel.exit(255)
      channel.end()
    }
    await assert.rejects(ssh.environment(host), { code, message: `SSH: ${code}`, ...(code === 'timeout' && { stage: 'ssh' }) })
  }
  const controller = new AbortController()
  const reason = Object.assign(new Error('cancelled'), { code: 'closed' })
  studio.replay = () => {
    attempts++
    controller.abort(reason)
  }
  const { signal } = controller
  await assert.rejects(ssh.environment(host, signal), e => e === reason)
  await assert.rejects(ssh.identify(host.target, signal), e => e === reason)
  await assert.rejects(ssh.version(host, 'codex', signal), e => e === reason)
  await assert.rejects(ssh.list(host, '.', signal), e => e === reason)
  await assert.rejects(ssh.canonical(host, '.', signal), e => e === reason)
  assert.equal(attempts, 4)
})

test('SPEC-9: SSH 255 during version and interactive startup never becomes an assistant timeout', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  studio.replay = (_, channel) => {
    channel.stderr.write('Connection timed out')
    channel.exit(255)
    channel.end()
  }
  const expected = { code: 'timeout', stage: 'ssh' }
  await assert.rejects(ssh.version(host, 'codex'), expected)
  const child = ssh.open(host, studio.project, 'codex', [])
  child.stdin.end()
  assert.equal(await text(child.stdout), '')
  assert.deepEqual([child.startupError.code, child.startupError.stage], ['timeout', 'ssh'])
})

test('STD-7: a started CLI exiting 255 cannot report an SSH failure from its own stderr', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  await writeFile(join(studio.bin, 'codex'), '#!/bin/sh\necho "operation timed out" >&2\nexit 255\n', { mode: 0o700 })
  await assert.rejects(ssh.version(host, 'codex'), { code: 'unknown', message: 'SSH: unknown' })
  const data = { hosts: [], projects: [], sessions: [] }
  const codex = t.mock.fn()
  const registry = new Registry({ data, ssh, drivers: { codex }, save() {} })
  t.after(() => registry.dispose())
  await registry.dispatch({ op: 'saveHost', target: host.target, name: 'Studio' })
  assert.equal(data.hosts[0].connection, 'ready')
  assert.deepEqual(data.hosts[0].assistants.codex, { status: 'unknown' })
  assert.equal(codex.mock.callCount(), 0)
})

test('SPEC-6: a stalled command preserves its stage; SSH and assistant timeouts stay timeout', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  let windows = false
  studio.replay = (command, channel) => {
    if (!windows || command.startsWith('cmd.exe /d /c powershell.exe ')) return // stall until execFile times out
    const cmd = 'cmd.exe /d /c echo '
    if (command.startsWith(cmd)) {
      channel.write(command.slice(cmd.length).replace('%OS%', 'Windows_NT') + '\r\n')
      channel.exit(0)
    } else channel.exit(1)
    channel.end()
  }
  // Shorten only the stalled command's deadline, preserving real OpenSSH
  // exit/error behavior and the normal deadline for intermediate probes.
  const { execFile } = childProcess
  t.mock.method(childProcess, 'execFile', (binary, args, options, callback) => {
    const stall = !windows || args.at(-1).startsWith('cmd.exe /d /c powershell.exe ')
    return execFile(binary, args, stall ? { ...options, timeout: 100 } : options, callback)
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  await assert.rejects(ssh.identify(host.target), { code: 'timeout', stage: 'ssh' })
  await assert.rejects(ssh.version(host, 'codex'), { code: 'timeout', stage: 'assistants' })
  await assert.rejects(ssh.environment(host), { code: 'environment' })
  await assert.rejects(ssh.canonical(host, '.'), { code: 'path' })
  windows = true
  await assert.rejects(ssh.environment(host), { code: 'powershell' })
})

test('POSIX login output is never a path, version, protocol frame or evidence that the assistant launched', async t => {
  const { ssh, studio } = await setup(t)
  studio.replay = (_, channel) => {
    channel.write('{"method":"banner"}\r\n')
    return false // continue through the real fixture shell
  }
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  host.environment = await ssh.environment(host)
  assert.equal(await ssh.canonical(host, '.'), studio.home)
  assert.deepEqual(await ssh.list(host, studio.project), [])
  await writeFile(join(studio.bin, 'codex'), '#!/bin/sh\necho codex-1.0\n', { mode: 0o700 })
  assert.equal(await ssh.version(host, 'codex'), 'codex-1.0')
  const started = ssh.open(host, studio.project, 'codex', [])
  started.stdin.end()
  assert.equal(await text(started.stdout), 'codex-1.0\n')
  assert.equal(started.startupError, undefined)
  for (const [path, code] of [[studio.project, 'missing'], [join(studio.home, 'gone'), 'path']]) {
    const child = ssh.open(host, path, 'agy', [])
    child.stdin.end()
    assert.equal(await text(child.stdout), '')
    assert.equal(child.startupError?.code, code)
  }
})

test('An invalid UTF-8 path may not silently become a different, replacement-character path', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  studio.replay = (command, channel) => {
    const marker = command.match(/nexus-[\da-f-]{36}-ok/)[0]
    channel.write(marker + '\n/project-')
    channel.write(Buffer.from([0xff, 10]))
    channel.exit(0)
    channel.end()
  }
  await assert.rejects(ssh.canonical(host, '.'), { code: 'path' })
})

test('Loss of the verified shell does not mark an assistant missing', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  host.environment = await ssh.environment(host)
  studio.replay = (_, channel) => {
    channel.exit(127)
    channel.end()
  }
  await assert.rejects(ssh.canonical(host, '.'), { code: 'environment' })
  await assert.rejects(ssh.version(host, 'codex'), { code: 'environment' })
})

test('A7: Claude resume cannot run previously deferred tools', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  await writeFile(join(studio.bin, 'claude'), '#!/bin/sh\nprintf "%s" "$CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME"\n', {mode:0o700})
  const child = ssh.open(host, studio.project, 'claude', ['--resume','fixture-id'])
  child.stdin.end()
  assert.equal(await text(child.stdout),'1')
})

test('A2/A9: resolve real directories without fallback or shell expansion and recheck the configured user', async t => {
  const { ssh, studio, build, configFile } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  const special = join(studio.home, "one ' $(touch LEAK) ; $HOME * ")
  await mkdir(special)
  await symlink(special, join(studio.home, 'shortcut'))
  assert.equal(await ssh.canonical(host, '.'), studio.home)
  assert.equal(await ssh.canonical(host, special), special)
  assert.equal(await ssh.canonical(host, 'shortcut'), special)
  await assert.rejects(readFile(join(studio.home, 'LEAK')), { code: 'ENOENT' })
  await assert.rejects(ssh.canonical(host, 'absent'), { code: 'path' })
  await assert.rejects(ssh.canonical(host, 'one\ntwo'), { code: 'invalid' })
  await assert.rejects(ssh.canonical({ ...host, target: build.target }, '.'), { code: 'identity' })
  const config = await readFile(configFile, 'utf8')
  await writeFile(configFile, config.replace('User fixture', 'User other'))
  await assert.rejects(ssh.canonical(host, '.'), { code: 'identity' })
})

test('R4: the remote home can differ from the login shell working directory', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  const home = join(studio.home, "actual ' home")
  await mkdir(join(home, 'api'), { recursive: true })
  studio.env = { HOME: home }
  assert.equal(await ssh.canonical(host, '.'), home)
  assert.equal(await ssh.canonical(host, '~/api'), join(home, 'api'))
  assert.deepEqual(await ssh.list(host, '~'), [join(home, 'api')])
  studio.env.HOME = ''
  await assert.rejects(ssh.canonical(host, '.'), { code: 'path' })
  assert.equal(await ssh.canonical(host, studio.project), studio.project)
})

test('A9: malformed input cannot silently select a different UTF-8 directory', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  await mkdir(join(studio.home, 'project-\ufffd'))
  await assert.rejects(ssh.canonical(host, 'project-\ud800'), { code: 'invalid' })
})

test('H3: browse only absolute child directories, including hidden and quoted names', async t => {
  const { ssh, build } = await setup(t)
  const host = { target: build.target, identity: await ssh.identify(build.target) }
  const dirs = ['.config', "a ' \" 空格", '-test', '..dot'].map(name => join(build.project, name))
  for (const dir of dirs) await mkdir(dir)
  assert.deepEqual((await ssh.list(host, '~/api')).sort(), dirs.sort())
  assert.deepEqual(await ssh.list(host, dirs[0]), [])
  await assert.rejects(ssh.list(host, join(build.project, 'marker')), { code: 'path' })
})

test('A1/H5: version uses the selected binary only; missing, unsafe and malformed probes are distinct', async t => {
  const { ssh, studio, build } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target), paths: {} }
  const other = { target: build.target, identity: await ssh.identify(build.target) }
  const binary = join(studio.bin, "chosen ' $(touch LEAK)")
  const version = `#!/bin/sh
[ "$1" = --version ] || exit 1
echo SECRET >&2
echo 'codex-cli 0.1.2'
`
  await writeFile(join(studio.bin, 'codex'), version, { mode: 0o700 })
  assert.equal(await ssh.version(host, 'codex'), 'codex-cli 0.1.2')
  await assert.rejects(ssh.version(other, 'codex'), { code: 'missing' })
  await assert.rejects(ssh.version(host, 'claude'), { code: 'missing' })
  host.paths.claude = binary
  await writeFile(binary, version, { mode: 0o700 })
  assert.equal(await ssh.version(host, 'claude'), 'codex-cli 0.1.2')
  await assert.rejects(readFile(join(studio.home, 'LEAK')), { code: 'ENOENT' })
  await writeFile(binary, '#!/bin/sh\necho SECRET; echo other\n')
  await assert.rejects(ssh.version(host, 'claude'), e => e.code === 'protocol' && !e.message.includes('SECRET'))
  host.paths.agy = 'relative'
  await assert.rejects(ssh.version(host, 'agy'), { code: 'invalid' })
  await assert.rejects(ssh.version(host, 'echo'), { code: 'invalid' })
})

test('A3/A9: two concurrent SSH streams preserve cwd, marker, literal args and stderr across messages', async t => {
  const { ssh, studio, build } = await setup(t)
  await Promise.all([studio, build].map(async ({ target, project, bin, home }) => {
    const host = { target, identity: await ssh.identify(target) }
    const args = ['app-server', "x ' $(touch LEAK) ; *"]
    await writeFile(join(bin, 'codex'), `#!/usr/bin/env node
const marker = require('node:fs').readFileSync('marker', 'utf8')
console.error('diagnostic')
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  console.log(JSON.stringify([marker, process.cwd(), process.argv.slice(2), JSON.parse(line)]))
})
`, { mode: 0o700 })
    const child = ssh.open(host, project, 'codex', args)
    const closed = once(child, 'close')
    const stderr = text(child.stderr)
    const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    for (const msg of ['你好', 'again']) {
      child.stdin.write(JSON.stringify(msg) + '\n')
      assert.deepEqual(JSON.parse((await replies.next()).value), [target, project, args, msg])
    }
    child.stdin.end()
    assert.deepEqual(await closed, [0, null])
    assert.equal(await stderr, 'diagnostic\n')
    await assert.rejects(readFile(join(home, 'LEAK')), { code: 'ENOENT' })
  }))
})

test('H3: never execute after the verified directory was swapped for a symlink', async t => {
  const { ssh, studio } = await setup(t)
  const host = { target: studio.target, identity: await ssh.identify(studio.target) }
  const path = await ssh.canonical(host, studio.project)
  await writeFile(join(studio.bin, 'agy'), '#!/bin/sh\ntouch WRONG\n', { mode: 0o700 })
  await rename(path, join(studio.home, 'original'))
  await symlink(studio.home, path)
  const child = ssh.open(host, path, 'agy', ['acp'])
  child.stdin.end()
  assert.notEqual((await once(child, 'close'))[0], 0)
  await assert.rejects(readFile(join(studio.home, 'WRONG')), { code: 'ENOENT' })
  assert.throws(() => ssh.open(host, '.', 'agy', []), { code: 'invalid' })
  assert.throws(() => ssh.open(host, path, 'agy', ['a\0b']), { code: 'invalid' })
  assert.throws(() => ssh.open({ ...host, identity: 'stale' }, path, 'agy', []), { code: 'identity' })
})

test('A9: dispose stops streaming and outstanding probes, and rejects late opens', async t => {
  const { ssh, build } = await setup(t)
  const host = { target: build.target, identity: await ssh.identify(build.target) }
  await writeFile(join(build.bin, 'codex'), '#!/bin/sh\necho ready; read line\n', { mode: 0o700 })
  const child = ssh.open(host, build.project, 'codex', [])
  const closed = once(child, 'close')
  await once(child.stdout, 'data')
  const pending = ssh.identify(build.target)
  ssh.dispose()
  ssh.dispose()
  await assert.rejects(pending, { code: 'unreachable' })
  assert.ok((await closed)[1])
  assert.throws(() => ssh.open(host, build.project, 'codex', []), { code: 'unreachable' })
})
