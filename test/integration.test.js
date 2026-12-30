import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { endpoints } from './support/ssh.js'
import { mount } from '../index.js'
import { SSH } from '../ssh.js'

// Only the DSH container is substituted. Use the system SSH client, real sockets,
// temporary keys, a fresh remote process per connection and the production store.
async function fixture(t, assistants) {
  const remote = await endpoints()
  t.after(()=>remote.close())
  const directory = await mkdtemp(join(tmpdir(),'nexus-e2e-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  for (const side of [remote.studio,remote.build]) {
    for (const assistant of side === remote.studio ? assistants : ['codex']) {
      await symlink(new URL(`./support/${assistant}.mjs`, import.meta.url),join(side.bin,assistant))
    }
  }
  const rows = []
  let route, command
  const effects = []
  const close = async()=>{ while (effects.length) await effects.pop()() }
  t.after(close)
  function boot() {
    const agents = new Map()
    mount({effect:f=>effects.push(f()),on(){},workspaceRegistry:{registerSessionGuard(){}},
      connection:{fetch:{register:r=>{route=r}}},
      agents:{create:async({sessionId:id,meta})=>{
        // SessionController rejects history and cold resume when header.cwd is absent.
        assert.equal(meta?.cwd,join(directory,'Nexus'))
        agents.set(id,{id})
      },get:id=>agents.get(id)},
      sessionController:{resolveAgent:async id=>({agent:{id}})},
      commands:{register:c=>{command=c},execute:async(agent,line)=>{
        rows.push([agent.id,line]); return {result:command.handler({agent,rawInput:line.slice(6)})}
      }},
    },directory,new SSH({configFile:remote.configFile}))
  }
  boot()
  const run = async (op,input={})=>{
    const response=await route.fetch(new Request('http://localhost/api/nexus',{
      method:'POST',headers:{'Content-Type':'application/json','X-Nexus':'1'},body:JSON.stringify({op,...input})}))
    const value=await response.json()
    if(!response.ok) throw Object.assign(Error(`${op}: ${value.error}`),{code:value.code})
    return value
  }
  async function add(target) {
    await run('saveHost',{target,name:target})
    const host=(await run('state')).hosts.find(h=>h.target===target)
    await run('addProject',{hostId:host.id,path:'./api'})
    const project=(await run('state')).projects.find(p=>p.hostId===host.id)
    assert.equal(project.path,remote[target].project)
    return {host,project}
  }
  const latest = async (id,ready=t=>t.status!=='running')=>{
    const end=Date.now()+10000
    do {
      const turn=(await run('session',{id})).turns.at(-1)
      if (ready(turn)) return turn
      await delay(25)
    } while(Date.now()<end)
    assert.fail('remote event not received')
  }
  return {remote,rows,run,latest,add,restart:async()=>{await close();boot()}}
}

const selection={assistant:'codex',model:'fixture-one',effort:'high'}
test('A1–A7, A9: two SSH hosts, real approval side effects, cold resume and uncertain stop', {timeout:90000}, async t=>{
  const {remote,rows,run,latest,add,restart}=await fixture(t,['codex'])
  const [a,b]=await Promise.all(['studio','build'].map(add))
  assert.equal(a.host.assistants.codex.status,'ready')
  assert.equal(a.project.name,b.project.name)
  const [studio,build]=await Promise.all([a,b].map(async ({project})=>{
    const {id}=await run('create',{projectId:project.id})
    await run('select',{id,...selection})
    return id
  }))
  const send=(id,text)=>run('send',{id,text,nonce:randomUUID(),...selection})
  await send(studio,'first')
  assert.match(JSON.stringify(await latest(studio)),/studio turn=1/)
  await restart()
  await send(studio,'second')
  assert.match(JSON.stringify(await latest(studio)),/studio turn=2/)
  const decisions=await Promise.all([studio,build].map(async id=>{
    const {turnId}=await send(id,'approve')
    const turn=await latest(id,t=>t.approvals.length>0)
    return {id,turnId,approvalId:turn.approvals[0].id,allow:id===studio}
  }))
  await assert.rejects(run('answer',{...decisions[0],id:build}),{code:'stale'})
  await Promise.all(decisions.map(decision=>run('answer',decision)))
  await assert.rejects(run('answer',decisions[0]),{code:'stale'})
  for (const id of [studio,build]) assert.equal((await latest(id)).status,'completed')
  assert.equal(await readFile(join(remote.studio.project,'approved'),'utf8'),'ok\n')
  await assert.rejects(readFile(join(remote.build.project,'approved')),{code:'ENOENT'})
  for(const [id,text,status] of [[studio,'wait','stopped'],[build,'noack','unknown']]) {
    const {turnId}=await send(id,text)
    await latest(id,t=>t.events.length>0)
    await run('stop',{id,turnId})
    assert.equal((await latest(id)).status,status)
  }
  await restart()
  await assert.rejects(send(build,'forbidden'),{code:'readonly'})
  const history=(await readdir(remote.studio.project)).find(name=>/^codex-[a-f0-9-]+\.json$/.test(name))
  assert.ok(history)
  await unlink(join(remote.studio.project,history))
  await assert.rejects(send(studio,'missing'),{code:'history'})
  assert.ok((await run('session',{id:studio})).session.readOnly)
  assert.equal(rows.length,6)
  assert.ok(rows.every(([,line])=>/^\/nexus [a-f0-9-]{36}$/.test(line)))
  for (const side of [remote.studio,remote.build]) {
    const calls=side.frames.filter(f=>f.kind==='turn/start')
    assert.equal(calls.length,side===remote.studio?4:2)
    assert.equal(new Set(calls.map(c=>c.nativeId)).size,1)
    assert.ok(calls.every(c=>c.model==='fixture-one' && c.effort==='high'))
    const decisions=side.frames.filter(f=>f.kind==='accept'||f.kind==='decline')
    assert.deepEqual(decisions.map(f=>f.kind),[side===remote.studio?'accept':'decline'])
    t.diagnostic(`${side.target}: ${calls.length} turn/start fixture-one high; ${decisions[0].kind}; `+
      side.frames.filter(f=>f.kind==='turn/completed').map(f=>f.status).join(','))
  }
})

test('A3/A4/A5: three CLI protocols keep distinct native histories after changing assistants', {timeout:90000}, async t=>{
  const {run,latest,add,restart,remote}=await fixture(t,['codex','claude','agy'])
  const local=await mkdtemp(join(tmpdir(),'nexus-local-'))
  t.after(()=>rm(local,{recursive:true,force:true}))
  await mkdir(join(local,'api'))
  await writeFile(join(local,'api','marker'),'local')
  const {project,host}=await add('studio')
  const build=await add('build')
  assert.equal(build.host.assistants.claude.status,'missing')
  assert.equal(build.host.assistants.agy.status,'missing')
  const choices=[selection,{assistant:'claude'},{assistant:'agy',model:'agy-one',effort:'high'}]
  const bindings=[]
  let {id}=await run('create',{projectId:project.id})
  for (const selected of choices) {
    assert.equal(host.assistants[selected.assistant].status,'ready')
    const input={id,...selected}
    if(bindings.length) await assert.rejects(run('select',input),{code:'confirm'})
    const next=await run('select',{...input,confirm:true})
    if(bindings.length) assert.notEqual(next.id,id)
    id=next.id
    assert.equal((await run('session',{id})).turns.length,0)
    await run('send',{id,...selected,text:'marker',nonce:randomUUID()})
    assert.match(JSON.stringify(await latest(id)),/studio turn=1/)
    bindings.push({id,...selected})
  }
  await restart()
  for (const binding of bindings) {
    await run('send',{...binding,text:'follow up',nonce:randomUUID()})
    assert.match(JSON.stringify(await latest(binding.id)),/studio turn=2/)
    assert.equal((await run('session',{id:binding.id})).turns.length,2)
  }
  const {frames}=remote.studio
  for(const method of ['turn/start','user','session/prompt']) {
    assert.equal(frames.filter(f=>f.direction==='request' && f.kind===method).length,2)
  }
  for(const event of ['item/agentMessage/delta','stream_event','agent_message_chunk']) {
    assert.ok(frames.some(f=>f.direction==='response' && f.kind===event))
  }
  t.diagnostic([...new Set(frames.map(f=>`${f.direction}:${f.kind}`))].join(' '))
  assert.equal(await readFile(join(local,'api','marker'),'utf8'),'local')
})

test('SPEC-02: ACP switches a model for the next turn of the existing native session',async t=>{
  const {run,latest,add}=await fixture(t,['agy'])
  const {project}=await add('studio')
  const {id}=await run('create',{projectId:project.id})
  for (const [model,n] of [['agy-one',1],['agy-two',2]]) {
    const input={id,assistant:'agy',model}
    assert.equal((await run('select',input)).id,id)
    await run('send',{...input,text:'marker',nonce:randomUUID()})
    const turn=await latest(id)
    assert.equal(turn.model,model)
    assert.ok(turn.events.some(e=>e.text===`studio turn=${n}`))
  }
})

test('SPEC-07: a fixed ACP model keeps its original writable history and sends no rejected prompt',async t=>{
  const {run,latest,add,remote,restart}=await fixture(t,['agy'])
  const {project}=await add('studio')
  const {id}=await run('create',{projectId:project.id})
  const input={id,assistant:'agy',model:'agy-one',effort:'high'}
  await run('select',input)
  await run('send',{...input,text:'first',nonce:randomUUID()})
  assert.equal((await latest(id)).status,'completed')
  const folder=remote.studio.project
  const file=join(folder,(await readdir(folder)).find(f=>f.startsWith('agy-')))
  await writeFile(file,JSON.stringify({...JSON.parse(await readFile(file,'utf8')),fixed:true}))
  const change={id,assistant:'agy',model:'agy-two'}
  await run('select',change)
  await assert.rejects(run('send',{...change,text:'not sent',nonce:randomUUID()}),{code:'new-session',message:/另开会话/})
  await restart()
  const {session,turns}=await run('session',{id})
  assert.equal(session.readOnly,undefined)
  assert.equal(session.model,input.model)
  assert.equal(session.effort,input.effort)
  assert.equal(turns.length,1)
  await run('send',{...input,text:'second',nonce:randomUUID()})
  assert.ok((await latest(id)).events.some(e=>e.text==='studio turn=2'))
})

test('SPEC-03: reconcile only a matching remote terminal after loss, never replay',async t=>{
  const {run,latest,add,remote,restart}=await fixture(t,['codex'])
  const {project}=await add('studio')
  const {id}=await run('create',{projectId:project.id})
  await run('select',{id,...selection})
  await run('send',{id,...selection,text:'drop',nonce:randomUUID()})
  assert.equal((await latest(id)).status,'unknown')
  await restart()
  const folder=remote.studio.project
  const file=join(folder,(await readdir(folder)).find(f=>f.startsWith('codex-')))
  const history=JSON.parse(await readFile(file,'utf8'))
  const turnId=history.turns[0].id
  history.status.type='idle'
  history.turns[0]={id:randomUUID(),status:'interrupted'}
  await writeFile(file,JSON.stringify(history))
  await assert.rejects(run('resume',{id}),{code:'unknown'})
  history.turns[0].id=turnId
  await writeFile(file,JSON.stringify(history))
  await run('resume',{id})
  assert.equal((await latest(id)).status,'stopped')
  assert.equal((await run('session',{id})).session.readOnly,undefined)
  assert.equal(remote.studio.frames.filter(f=>f.kind==='turn/start').length,1)
})
