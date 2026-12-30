import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mount } from '../index.js'

test('A9: owner route needs JSON and explicit intent, guard excludes local sessions, teardown closes SSH', async t => {
  const directory = await mkdtemp(join(tmpdir(),'nexus-home-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  let route, guard, closed = false
  const effects = []
  const ctx = {connection:{fetch:{register:r=>{route=r}}},workspaceRegistry:{registerSessionGuard:g=>{guard=g}},
    effect:f=>effects.push(f()), commands:{register(){}}, on(){} }
  mount(ctx,directory,{aliases:async()=>[],dispose:()=>{closed=true}})
  const post = (headers,body) => route.fetch(new Request('http://localhost/api/nexus',{method:'POST',headers,body}))
  const headers = {'content-type':'application/json','x-nexus':'1'}
  assert.equal((await post({},'{}')).status,403)
  assert.equal((await post(headers,'{')).status,400)
  assert.equal((await post(headers,'{"op":"state"}')).status,200)
  assert.equal(guard('session-123'),false)
  assert.equal(guard('nexus-11111111-1111-4111-9111-111111111111'),true)
  for (const dispose of effects.reverse()) await dispose?.()
  assert.equal(closed,true)
})
