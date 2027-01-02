import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Registry } from '../registry.js'
import { Nexus } from '../session.js'

function setup() {
  const data = {hosts:[], projects:[], sessions:[]}
  const calls = [], rows = [], pending = [], answers = [], revoke = []
  const host = {id:'studio',paths:{}}
  data.hosts.push(host,{id:'build',paths:{}})
  data.projects.push({id:'project',hostId:host.id,path:'/srv/api'},
    {id:'other',hostId:host.id,path:'/tmp/api'}, {id:'build',hostId:'build',path:'/srv/api'})
  const registry = {
    project: id => data.projects.find(p=>p.id===id), host: id => data.hosts.find(h=>h.id===id),
    verify: async id => ({host:registry.host(registry.project(id).hostId),project:registry.project(id)}),
    dispatch: async () => ({models:[{id:'a',efforts:['high']},{id:'b'}]}), dispose() {},
  }
  const connect = async ({emit}) => ({
    start: async ({nativeId,model}) => { calls.push(nativeId); return {nativeId:nativeId ?? randomUUID(),model} },
    turn: async ({text}) => {
      emit({type:'text',text:'initial'})
      if (text === 'drop') throw Error('secret=credentials')
      if (text === 'wait') {
        const deferred = Promise.withResolvers()
        pending.push(deferred)
        const answer = allow=>{answers.push(allow); deferred.resolve()}
        emit({type:'approval',text:'write',answer})
        revoke.push(()=>emit({type:'revoked',answer}))
        await deferred.promise
      }
      return {status:'completed'}
    }, close() {},
  })
  const nexus = new Nexus({data,registry,drivers:{codex:connect,claude:connect},save:()=>{},ssh:{aliases:async()=>[],dispose(){}},
    create: async ()=>{}, anchor:async (...args)=>rows.push(args)})
  const run = (op, input={}) => nexus.dispatch({op,...input})
  const choice = {assistant:'codex',model:'a',effort:'high'}
  const start = async () => {
    const {id} = await run('create',{projectId:'project'})
    await run('select',{id,...choice})
    return id
  }
  const send = (id,text,nonce=randomUUID()) => run('send',{id,text,nonce,...choice})
  return {run,start,send,rows,calls,pending,answers,data,nexus,revoke}
}

const settle = () => new Promise(resolve => setImmediate(resolve))
test('A12: reverting an executable edit cannot revive archived history, even across a restart',async()=>{
  const {run,start,send,data,calls,nexus}=setup()
  const id=await start()
  await send(id,'first');await settle()
  const lost=await start()
  await send(lost,'drop');await settle()
  const host={id:'studio',name:'Studio',target:'studio'}
  Object.assign(data.hosts[0],host)
  data.hosts[1].name='Build'
  nexus.registry=new Registry({data,save:nexus.save,drivers:{},canRemove:ids=>nexus.canRemove(ids),
    ssh:{canonical:async()=>'/srv/api'}})
  await run('saveHost',{...host,paths:{codex:'/new/codex'}})
  await run('saveHost',{...host,paths:{}})
  await assert.rejects(run('resume',{id:lost}),{code:'readonly'})
  assert.equal((await run('session',{id:lost})).turns[0].status,'unknown')
  // Older archives have only the human-readable reason.
  for (const readOnlyCode of ['history',undefined]) {
    if (!readOnlyCode) delete data.sessions[0].readOnlyCode
    const cold=new Nexus({...nexus,data:structuredClone(data)})
    await assert.rejects(cold.dispatch({op:'resume',id}),{code:'readonly'})
    const {session,turns}=await cold.dispatch({op:'session',id})
    assert.equal(session.readOnlyCode,'history')
    assert.equal(turns[0].text,'first')
  }
  await assert.rejects(send(id,'again'),{code:'readonly'})
  assert.deepEqual(calls,[undefined,undefined])
})

