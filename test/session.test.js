import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Nexus } from '../session.js'

function setup() {
  const data = {hosts:[], projects:[], sessions:[]}
  const calls = [], rows = [], pending = [], answers = [], revoke = []
  const host = {id:'studio',paths:{}}
  const registry = {
    project: id => ({id,hostId:host.id,path:'/srv/api'}), host: () => host,
    verify: async id => ({host,project:registry.project(id)}),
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
  const nexus = new Nexus({data,registry,drivers:{codex:connect,claude:connect},save:()=>{},ssh:{dispose(){}},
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
