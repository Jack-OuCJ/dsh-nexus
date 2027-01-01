import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { buffer } from 'node:stream/consumers'
import { test } from 'node:test'
import { SSH } from '../ssh.js'
import { endpoints } from './support/ssh.js'

function reply(channel, code, output = '') {
  channel.write(output)
  channel.exit(code)
  channel.end()
}

// Replay only the SSH command boundary. This does not run a Windows shell.
async function windows(t, execute) {
  const remote = await endpoints()
  const ssh = new SSH(remote)
  t.after(async () => {
    ssh.dispose()
    await remote.close()
  })
  remote.studio.replay = (command, channel) => {
    if (command.startsWith('echo ')) return reply(channel, 0, command.slice(5) + '\r\n')
    if (command.startsWith('cmd.exe /d /c echo ')) {
      return reply(channel, 0, command.slice('cmd.exe /d /c echo '.length).replace('%OS%', 'Windows_NT') + '\r\n')
    }
    if (!command.startsWith('cmd.exe /d /c powershell.exe ')) return reply(channel, 1)
    const script = Buffer.from(command.split(' ').at(-1), 'base64').toString('utf16le')
    const marker = script.match(/nexus-[\da-f-]{36}-/)?.[0]
    execute({ command, script, marker, channel })
  }
  const target = remote.studio.target
  return { ssh, host: { target, identity: await ssh.identify(target) } }
}

test('Only a confirmed Windows host reports PowerShell failure; retry checks the actual version', async t => {
  let disabled = true
  const { ssh, host } = await windows(t, ({ command, marker, channel }) => {
    assert.match(command, /^cmd\.exe \/d \/c powershell\.exe -NoLogo -NoProfile -NonInteractive -OutputFormat Text -EncodedCommand [A-Za-z0-9+/]+=*$/)
    if (disabled) return reply(channel, 1, 'PRIVATE')
    reply(channel, 0, 'welcome\r\n' + marker + '5.1.19041.1\r\n')
  })
  await assert.rejects(ssh.environment(host), { code: 'powershell', message: 'SSH: powershell' })
  disabled = false
  assert.deepEqual(await ssh.environment(host), { platform: 'windows', shell: 'PowerShell', version: '5.1.19041.1' })
})

test('Windows home, other drives and child directories use literal UTF-8 paths, never the login cwd', async t => {
  const project = "D:\\项目 ' 研发 [2] $env:USERPROFILE"
  const requests = []
  const { ssh, host } = await windows(t, async ({ command, script, marker, channel }) => {
    assert.ok(command.length < 8100)
    assert.ok(!script.includes(project))
    const data = await buffer(channel)
    const { path } = JSON.parse(data)
    requests.push(path)
    if (path === 'absent') return reply(channel, 1, marker + 'path\n')
    const output = path === '.' ? 'C:\\Users\\中文' : path === 'D:\\' ? project + '\0' : project
    reply(channel, 0, 'welcome\r\n' + marker + 'ok\n' + output)
  })
  host.environment = { platform: 'windows', shell: 'PowerShell' }
  assert.equal(await ssh.canonical(host, '.'), 'C:\\Users\\中文')
  assert.equal(await ssh.canonical(host, project), project)
  assert.deepEqual(await ssh.list(host, 'D:\\'), [project])
  await assert.rejects(ssh.canonical(host, 'absent'), { code: 'path' })
  await assert.rejects(ssh.canonical(host, 'D:relative'), { code: 'path' })
  await assert.rejects(ssh.canonical(host, '\\\\server\\share'), { code: 'path' })
  assert.deepEqual(requests, ['.', project, 'D:\\', 'absent'])
})

test('Windows version distinguishes missing wrappers, PowerShell failure and invalid assistant output', async t => {
  const file = "D:\\研发 ' 本地\\codex.cmd"
  const { ssh, host } = await windows(t, async ({ script, marker, channel }) => {
    const data = JSON.parse(await buffer(channel))
    assert.equal(data.args, '"--version"')
    assert.ok(!script.includes(file))
    if (data.file === 'agy') return reply(channel, 1, marker + 'missing\n')
    if (data.file === 'claude') return reply(channel, 1, 'not a protocol frame')
    reply(channel, 0, 'banner\r\n' + marker + 'ok\n' + (data.file === file ? 'codex-cli 1.2.3\r\n' : 'bad\r\nversion'))
  })
  host.environment = { platform: 'windows', shell: 'PowerShell' }
  host.paths = { codex: file }
  assert.equal(await ssh.version(host, 'codex'), 'codex-cli 1.2.3')
  await assert.rejects(ssh.version(host, 'agy'), { code: 'missing' })
  await assert.rejects(ssh.version(host, 'claude'), { code: 'powershell' })
  delete host.paths.codex
  await assert.rejects(ssh.version(host, 'codex'), { code: 'protocol' })
})