test('STD-3: a history check passes only native identity; only the next send applies model and effort',async()=>{
  const {run,start,send,nexus,rows}=setup()
  const id=await start()
  const starts=[],prompts=[]
  nexus.drivers.codex=async()=>({
    start:async args=>{starts.push(args);return {nativeId:'existing',model:args.model ?? 'b'}},
    turn:async({text})=>{prompts.push(text);return {status:'completed'}},close(){},
  })
  const first={id,assistant:'codex',model:'b'}
  await run('select',first)
  await run('send',{...first,text:'first',nonce:randomUUID()});await settle()
  await run('select',{id,assistant:'codex',model:'a',effort:'high'})
  await run('resume',{id})
  assert.deepEqual(starts.slice(1),[{nativeId:'existing'}])
  assert.deepEqual(prompts,['first'])
  assert.equal(rows.length,1)
  await send(id,'second');await settle()
  assert.deepEqual(starts[2],{nativeId:'existing',model:'a',effort:'high'})
  assert.deepEqual(prompts,['first','second'])
})

test('A11: failure to verify native history locks send until an explicit successful check',async()=>{
  for (const op of ['resume','send']) {
    const {run,start,send,calls,nexus}=setup()
    const id=await start()
    await send(id,'first');await settle()
    const driver=nexus.drivers.codex
    nexus.drivers.codex=async()=>({start:async()=>({nativeId:'unrelated'}),close(){}})
    await assert.rejects(op==='resume'?run('resume',{id}):send(id,'next'),{code:'history'})
    assert.equal((await run('session',{id})).session.readOnlyCode,'unverified')
    nexus.drivers.codex=driver
    await assert.rejects(send(id,'blocked'),{code:'readonly'})
    await run('resume',{id})
    assert.equal((await run('session',{id})).session.readOnly,undefined)
    assert.ok(calls[1])
    assert.deepEqual((await run('session',{id})).turns.map(t=>t.text),['first'])
  }
})

test('A11: incomplete persisted bindings never open a replacement thread for old messages',async()=>{
  for (const key of ['nativeId','executable']) {
    const {start,send,data,nexus,calls}=setup()
    const id=await start()
    await send(id,'first');await settle()
    delete data.sessions[0][key]
    const cold=new Nexus({...nexus,data:structuredClone(data)})
    const {session,turns}=await cold.dispatch({op:'session',id})
    assert.equal(session.readOnlyCode,'history')
    await assert.rejects(cold.dispatch({op:'resume',id}),{code:'readonly'})
    await assert.rejects(cold.dispatch({op:'send',...session,text:'retry',nonce:randomUUID()}),{code:'readonly'})
    assert.equal(turns[0].text,'first')
    assert.deepEqual(calls,[undefined])
  }
})

test('A11: a catalog outage is retryable, a timeout verifying the existing native session locks sends',async()=>{
  const {run,start,send,nexus}=setup()
  const id=await start()
  await send(id,'first');await settle()
  const catalog=nexus.registry.dispatch
  nexus.registry.dispatch=async()=>{throw Object.assign(Error(),{code:'unknown'})}
  await assert.rejects(send(id,'catalog unavailable'),{code:'unknown'})
  assert.equal((await run('session',{id})).session.readOnly,undefined)
  nexus.registry.dispatch=catalog
  nexus.drivers.codex=async()=>({start:async()=>{throw Object.assign(Error(),{code:'timeout'})},close(){}})
  await assert.rejects(send(id,'verify timeout'),{code:'timeout'})
  assert.equal((await run('session',{id})).session.readOnlyCode,'unverified')
})

test('A11: reconciliation only unlocks after the verified terminal is durably recorded',async()=>{
  const {run,start,send,nexus}=setup()
  const id=await start()
  let submits=0, checks=0
  nexus.drivers.codex=async()=>({
    start:async()=>({nativeId:'session'}),
    turn:async({onId})=>{submits++;onId('first');throw Error('lost')},
    inspect:async(session,turn)=>{checks++;assert.deepEqual([session,turn],['session','first']);return 'completed'},
    close(){},
  })
  await send(id,'first');await settle()
  nexus.save=()=>{throw Error('disk full')}
  await assert.rejects(run('resume',{id}),/disk full/)
  nexus.save=()=>{}
  assert.equal((await run('session',{id})).turns[0].status,'unknown')
  await assert.rejects(send(id,'next'),{code:'readonly'})
  await run('resume',{id})
  assert.equal((await run('session',{id})).turns[0].status,'completed')
  assert.deepEqual([submits,checks],[1,2])
})

