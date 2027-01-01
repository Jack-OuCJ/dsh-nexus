import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ssh2 from 'ssh2'

// Keep only protocol discriminants and routing fields, never bodies, SSH argv or keys.
function trace(stream, direction, frames) {
  let line = ''
  stream.on('data', chunk => {
    const lines = (line + chunk.toString()).split('\n')
    line = lines.pop()
    for (const raw of lines) {
      if (!raw.startsWith('{')) continue
      let frame
      try { frame = JSON.parse(raw) } catch { continue }
      const kind = frame.params?.update?.sessionUpdate ?? frame.request?.subtype ?? frame.method ?? frame.type ??
        frame.result?.decision ?? frame.result?.stopReason ?? frame.result?.outcome?.optionId
      if (kind) frames.push({direction,kind,model:frame.params?.model,effort:frame.params?.effort,
        status:frame.params?.turn?.status, nativeId:frame.params?.threadId ?? frame.params?.sessionId ?? frame.session_id})
    }
  })
}

// Serve only this test's synthetic key. Never inherit a shell profile, agent,
// installed coding assistant or API key from the machine running the suite.
function serve(client, key, endpoint) {
  client.on('error', () => {}) // clients can intentionally disconnect mid-handshake
  client.on('authentication', ctx => {
    if (ctx.method !== 'publickey' || ctx.username !== 'fixture' ||
        !key.getPublicSSH().equals(ctx.key.data) ||
        (ctx.signature && key.verify(ctx.blob, ctx.signature, ctx.hashAlgo) !== true)) {
      ctx.reject(['publickey'])
    } else ctx.accept()
  })
  client.on('ready', () => client.on('session', accept => {
    accept().once('exec', (accept, reject, { command }) => {
      const channel = accept()
      if (endpoint.replay && endpoint.replay(command, channel) !== false) return
      const { home, bin } = endpoint
      const child = spawn('/bin/sh', ['-c', command], {
        cwd: home,
        env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, TMPDIR: home, ...endpoint.env },
      })
      child.stdin.on('error', () => {})
      trace(channel,'request',endpoint.frames)
      trace(child.stdout,'response',endpoint.frames)
      channel.pipe(child.stdin)
      child.stdout.pipe(channel, { end: false })
      child.stderr.pipe(channel.stderr, { end: false })
      channel.once('close', () => child.kill('SIGKILL'))
      child.once('close', code => {
        if (code === 75 && endpoint.env?.FIXTURE_HOST) return client.end()
        if (!channel.destroyed) {
          channel.exit(code ?? 1)
          channel.end()
        }
      })
    })
  }))
}

// Use the system client's native file format for both ends. ssh2's generated
// fixture keys intermittently failed to load, even on its own server.
async function generateIdentity(path) {
  execFileSync('/usr/bin/ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'fixture', '-f', path], { stdio: 'ignore' })
  return (await readFile(`${path}.pub`, 'utf8')).trim()
}

export async function endpoints() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'nexus-ssh-')))
  const configFile = join(root, 'config')
  const knownHosts = join(root, 'known_hosts')
  const servers = []
  const clients = new Set()
  async function close() {
    for (const client of clients) client.end()
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))))
    await rm(root, { recursive: true, force: true })
  }
  try {
    const identity = join(root, 'identity')
    const key = ssh2.utils.parseKey(await generateIdentity(identity))
    const hosts = {}
    const known = []
    let config = `Host *
  HostName 127.0.0.1
  User fixture
  LogLevel ERROR
  UserKnownHostsFile "${knownHosts}"
  GlobalKnownHostsFile none
  IdentityFile "${identity}"
  IdentityAgent none
  IdentitiesOnly yes
  PreferredAuthentications publickey
`
    for (const target of ['studio', 'build']) {
      const home = join(root, target)
      const bin = join(home, 'bin')
      const project = join(home, 'api')
      await mkdir(project, { recursive: true })
      await mkdir(bin)
      await symlink(process.execPath, join(bin, 'node'))
      await writeFile(join(project, 'marker'), target)
      const endpoint = { target, home, project, bin, frames:[] }
      hosts[target] = endpoint
      const hostKey = join(root, `${target}-host`)
      const publicKey = await generateIdentity(hostKey)
      const server = new ssh2.Server({ hostKeys: [await readFile(hostKey)] }, client => {
        clients.add(client)
        client.once('close', () => clients.delete(client))
        serve(client, key, endpoint)
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      servers.push(server)
      const { port } = server.address()
      config += `Host ${target}\n  Port ${port}\n`
      known.push(`[127.0.0.1]:${port} ${publicKey}`)
    }
    await writeFile(knownHosts, known.join('\n') + '\n')
    await writeFile(configFile, config)
    return { configFile, knownHosts, ...hosts, close }
  } catch (error) {
    await close()
    throw error
  }
}

export async function assistantEndpoints(assistants = ['codex', 'claude', 'agy']) {
  const remote = await endpoints()
  try {
    for (const side of [remote.studio, remote.build]) {
      const log = join(side.home, '.receipts')
      await writeFile(log, '')
      side.env = { FIXTURE_HOST: side.target, FIXTURE_RECEIPTS: log, MODE: 'listing' }
      side.receipts = async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line))
      await symlink('api', join(side.home, 'api-link'))
      for (const name of side === remote.studio ? assistants : ['codex']) {
        await symlink(new URL(`./${name}.mjs`, import.meta.url), join(side.bin, name))
      }
    }
    return remote
  } catch (error) {
    await remote.close()
    throw error
  }
}
