import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SSH } from './ssh.js'
import { Registry } from './registry.js'
import { connect as codex } from './codex.js'
import { connect as claude } from './claude.js'
import { connect as agy } from './agy.js'
import { Nexus } from './session.js'

export const inject = ['connection','workspaceRegistry','agents','commands','sessionController']
const owned = id => /^nexus-[0-9a-f-]{36}$/.test(id)
const messages = {
  invalid:'输入无效，请核对主机、路径和选项。', 'host-key':'主机密钥未受信或已改变，请先用系统 SSH 核实。',
  auth:'SSH 认证失败，请检查系统 SSH 配置。', timeout:'连接超时，请检查主机和网络后重试。', unreachable:'主机不可达，请检查 SSH 目标和网络。',
  environment:'无法识别远端运行环境，请检查非交互登录环境后重试。',
  powershell:'SSH 已连接到 Windows。请确认远端能运行 powershell.exe，然后重试。',
  storage:'本地保存失败，请检查存储空间和写入权限后重试。',
  internal:'无法完成请求，请刷新并核对当前状态。',
  launch:'无法启动助手，请检查路径和执行权限。',
  missing:'找不到目标或可执行文件。',path:'目录无效或无法访问。',identity:'SSH 目标或用户已改变，请重新登记。',
  login:'请先在远端登录助手。', unsupported:'当前版本不支持此协议。', history:'无法核对原生历史。',
  'new-session':'此会话不支持切换模型或档位。已保留原选择，请另开会话。',
  busy:'目标正在使用，请稍后重试。',rejected:'选择已失效或远端拒绝，请重新选择。',
  unknown:'远端结果未知，请核对状态。',protocol:'助手协议异常。',stale:'选择或请求已过期，请刷新。',
  duplicate:'项目或请求已存在。',closed:'连接已关闭。',readonly:'此会话只读，请新建会话。',confirm:'请确认新建会话。',
}

function respond(value,status=200) {
  return Response.json(value,{status,headers:{'Cache-Control':'no-store'}})
}

// Connection.fetch enforces owner authentication and Host/Origin checks before dispatch.
function api(nexus) {
  return async request => {
    if (request.headers.get('x-nexus') !== '1' || !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
      return respond({error:'Forbidden'},403)
    }
    try {
      const body = await request.text()
      if (body.length > 256000) return respond({error:messages.invalid},413)
      const input = JSON.parse(body)
      if (!input || typeof input.op !== 'string') return respond({error:messages.invalid},400)
      return respond(await nexus.dispatch(input))
    } catch (e) {
      const code = Object.hasOwn(messages,e.code) ? e.code : e instanceof SyntaxError ? 'invalid' : 'internal'
      const error = code === 'timeout' && e.stage === 'assistants' ? '助手响应超时，请检查远端助手后重试。' : messages[code]
      return respond({code,error,stage:e.stage},400)
    }
  }
}

export function apply(ctx, config = {}) {
  const home = process.env.DSH_HOME || join(homedir(),'.dsh')
  // Only the trusted profile can select a dedicated OpenSSH config, never a browser request.
  mount(ctx, join(home,'storages','dsh-nexus'), new SSH({configFile:config.sshConfig}))
}

export function mount(ctx, directory, ssh) {
  mkdirSync(directory,{recursive:true,mode:0o700})
  // rc.1 excludes sessions without a cwd from history. This empty local directory
  // only anchors presentation; the remote project path is never a local cwd.
  const cwd = join(directory,'Nexus')
  mkdirSync(cwd,{recursive:true,mode:0o700})
  // One owner for this profile. Exclusive locking survives each committed snapshot, not a crash.
  const db = new DatabaseSync(join(directory,'sessions.sqlite'))
  ctx.effect(()=>()=>db.close(), 'nexus: release profile')
  db.exec('PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, snapshot TEXT NOT NULL); COMMIT')
  const snapshot = db.prepare('SELECT snapshot FROM state WHERE id=1').get()?.snapshot
  const data = snapshot ? JSON.parse(snapshot) : {hosts:[],projects:[],sessions:[]}
  const update = db.prepare('INSERT OR REPLACE INTO state VALUES(1,?)')
  const save = () => update.run(JSON.stringify(data))
  const drivers = {codex,claude,agy}
  const registry = new Registry({data,ssh,drivers,save,canRemove:ids=>nexus.canRemove(ids)})
  const anchors = new Set()
  const nexus = new Nexus({data,registry,ssh,drivers,save,
    create: async sessionId => { await ctx.agents.create({sessionId,meta:{cwd}}) },
    anchor: async (id,turnId) => {
      const agent = ctx.agents.get(id) ?? (await ctx.sessionController.resolveAgent(id)).agent
      if (!agent || agent.id !== id) throw Object.assign(Error(),{code:'history'})
      const key = id + ':' + turnId
      anchors.add(key)
      try {
        const receipt = await ctx.commands.execute(agent, `/nexus ${turnId}`, [], new AbortController().signal)
        if (receipt?.result.kind !== 'success') throw Object.assign(Error(),{code:'history'})
      } finally { anchors.delete(key) }
    },
  })
  ctx.effect(()=>()=>nexus.dispose(),'nexus: close active requests')
  ctx.workspaceRegistry.registerSessionGuard(owned)
  ctx.on('agent/pre-step',({agent},next)=>owned(agent.id) ? Promise.resolve({kind:'reject'}) : next())
  // The command is presentation only. Neither user-supplied slash commands nor restored rows initiate I/O.
  ctx.commands.register({name:'nexus',description:'Nexus · 远端会话记录',input:{hint:'Turn ID'},
    handler:({agent,rawInput})=>anchors.delete(agent.id + ':' + rawInput.trim())
      ? {kind:'success'} : {kind:'error',text:'请从远端项目发送消息。'},
  })
  ctx.connection.fetch.register({path:'/api/nexus',methods:['POST'],requestBody:'buffered',fetch:api(nexus)})
  return nexus
}