test('R6: reopening a legacy directory refreshes recency only when session creation succeeds',async t=>{
  t.mock.timers.enable({apis:['Date'],now:3000})
  const {run,nexus}=setup()
  const recent=async()=> (await run('state')).projects.map(p=>p.lastUsedAt)
  assert.deepEqual(await recent(),[0,0,0])
  await run('create',{projectId:'other',deferChoice:true})
  assert.deepEqual(await recent(),[0,3000,0])
  t.mock.timers.tick(20)
  nexus.save=()=>{throw Error('disk full')}
  await assert.rejects(run('create',{projectId:'other',deferChoice:true}),/disk full/)
  assert.deepEqual(await recent(),[0,3000,0])
})

test('M3–4: deferred create verifies the project but does not probe even a legacy preference',async()=>{
  const {data,run,nexus}=setup()
  data.projects[0].lastChoice={assistant:'codex',model:'b'}
  const legacy=await run('create',{projectId:'project'})
  assert.equal((await run('session',legacy)).session.model,'b')
  const catalogs=[]
  nexus.registry.dispatch=async input=>{ catalogs.push(input);return {models:[{id:'b'}]} }
  const next=await run('create',{projectId:'project',deferChoice:true})
  assert.deepEqual(catalogs,[])
  assert.equal((await run('session',next)).session.assistant,undefined)
  nexus.registry.verify=async()=>{throw Object.assign(Error(),{code:'path'})}
  await assert.rejects(run('create',{projectId:'project',deferChoice:true}),{code:'path'})
})

test('M3–4: remember a verified selection per host, but recheck each directory and never substitute another choice',async()=>{
  const {data,run,start,nexus}=setup()
  let snapshot
  nexus.save=()=>{ snapshot=JSON.stringify(data) }
  const original=await start()
  const build=await run('create',{projectId:'build'})
  assert.equal((await run('session',build)).session.model,undefined)
  await run('select',{...build,assistant:'claude',model:'b'})
  Object.assign(data,JSON.parse(snapshot))
  const {hosts}=await run('state')
  assert.deepEqual(hosts.map(h=>h.lastChoice),[
    {assistant:'codex',model:'a',effort:'high'}, {assistant:'claude',model:'b'},
  ])
  const other=await run('create',{projectId:'other'})
  assert.equal((await run('session',other)).session.effort,'high')
  data.projects[1].lastChoice={assistant:'codex',model:'b'}
  nexus.registry.dispatch=async({projectId})=>({models:projectId==='other'?[{id:'b'}]:[{id:'a',efforts:['high']}]})
  const stale=await run('create',{projectId:'other'})
  assert.equal((await run('session',stale)).session.assistant,undefined)
  assert.equal((await run('session',{id:original})).session.model,'a')
  assert.equal((await run('state')).hosts[0].lastChoice.model,'a')
  await run('select',{...stale,assistant:'codex',model:'b'})
  assert.equal((await run('state')).hosts[0].lastChoice.effort,undefined)
  assert.equal((await run('session',{id:original})).session.effort,'high')
})

test('M3: a late selection in a different directory cannot overwrite a newer choice on the same host',async()=>{
  const {run,nexus}=setup()
  const first=await run('create',{projectId:'project'})
  const second=await run('create',{projectId:'other'})
  const wait=Promise.withResolvers()
  nexus.registry.dispatch=async({projectId})=>{
    if (projectId==='project') await wait.promise
    return {models:[{id:'a'},{id:'b'}]}
  }
  const late=run('select',{...first,assistant:'codex',model:'a'})
  await run('select',{...second,assistant:'claude',model:'b'})
  wait.resolve()
  await late
  assert.equal((await run('session',first)).session.model,'a')
  assert.equal((await run('state')).hosts[0].lastChoice.model,'b')
  nexus.save=()=>{ throw Error('disk full') }
  await assert.rejects(run('select',{...second,assistant:'codex',model:'a'}),/disk full/)
  assert.equal((await run('session',second)).session.model,'b')
  assert.equal((await run('state')).hosts[0].lastChoice.model,'b')
})