test('STD-7: only a Windows version failure before the launch marker can be an SSH timeout', async t => {
  let output = false
  const { ssh, host } = await windows(t, ({ marker, channel }) => {
    channel.stderr.write('operation timed out')
    reply(channel, 255, output ? marker + 'ok\r\n' : '')
  })
  host.environment = { platform: 'windows', shell: 'PowerShell' }
  await assert.rejects(ssh.version(host, 'codex'), { code: 'timeout', stage: 'ssh' })
  output = true
  await assert.rejects(ssh.version(host, 'codex'), { code: 'unknown' })
  await assert.rejects(ssh.canonical(host, '.'), { code: 'path' })
})

test('STD-4: an existing Windows executable that cannot start reports launch for both version and open', async t => {
  const scripts = []
  const { ssh, host } = await windows(t, ({ script, marker, channel }) => {
    scripts.push(script)
    channel.stderr.write('PRIVATE: access denied')
    reply(channel, 1, marker + 'launch\r\n')
  })
  host.environment = { platform: 'windows', shell: 'PowerShell' }
  host.paths = { codex: 'C:\\Tools\\blocked.exe' }
  await assert.rejects(ssh.version(host, 'codex'), { code: 'launch', message: 'SSH: launch' })
  const child = ssh.open(host, 'C:\\project', 'codex', ['app-server'])
  child.stdin.end()
  assert.equal((await buffer(child.stdout)).length, 0)
  assert.equal(child.startupError?.code, 'launch')
  assert.equal(scripts.length, 2)
  for (const script of scripts) {
    assert.match(script, /::Start\(\$info\)[\s\S]*catch\s*\{\s*mark launch/)
    assert.ok(script.indexOf('mark ok') > script.indexOf('::Start('))
  }
})

test('STD-4: preserve a first frame sent before the first request, without transcoding stdout', async t => {
  const first = Buffer.from('{"type":"你好🌊"}\r\n')
  let bootstrap
  const { ssh, host } = await windows(t, ({ script, marker, channel }) => {
    bootstrap = script
    channel.resume()
    reply(channel, 0, Buffer.concat([Buffer.from(marker + 'ok\n'), first]))
  })
  host.environment = { platform: 'windows', shell: 'PowerShell' }
  const child = ssh.open(host, 'D:\\项目', 'agy', ['acp'])
  assert.deepEqual(await buffer(child.stdout), first)
  assert.equal(child.startupError, undefined)
  assert.match(bootstrap, /RedirectStandardOutput=\$true[\s\S]+::Start\([\s\S]+mark ok[\s\S]+StandardOutput\.BaseStream\.CopyTo\(/)
  assert.doesNotMatch(bootstrap, /RedirectStandard(Input|Error)=\$true/)
  assert.match(bootstrap, /finally\s*\{[^]*?\.Kill\(\)[^]*?\.Dispose\(\)/)
})

test('Windows PATH lookup selects one supported application even when Get-Command returns an array', async t => {
  const scripts = []
  const { ssh, host } = await windows(t, async ({ script, marker, channel }) => {
    scripts.push(script)
    const data = JSON.parse(await buffer(channel))
    assert.equal(data.file, 'codex')
    reply(channel, 0, marker + 'ok\n' + (data.path ? '{}\r\n' : 'codex-cli 1.2.3\r\n'))
  })
  host.environment = { platform: 'windows', shell: 'PowerShell' }
  assert.equal(await ssh.version(host, 'codex'), 'codex-cli 1.2.3')
  const child = ssh.open(host, 'C:\\work', 'codex', ['app-server'])
  child.stdin.end()
  assert.equal((await buffer(child.stdout)).toString(), '{}\r\n')
  assert.equal(scripts.length, 2)
  // The Windows shell does not run here. Check the generated lookup used by
  // both paths against the observed multi-match ApplicationInfo[] contract.
  for (const script of scripts) {
    const lookup = script.slice(script.indexOf('Get-Command'), script.indexOf('[IO.File]::Exists'))
    assert.match(lookup, /-CommandType Application/)
    assert.match(lookup, /Where-Object.*exe\|cmd\|bat.*\|\s*Select-Object -First 1 -ExpandProperty Path/)
  }
})

test('Windows launch keeps the verified cwd, wrapper arguments, raw stdin, CRLF, diagnostics and exit status', { timeout: 5000 }, async t => {
  const path = "D:\\研发 ' 文件夹"
  const file = "C:\\程序 ' 目录\\claude.cmd"
  const { ssh, host } = await windows(t, ({ command, script, marker, channel }) => {
    assert.ok(command.length < 8100 && !script.includes(path) && !script.includes(file))
    assert.match(script, /CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME/)
    assert.match(script, /\.WorkingDirectory=/)
    assert.match(script, /\.WaitForExit\(\)/)
    assert.match(script, /\/d \/v:off \/s \/c/)
    const length = Number(script.match(/\$n=(\d+)/)[1])
    let pending = Buffer.alloc(0)
    let ready = false
    channel.on('data', chunk => {
      pending = Buffer.concat([pending, chunk])
      if (!ready) {
        if (pending.length < length) return
        const data = JSON.parse(pending.subarray(0, length))
        pending = pending.subarray(length)
        assert.equal(data.path, path)
        assert.equal(data.file, file)
        assert.equal(data.args, `"--model" "中文 ' 模型" "D:\\tail\\\\"`)
        assert.equal(data.batchSafe, true)
        channel.write('{"type":"banner"}\r\n' + marker.slice(0, 9))
        channel.stderr.write('progress\r\n')
        channel.write(marker.slice(9) + 'ok\n')
        ready = true
      }
      for (let end; (end = pending.indexOf(10)) !== -1;) {
        channel.write(pending.subarray(0, end).toString() + '\r\n')
        pending = pending.subarray(end + 1)
      }
    })
    channel.once('end', () => reply(channel, 17))
  })
  host.environment = { platform: 'windows', shell: 'PowerShell' }
  host.paths = { claude: file }
  const child = ssh.open(host, path, 'claude', ['--model', "中文 ' 模型", 'D:\\tail\\'])
  const closed = once(child, 'close')
  const diagnostics = buffer(child.stderr)
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  for (const text of ['你好🌊', '再见']) {
    child.stdin.write(JSON.stringify({ text }) + '\n')
    assert.deepEqual(JSON.parse((await lines.next()).value), { text })
  }
  child.stdin.end()
  assert.deepEqual(await closed, [17, null])
  assert.equal(child.startupError, undefined)
  assert.equal((await diagnostics).toString(), 'progress\r\n')
  for (const arg of ['" & bad', '%TEMP%', 'a!var!', 'a^b', 'a|b', 'x'.repeat(8192)]) {
    assert.throws(() => ssh.open(host, path, 'claude', [arg]), { code: 'invalid' })
  }
})

test('Windows startup failures arrive before EOF; an actual assistant failure remains distinct', async t => {
  const { ssh, host } = await windows(t, async ({ marker, channel }) => {
    const { file, args, batchSafe } = JSON.parse(await buffer(channel))
    if (file === 'codex') return reply(channel, 1, 'PowerShell unavailable')
    if (file === 'agy') return reply(channel, 1, marker + 'path\r\n')
    assert.equal(file, 'D:\\CLI 1\\claude.exe')
    assert.equal(args, '"a\\"b" "literal&data"')
    assert.equal(batchSafe, false)
    reply(channel, 1, marker + 'ok\r\n' + '{"loggedIn":false}\r\n')
  })
  host.environment = { platform: 'windows', shell: 'PowerShell' }
  host.paths = { claude: 'D:\\CLI 1\\claude.exe' }
  for (const [name, code] of [['codex', 'powershell'], ['agy', 'path'], ['claude', undefined]]) {
    const child = ssh.open(host, 'C:\\work', name, ['a"b', 'literal&data'])
    child.stdin.end()
    const out = await buffer(child.stdout)
    assert.equal(child.startupError?.code, code)
    assert.equal(out.toString(), code ? '' : '{"loggedIn":false}\r\n')
  }
})
