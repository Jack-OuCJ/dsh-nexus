import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { assistantEndpoints } from './support/ssh.js'
import { mount } from '../index.js'
import { SSH } from '../ssh.js'

// Only the DSH container is substituted. Use the system SSH client, real sockets,
// temporary keys, a fresh remote process per connection and the production store.
async function fixture(t, assistants) {
  const remote = await assistantEndpoints(assistants)
  t.after(()=>remote.close())
  const directory = await mkdtemp(join(tmpdir(),'nexus-e2e-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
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
  const catalogs=await Promise.all([a,b].map(({project})=>run('catalog',{projectId:project.id,assistant:'codex'})))
  assert.deepEqual(catalogs.map(c=>c.models.map(m=>m.id)),[['fixture-one','fixture-two'],['build-only']])
  for (const {host,project} of [a,b]) {
    assert.equal((await run('resolve',{hostId:host.id,path:'~/api-link'})).path,project.path)
  }
  const buildChoice={assistant:'codex',model:'build-only'}
  const [studio,build]=await Promise.all([a,b].map(async ({project,host})=>{
    const {id}=await run('create',{projectId:project.id})
    await run('select',{id,...(host.target==='build'?buildChoice:selection)})
    return id
  }))
  const send=(id,text)=>run('send',{id,text,nonce:randomUUID(),...(id===build?buildChoice:selection)})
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
  for (const id of [studio,build]) {
    const turn=await latest(id)
    assert.equal(turn.status,'completed')
    assert.ok(turn.events.some(e=>e.text===(id===studio?'accept':'decline')))
  }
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
    const choice=side===remote.studio?selection:buildChoice
    assert.ok(calls.every(c=>c.model===choice.model && c.effort===choice.effort))
    const decisions=side.frames.filter(f=>f.kind==='accept'||f.kind==='decline')
    assert.deepEqual(decisions.map(f=>f.kind),[side===remote.studio?'accept':'decline'])
    const receipts=await side.receipts()
    assert.deepEqual(receipts,calls.map((_,i)=>({marker:side.target,...choice,effort:choice.effort??null,turn:i+1})))
    const catalog=catalogs[side===remote.studio?0:1].models.map(m=>m.id)
    t.diagnostic(`receipts ${JSON.stringify({scenario:'parallel',catalog,receipts,decisions:decisions.map(f=>f.kind)})}`)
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
  const claude=await run('catalog',{projectId:project.id,assistant:'claude'})
  assert.deepEqual(claude.models.map(m=>m.id),['fixture-claude'])
  const choices=[selection,{assistant:'claude',model:'fixture-claude',effort:'low'},
    {assistant:'agy',model:'agy-one',effort:'high'}]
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
  const receipts=await remote.studio.receipts()
  assert.deepEqual(receipts,[1,2].flatMap(turn=>choices.map(choice=>({marker:'studio',turn,...choice}))))
  t.diagnostic(`receipts ${JSON.stringify({scenario:'resume',receipts})}`)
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
  const {run,latest,add,remote}=await fixture(t,['agy'])
  const {project}=await add('studio')
  const {id}=await run('create',{projectId:project.id})
  for (const [model,n] of [['agy-one',1],['agy-two',2]]) {
    const input={id,assistant:'agy',model,effort:n===1?'high':undefined}
    assert.equal((await run('select',input)).id,id)
    await run('send',{...input,text:'marker',nonce:randomUUID()})
    const turn=await latest(id)
    assert.equal(turn.model,model)
    assert.ok(turn.events.some(e=>e.text===`studio turn=${n}`))
  }
  const receipts=await remote.studio.receipts()
  assert.deepEqual(receipts,[
    {marker:'studio',assistant:'agy',turn:1,model:'agy-one',effort:'high'},
    {marker:'studio',assistant:'agy',turn:2,model:'agy-two',effort:null},
  ])
  const {turns}=await run('session',{id})
  assert.deepEqual(turns.map(t=>[t.model,t.effort]),[['agy-one','high'],['agy-two',undefined]])
  t.diagnostic(`receipts ${JSON.stringify({scenario:'switch',receipts})}`)
})

test('STD-03: a refused first manual Claude ID cannot displace the prior preference across restarts',async t=>{
  const {run,latest,add,remote,restart}=await fixture(t,['claude'])
  remote.studio.env.MODE='manual'
  const {project}=await add('studio')
  const create=()=>run('create',{projectId:project.id,deferChoice:true})
  const original={...await create(),assistant:'claude',model:'accepted'}
  await run('select',original)
  await run('send',{...original,text:'marker',nonce:randomUUID()})
  assert.equal((await latest(original.id)).status,'completed')
  for (const phase of ['start','terminal']) {
    const changed={...await create(),assistant:'claude',model:'refused'}
    await run('select',changed)
    await restart()
    if (phase==='start') remote.studio.env.MODE='fallback'
    const sent=run('send',{...changed,text:'reroute',nonce:randomUUID()})
    if (phase==='start') await assert.rejects(sent,{code:'rejected'})
    else {await sent;assert.equal((await latest(changed.id)).status,'failed')}
    remote.studio.env.MODE='manual'
    await restart()
    assert.equal((await run('session',{id:changed.id})).session.model,'accepted')
    assert.equal((await run('state')).hosts[0].lastChoice.model,'accepted')
  }
  assert.deepEqual((await remote.studio.receipts()).map(r=>r.model),['accepted','refused'])
})

test('M3/M6: only successful manual choices become preferences, and refusal never forks implicitly',async t=>{
  const {run,latest,add,remote,restart}=await fixture(t,['claude','codex'])
  remote.studio.env.MODE='manual'
  const {project}=await add('studio')
  async function select(model) {
    const target={...await run('create',{projectId:project.id,deferChoice:true}),assistant:'claude',model}
    await run('select',target)
    return target
  }
  const send=async(target,text)=>{
    await run('send',{...target,text,nonce:randomUUID()})
    return (await latest(target.id)).status
  }
  const preference=async()=>(await run('state')).hosts[0].lastChoice?.model
  const first=await select('original')
  assert.equal(await preference(),undefined)
  assert.equal(await send(first,'marker'),'completed')
  for(const reverse of [false,true]) {
    const waiting=[await select('pending-b'),await select('pending-c')]
    if(reverse) waiting.reverse()
    await restart()
    for(const target of waiting) {
      assert.equal(await preference(),'original')
      assert.equal(await send(target,'reroute'),'failed')
      await restart()
      assert.equal(await preference(),'original')
    }
  }
  const pending=await select('pending')
  const newer=await select('newer')
  assert.equal(await send(newer,'marker'),'completed')
  await restart()
  assert.equal(await send(pending,'marker'),'completed')
  assert.equal(await preference(),'newer')
  const codexChoice={...await run('create',{projectId:project.id,deferChoice:true}),...selection}
  await run('select',codexChoice)
  assert.equal(await send(codexChoice,'marker'),'completed')
  const rejected=await select('refused')
  assert.equal(await send(rejected,'reroute'),'failed')
  await restart()
  assert.equal(await preference(),selection.model)
  assert.equal((await run('session',rejected)).session.assistant,'claude')
  await assert.rejects(run('select',{id:rejected.id,...selection}),{code:'confirm'})
  const fork=await run('select',{id:rejected.id,...selection,confirm:true})
  assert.notEqual(fork.id,rejected.id)
  assert.deepEqual((await run('session',fork)).turns,[])
})

test('M3/M6: a rejected first turn keeps its assistant without erasing the prior listed preference',async t=>{
  const {run,latest,add,remote,restart}=await fixture(t,['claude','codex'])
  remote.studio.env.MODE='manual'
  const {project}=await add('studio')
  const create=()=>run('create',{projectId:project.id,deferChoice:true})
  const original=await create()
  await run('select',{...original,...selection})
  const attempted={...original,assistant:'claude',model:'refused'}
  await run('select',attempted)
  await run('send',{...attempted,text:'reroute',nonce:randomUUID()})
  assert.equal((await latest(original.id)).status,'failed')
  await restart()
  assert.equal((await run('session',original)).session.assistant,'claude')
  assert.deepEqual((await run('state')).hosts[0].lastChoice,selection)
  const next=await run('create',{projectId:project.id})
  const {session}=await run('session',next)
  assert.equal(session.assistant,'codex')
  assert.equal(session.effort,'high')
  await assert.rejects(run('select',{...original,...selection}),{code:'confirm'})
  const newer={...await create(),assistant:'codex',model:'fixture-two'}
  await run('select',newer)
  await restart()
  assert.equal((await run('state')).hosts[0].lastChoice.model,'fixture-two')
  assert.deepEqual((await remote.studio.receipts()).map(r=>r.assistant),['claude'])
})

test('SPEC-05: failed SSH key verification persists on retest without changing assistant diagnostics',async t=>{
  const {run,add,remote,restart}=await fixture(t,[])
  const {host}=await add('studio')
  assert.equal(host.connection,'ready')
  const keys=await readFile(remote.knownHosts)
  await writeFile(remote.knownHosts,'')
  const probe=()=>run('testHost',{id:host.id,assistant:'codex'})
  await assert.rejects(probe(),{code:'host-key'})
  await restart()
  const failed = (await run('state')).hosts[0]
  assert.ok(failed.checkedAt >= host.checkedAt)
  assert.deepEqual(failed,{...host,connection:'host-key',checkedAt:failed.checkedAt})
  await writeFile(remote.knownHosts,keys)
  await probe()
  const restored = (await run('state')).hosts[0]
  assert.ok(restored.checkedAt >= failed.checkedAt)
  assert.deepEqual(restored,{...host,checkedAt:restored.checkedAt})
})

test('SPEC-03: following the same ACP model resets its prior explicit effort or rejects before prompting',async t=>{
  const {run,latest,add,remote,restart}=await fixture(t,['agy'])
  const {project}=await add('studio')
  const {id}=await run('create',{projectId:project.id})
  const model={id,assistant:'agy',model:'agy-one'}
  const high={...model,effort:'high'}
  const send=input=>run('send',{...input,text:'marker',nonce:randomUUID()})
  for (const input of [high,model,high]) {
    await run('select',input)
    await send(input)
    assert.equal((await latest(id)).status,'completed')
    await restart()
  }
  const receipts=await remote.studio.receipts()
  assert.deepEqual(receipts.map(r=>[r.turn,r.effort]),[[1,'high'],[2,'low'],[3,'high']])
  const file=join(project.path,(await readdir(project.path)).find(f=>f.startsWith('agy-')))
  await writeFile(file,JSON.stringify({...JSON.parse(await readFile(file,'utf8')),fixed:true}))
  await run('select',model)
  await assert.rejects(send(model),{code:'new-session'})
  await restart()
  assert.equal((await run('session',{id})).session.effort,'high')
  assert.deepEqual(await remote.studio.receipts(),receipts)
  t.diagnostic(`receipts ${JSON.stringify({scenario:'reset-effort',receipts})}`)
})

test('A5: a verified remote default differs from a failed query; stale choices cannot send', async t=>{
  const {run,remote,add}=await fixture(t,['agy'])
  const {project}=await add('studio')
  const {id}=await run('create',{projectId:project.id})
  const choice={id,assistant:'agy',model:'agy-one',effort:'high'}
  await run('select',choice)
  const catalog=()=>run('catalog',{projectId:project.id,assistant:'agy'})
  remote.studio.env.MODE='default'
  assert.deepEqual(await catalog(),{models:[]})
  await assert.rejects(run('send',{...choice,text:'marker',nonce:randomUUID()}),{code:'rejected'})
  await run('select',{id,assistant:'agy'})
  remote.studio.env.MODE='unknown'
  await assert.rejects(catalog(),{code:'unknown'})
  await assert.rejects(run('send',{id,assistant:'agy',text:'marker',nonce:randomUUID()}),{code:'unknown'})
  const receipts=await remote.studio.receipts()
  assert.deepEqual(receipts,[])
  assert.equal((await run('session',{id})).turns.length,0)
  t.diagnostic(`receipts ${JSON.stringify({scenario:'invalid-selection-and-query-failure',receipts})}`)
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

for (const text of ['drop','approve-drop']) test(`SPEC-03: reconcile only a matching remote terminal after ${text}, never replay`,async t=>{
  const {run,latest,add,remote,restart}=await fixture(t,['codex'])
  const {project}=await add('studio')
  const {id}=await run('create',{projectId:project.id})
  await run('select',{id,...selection})
  const {turnId}=await run('send',{id,...selection,text,nonce:randomUUID()})
  if (text==='approve-drop') {
    const turn=await latest(id,t=>t.approvals.length>0 || t.status!=='running')
    assert.equal(turn.approvals.length,1)
    await run('answer',{id,turnId,approvalId:turn.approvals[0].id,allow:true})
  }
  assert.equal((await latest(id)).status,'unknown')
  await restart()
  const folder=remote.studio.project
  const file=join(folder,(await readdir(folder)).find(f=>f.startsWith('codex-')))
  const history=JSON.parse(await readFile(file,'utf8'))
  const nativeTurnId=history.turns[0].id
  history.status.type='idle'
  history.turns[0]={id:randomUUID(),status:'interrupted'}
  await writeFile(file,JSON.stringify(history))
  await assert.rejects(run('resume',{id}),{code:'unknown'})
  history.turns[0].id=nativeTurnId
  await writeFile(file,JSON.stringify(history))
  await run('resume',{id})
  assert.equal((await latest(id)).status,'stopped')
  assert.equal((await run('session',{id})).session.readOnly,undefined)
  assert.equal(remote.studio.frames.filter(f=>f.kind==='turn/start').length,1)
  const receipts=await remote.studio.receipts()
  assert.deepEqual(receipts,[{marker:'studio',turn:1,...selection}])
  const decisions=remote.studio.frames.filter(f=>f.kind==='accept'||f.kind==='decline').map(f=>f.kind)
  assert.deepEqual(decisions,text==='approve-drop'?['accept']:[])
  if (text==='approve-drop') assert.equal(await readFile(join(folder,'approved'),'utf8'),'ok\n')
  t.diagnostic(`receipts ${JSON.stringify({scenario:decisions.length?'loss-after-approval':'loss',receipts,decisions})}`)
})