test('M1–5: manual entry is only for an unenumerated catalog; withdrawal blocks the prompt',async()=>{
  const {run,nexus,calls}=setup()
  const target=await run('create',{projectId:'project'})
  const request={...target,assistant:'claude',model:'retired'}
  nexus.registry.dispatch=async()=>({models:[],manual:true})
  await run('select',{...target,assistant:'claude'})
  await run('select',request)
  nexus.registry.dispatch=async()=>({models:[{id:'active'}],manual:true})
  await assert.rejects(run('select',request),{code:'rejected'})
  await assert.rejects(run('send',{...request,text:'no',nonce:randomUUID()}),{code:'rejected'})
  nexus.registry.dispatch=async()=>{throw Object.assign(Error(),{code:'timeout'})}
  await assert.rejects(run('select',{...target,assistant:'claude'}),{code:'timeout'})
  assert.deepEqual(calls,[])
})

test('STD-03: first-turn refusal restores the prior manual choice without overwriting a newer preference',async()=>{
  for (const phase of ['start','terminal','late']) {
    const {run,nexus,data}=setup()
    nexus.registry.dispatch=async()=>({models:[],manual:true})
    const initial=await run('create',{projectId:'project'})
    const a={assistant:'claude',model:'valid'}
    await run('select',{...initial,...a})
    await run('send',{...initial,...a,text:'first',nonce:randomUUID()});await settle()
    const target=await run('create',{projectId:'other',deferChoice:true})
    const b={...target,assistant:'claude',model:'unavailable'}
    await run('select',b)
    Object.assign(data,JSON.parse(JSON.stringify(data)))
    const refusal=Object.assign(Error(),{code:'rejected'})
    const terminal=Promise.withResolvers()
    nexus.drivers.claude=async()=>({
      start:async()=>{if (phase==='start') throw refusal;return {nativeId:'new'}},
      turn:()=>terminal.promise,close(){},
    })
    const sent=run('send',{...b,text:'draft',nonce:randomUUID()})
    if (phase==='start') await assert.rejects(sent,{code:'rejected'})
    else {
      await sent
      if (phase==='late') {
        nexus.registry.dispatch=async()=>({models:[{id:'newer'}]})
        await run('select',{...initial,assistant:'claude',model:'newer'})
      }
      terminal.reject(refusal);await settle()
    }
    const {session,turns}=await run('session',target)
    assert.equal(session.model,'valid')
    assert.equal((await run('state')).hosts[0].lastChoice.model,phase==='late'?'newer':'valid')
    assert.deepEqual(turns.map(t=>[t.model,t.status]),phase==='start'?[]:[['unavailable','failed']])
  }
})

test('M3: two first-turn rejections in either order cannot resurrect a rejected host preference',async()=>{
  for (const manual of [true,false]) for (const reverse of [true,false]) {
    const {run,nexus,data}=setup()
    nexus.registry.dispatch=async()=>manual ? {models:[],manual:true} : {models:['a','b','c'].map(id=>({id}))}
    const select=async model=>{
      const target={...await run('create',{projectId:'project',deferChoice:true}),assistant:'claude',model}
      await run('select',target)
      return target
    }
    const submit=target=>run('send',{...target,text:'draft',nonce:randomUUID()})
    await submit(await select('a'));await settle()
    const pending=[await select('b'),await select('c')]
    nexus.drivers.claude=async()=>({start:async()=>{throw Object.assign(Error(),{code:'rejected'})},close(){}})
    if (reverse) pending.reverse()
    for (const target of pending) {
      await assert.rejects(submit(target),{code:'rejected'})
      Object.assign(data,JSON.parse(JSON.stringify(data)))
    }
    assert.equal((await run('state')).hosts[0].lastChoice.model,'a')
    const next=await run('create',{projectId:'other'})
    assert.equal((await run('session',next)).session.model,'a')
  }
})

test('M3: preserve a verified first choice during manual edits, remember a successful explicit retry',async()=>{
  for (const listed of [true,false]) {
    const {run,nexus}=setup()
    const target=await run('create',{projectId:'project',deferChoice:true})
    if (listed) await run('select',{...target,assistant:'codex',model:'a'})
    const request={...target,assistant:'claude',model:'manual'}
    nexus.registry.dispatch=async()=>({models:[],manual:true})
    const prior=async()=>(await run('state')).hosts[0].lastChoice?.model
    await run('select',request)
    assert.equal(await prior(),listed?'a':undefined)
    const driver=nexus.drivers.claude
    nexus.drivers.claude=async()=>({start:async()=>{throw Object.assign(Error(),{code:'rejected'})},close(){}})
    const submit=()=>run('send',{...request,text:'manual retry',nonce:randomUUID()})
    await assert.rejects(submit(),{code:'rejected'})
    assert.equal(await prior(),listed?'a':undefined)
    if (!listed) {
      nexus.drivers.claude=driver
      await submit();await settle()
      assert.equal(await prior(),'manual')
    }
  }
})

test('M6: terminal refusal keeps the submitted assistant until a confirmed fork',async()=>{
  const {run,start,send,nexus,calls}=setup()
  await start()
  const {id}=await run('create',{projectId:'other',deferChoice:true})
  const b={id,assistant:'claude',model:'b'}
  await run('select',b)
  nexus.drivers.claude=async()=>({
    start:async()=>({nativeId:'refused'}),
    turn:async()=>{throw Object.assign(Error(),{code:'rejected'})},close(){},
  })
  await run('send',{...b,text:'draft',nonce:randomUUID()});await settle()
  assert.equal((await run('state')).hosts[0].lastChoice.assistant,'codex')
  assert.equal((await run('session',{id})).session.assistant,'claude')
  await assert.rejects(send(id,'wrong assistant'),{code:'stale'})
  const change={id,assistant:'codex',model:'a',effort:'high'}
  await assert.rejects(run('select',change),{code:'confirm'})
  const next=await run('select',{...change,confirm:true})
  assert.notEqual(next.id,id)
  await send(next.id,'deliberate');await settle()
  assert.deepEqual(calls,[undefined])
  assert.deepEqual((await run('session',{id})).turns.map(t=>[t.assistant,t.text,t.status]),[['claude','draft','failed']])
  assert.deepEqual((await run('session',next)).turns.map(t=>t.text),['deliberate'])
})

test('STD-03: unknown first-turn outcome retains the submitted binding, not the rollback candidate',async()=>{
  const {run,start,calls}=setup()
  await start()
  const target=await run('create',{projectId:'other',deferChoice:true})
  const b={...target,assistant:'claude',model:'b'}
  await run('select',b)
  await run('send',{...b,text:'drop',nonce:randomUUID()});await settle()
  const {session,turns}=await run('session',target)
  assert.equal(session.assistant,'claude')
  assert.equal(session.readOnlyCode,'unknown')
  assert.equal(turns[0].status,'unknown')
  await assert.rejects(run('resume',target),{code:'unknown'})
  assert.deepEqual(calls,[undefined])
})

test('M6: a terminal rejection rolls back only its own preference, even after a newer select in another session',async()=>{
  for (const newer of [false,true]) {
    const {run,start,send,nexus}=setup()
    const id=await start()
    await send(id,'first');await settle()
    const changed={id,assistant:'codex',model:'b'}
    await run('select',changed)
    const terminal=Promise.withResolvers()
    nexus.drivers.codex=async()=>({
      start:async({nativeId})=>({nativeId,model:'b'}),
      turn:()=>terminal.promise,close(){},
    })
    await run('send',{...changed,text:'second',nonce:randomUUID()})
    if (newer) {
      const other=await run('create',{projectId:'other',deferChoice:true})
      await run('select',{...other,assistant:'codex',model:'b'})
    }
    terminal.reject(Object.assign(Error(),{code:'rejected'}));await settle()
    const {session,turns}=await run('session',{id})
    assert.equal(session.model,'a')
    assert.equal(session.effort,'high')
    assert.equal(turns[0].model,'a')
    assert.equal(turns[1].status,'failed')
    assert.equal((await run('state')).hosts[0].lastChoice.model,newer?'b':'a')
  }
})

test('A3/A5: command anchors belong to the session; native ID resumes without replay', async () => {
  const {start,send,run,calls,rows} = setup()
  const id = await start()
  const first = await send(id,'first')
  await settle()
  await send(id,'second')
  await settle()
  assert.equal(calls[0], undefined)
  assert.ok(calls[1])
  assert.deepEqual(rows[0],[id,first.turnId])
  const {turns} = await run('session',{id})
  assert.deepEqual(turns.map(t=>t.text), ['first','second'])
  assert.equal(turns[1].events[0].text, 'initial')
  assert.equal(turns[1].status,'completed')
})

test('A11: stop revokes pending permission; disconnect before terminal stays unknown and cannot replay',async t=>{
  const {start,send,run,nexus,answers}=setup()
  t.after(()=>nexus.dispose())
  const id=await start()
  const drop=Promise.withResolvers()
  let opens=0
  nexus.drivers.codex=async({emit})=>{
    opens++
    return {
      start:async()=>({nativeId:'one'}),
      turn:()=>{
        emit({type:'approval',text:'write',answer:allowed=>answers.push(allowed)})
        return drop.promise
      },
      interrupt:async()=>{},close(){},
    }
  }
  const {turnId}=await send(id,'wait')
  const latest=async()=>(await run('session',{id})).turns.at(-1)
  const approvalId=(await latest()).approvals[0].id
  await run('stop',{id,turnId})
  assert.equal((await latest()).stopping,true)
  assert.equal((await latest()).status,'running')
  assert.deepEqual((await latest()).approvals,[])
  await assert.rejects(run('answer',{id,turnId,approvalId,allow:true}),{code:'stale'})
  drop.reject(Error('disconnect'));await settle()
  assert.equal((await latest()).status,'unknown')
  await assert.rejects(run('resume',{id}),{code:'unknown'})
  assert.equal(opens,1)
  assert.deepEqual(answers,[])
})

test('A11: a late connection after disposal is closed without starting a native session',async()=>{
  const {start,send,nexus}=setup()
  const id=await start()
  const opening=Promise.withResolvers(), connected=Promise.withResolvers(), calls=[]
  nexus.drivers.codex=()=>{opening.resolve();return connected.promise}
  const outcome=assert.rejects(send(id,'first'),{name:'AbortError'})
  await opening.promise
  nexus.dispose()
  connected.resolve({start:()=>calls.push('start'),close:()=>calls.push('close')})
  await outcome
  assert.deepEqual(calls,['close'])
})

test('A11: a confirmed failure is terminal; an unrecognized result is not',async()=>{
  for (const status of ['failed','unexpected']) {
    const {start,send,nexus,run}=setup()
    const id=await start()
    nexus.drivers.codex=async()=>({start:async()=>({nativeId:'one'}),turn:async()=>({status}),close(){}})
    await send(id,'first');await settle()
    const {session,turns}=await run('session',{id})
    assert.equal(turns[0].status,status==='failed'?'failed':'unknown')
    assert.equal(!!session.readOnly,status!=='failed')
  }
})

test('A6: per-turn capabilities, no stale, cross-session or double answers',async()=>{
  const {start,send,run,answers} = setup()
  const [a,b] = [await start(),await start()]
  const [x,y] = await Promise.all([send(a,'wait'),send(b,'wait')])
  const approval = async id => (await run('session',{id})).turns[0].approvals[0].id
  const left = {id:a,...x,approvalId:await approval(a),allow:true}
  const right = {id:b,...y,approvalId:await approval(b),allow:false}
  await assert.rejects(run('answer',{...right,approvalId:left.approvalId}),{code:'stale'})
  await assert.rejects(run('select',{id:a,assistant:'claude'}),{code:'busy'})
  await Promise.all([run('answer',left),run('answer',right)])
  await assert.rejects(run('answer',left),{code:'stale'})
  assert.deepEqual(answers,[true,false])
})

test('A7: network loss after submit leaves partial text read-only and no replay',async()=>{
  const {start,send,run,calls} = setup()
  const id = await start()
  await send(id,'drop')
  await settle()
  const state = await run('session',{id})
  assert.equal(state.turns[0].status,'unknown')
  assert.equal(state.turns[0].events[0].text,'initial')
  assert.ok(!JSON.stringify(state).includes('credentials'))
  await assert.rejects(send(id,'retry'),{code:'readonly'})
  await assert.rejects(run('resume',{id}),{code:'unknown'})
  assert.equal(calls.length,1) // no native turn identifier: never start a replacement or replay
  assert.equal((await run('session',{id})).turns.length,1)
})

test('A6: a withdrawn permission cannot be answered even before the next status refresh',async()=>{
  const {run,start,send,revoke,pending,answers}=setup()
  const id=await start()
  const {turnId}=await send(id,'wait')
  const approvalId=(await run('session',{id})).turns[0].approvals[0].id
  revoke[0]()
  await assert.rejects(run('answer',{id,turnId,approvalId,allow:true}),{code:'stale'})
  assert.deepEqual(answers,[])
  pending[0].resolve()
})

test('A4/A5: reject stale targets and duplicates, require confirmation and fork without history', async()=>{
  const {start,send,run} = setup()
  const id=await start(), nonce=randomUUID()
  await assert.rejects(run('select',{id,assistant:'codex',model:'b',effort:'high'}),{code:'rejected'})
  await send(id,'initial',nonce)
  await settle()
  await assert.rejects(send(id,'duplicate',nonce),{code:'duplicate'})
  const change = {id,assistant:'claude',model:'a'}
  await assert.rejects(run('select',change),{code:'confirm'})
  const fresh = await run('select',{...change,confirm:true})
  assert.notEqual(fresh.id,id)
  assert.equal((await run('session',fresh)).turns.length,0)
  assert.equal((await run('session',{id})).session.assistant,'codex')
})

test('A5: a failed host anchor cannot transfer a Codex ID to the next assistant',async()=>{
  const {nexus,start,send,run,calls}=setup()
  const id=await start()
  nexus.anchor=async()=>{throw Error('unavailable')}
  await assert.rejects(send(id,'not sent'))
  nexus.anchor=async()=>{}
  const selected={id,assistant:'claude',model:'b'}
  await run('select',selected)
  await run('send',{...selected,text:'first',nonce:randomUUID()})
  assert.deepEqual(calls,[undefined,undefined])
})

test('A7: failed durable intent does not dispatch a prompt or leave a running session',async()=>{
  const {nexus,start,send,run,data}=setup()
  const id=await start()
  nexus.save=()=>{if(data.sessions[0].turns.length) throw Error('disk full')}
  await assert.rejects(send(id,'not sent'))
  assert.equal((await run('session',{id})).turns.length,0)
})

test('STD-05: reconciliation commits the requested choice for rollback and M5 only on success',async()=>{
  for (const status of ['completed','stopped','failed']) {
    const {run,start,send,nexus,data}=setup()
    const project=nexus.registry.project('project')
    nexus.registry.project=()=>project
    const id=await start()
    await send(id,'first');await settle()
    const input={id,assistant:'codex',model:'b'}
    await run('select',input)
    nexus.drivers.codex=async()=>({
      start:async({nativeId})=>({nativeId,model:'b',effort:'remote-default'}),
      turn:async({onId})=>{onId('second');throw Error('drop')},
      inspect:async(_,turn)=>{assert.equal(turn,'second');return status},close(){},
    })
    await run('send',{...input,text:'second',nonce:randomUUID()});await settle()
    data.sessions=JSON.parse(JSON.stringify(data.sessions))
    await run('resume',{id})
    const next=await run('create',{projectId:'project'})
    await run('select',{id,assistant:'codex',model:'a'})
    nexus.registry.dispatch=async()=>({models:[]})
    await assert.rejects(run('send',{id,assistant:'codex',model:'a',text:'third',nonce:randomUUID()}),{code:'rejected'})
    for (const target of [next,{id}]) {
      const {session}=await run('session',target)
      assert.equal(session.model,status==='failed'?'a':'b')
      assert.equal(session.effort,status==='failed'?'high':undefined)
    }
  }
})

test('STD-03: cold rollback clears absent effort; M5: withdrawn model is not reused',async()=>{
  const {run,start,nexus,data}=setup()
  const id=await start()
  const input={id,assistant:'codex',model:'b'}
  await run('select',input)
  await run('send',{...input,text:'x',nonce:randomUUID()});await settle()
  data.sessions=JSON.parse(JSON.stringify(data.sessions))
  const changed={id,assistant:'codex',model:'a',effort:'high'}
  await run('select',changed)
  nexus.registry.dispatch=async()=>({models:[{id:'c'}]})
  await assert.rejects(run('send',{...changed,text:'y',nonce:randomUUID()}),{code:'rejected'})
  const {session}=await run('session',{id})
  assert.equal(session.model,'b')
  assert.equal(session.effort,undefined)
  nexus.registry.project=()=>({lastChoice:{assistant:'codex',model:'b'},id:'project',hostId:'studio',path:'/srv/api'})
  nexus.registry.verify=async()=>({host:{id:'studio'},project:nexus.registry.project()})
  const next=await run('create',{projectId:'project'})
  assert.equal((await run('session',next)).session.assistant,undefined)
})
