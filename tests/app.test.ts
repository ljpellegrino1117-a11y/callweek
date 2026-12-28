import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app.ts'
import { demo } from '../server/demo.ts'
import { createDatabase } from '../server/store.ts'
import { makeVerifier } from '../server/password.ts'
import type { Setup } from '../server/input.ts'
import type { CalendarEvent, GoogleConfig } from '../server/google.ts'
import type { Leg, Proposal, Snapshot, Team } from '../shared/types.ts'

const host='call.example.org'
const origin='https://' + host
const start=Date.parse('2030-01-07T12:00Z')
const hour=3600_000
const team:Team={
  name:'Example Team', zone:'America/New_York', anchor:'2030-01-07', handoff:'07:00',
  doctors:[{id:'a',name:'First',color:'teal'},{id:'b',name:'Second',color:'blue'},{id:'c',name:'Third',color:'violet'}]
}
const mapping=(suffix:string)=>Object.fromEntries(team.doctors.map(d=>[d.id,d.id+suffix]))
const config:GoogleConfig={
  accounts:mapping('@example.org'),calendars:mapping('@group.calendar.google.com'),
  namespace:'dry-run',refreshToken:'sample',clientId:'example',clientSecret:'sample'
}
const leg:Leg={from:'a',to:'b',start,end:start+24*hour}
const draft:Proposal={kind:'trade',legs:[leg],note:'Check these hours'}
const review:Setup['review']=[{id:'first',title:'First day',detail:'Verify the start.',draft}]

async function fixture(t: TestContext, drafts:Setup['review']=[], rotation=team) {
  let time=start-hour/4
  const store=createDatabase(':memory:',{team:rotation,review:drafts},time)
  const writes:CalendarEvent[][]=[]
  const {app,tick}=await buildApp({store,origin,now:()=>time,demo:false,config:{...config,installationId:store.installationId},
    send:async (_config,_team,events)=>{writes.push(events)}})
  t.after(async ()=>{ await app.close(); store.close() })
  const passphrase = randomUUID()
  const hash=await makeVerifier(passphrase)
  const get=(url:string, cookie='')=>app.inject({url,headers:{host,cookie}})
  function member(actor:string) {
    const token=store.startSession(actor,time)
    const cookie='__Host-cw_team='+token
    const post=(url:string,payload:object,key:string=randomUUID())=>app.inject({
      url,method:'POST',headers:{host,origin,cookie,'x-callweek-actor':actor,'idempotency-key':key},payload
    })
    return {
      cookie, post,
      get:(url:string)=>get(url,cookie),
      state:async ():Promise<Snapshot>=>(await get('/api/state',cookie)).json(),
      act:(action:object,key?:string)=>post('/api/actions',action,key)
    }
  }
  for(const doctor of rotation.doctors) store.setPassword(doctor.id,hash)
  const login=(user:string,password:string=passphrase)=>app.inject({url:'/api/login',method:'POST',headers:{host,origin},payload:{user,password}})
  return {app,tick,writes,store,member,get,login,passphrase,advance:(n:number)=>{time=n}}
}

test('private reads require an individual session and do not list team members at sign-in',async t=>{
  const {app,login,get,member,passphrase,advance}=await fixture(t,review)
  assert.deepEqual((await get('/api/session')).json(),{demo:false,doctors:[]})
  for(const url of ['/api/state','/api/export','/account','/review','/api/review/first','/api/calendar/b.ics']) {
    const response=await get(url)
    assert.equal(response.statusCode,401)
    assert.doesNotMatch(response.body,/First|Example Team/)
    assert.match(response.headers['cache-control'] as string,/no-store/)
  }
  const outside=await login('fourth')
  assert.equal(outside.statusCode,401)
  assert.equal(outside.body,(await login('a','wrong')).body)
  const entry=await login('A')
  assert.equal(entry.statusCode,200)
  assert.match(String(entry.headers['set-cookie']),/Max-Age=2592000;.*HttpOnly; Secure; SameSite=Strict/)
  const cookie=entry.cookies[0].name+'='+entry.cookies[0].value
  assert.equal((await get('/api/state',cookie)).json().actor,'a')
  const headers={cookie,origin,host,'x-callweek-actor':'b','idempotency-key':randomUUID()}
  assert.equal((await app.inject({method:'POST',url:'/api/actions',headers,payload:{type:'propose',proposal:draft}})).statusCode,401)
  assert.equal((await app.inject({method:'POST',url:'/api/logout',headers:{...headers,origin:'https://other.example'},payload:{}})).statusCode,403)
  const first=member('a')
  const next=randomUUID()
  const changed=await first.post('/api/password',{current:passphrase,next})
  assert.equal(changed.statusCode,200)
  assert.equal((await get('/api/state',cookie)).statusCode,401)
  assert.equal((await login('a')).statusCode,401)
  assert.equal((await login('a',next)).statusCode,200)
  const day=24*hour
  const rolling=member('a')
  const idle=member('a')
  advance(start+12*hour)
  const early=await rolling.get('/api/export')
  assert.equal(early.statusCode,200)
  assert.equal(early.headers['set-cookie'],undefined)
  advance(start+16*day)
  const renewed=await rolling.get('/api/export')
  assert.equal(renewed.statusCode,200)
  assert.match(String(renewed.headers['set-cookie']),/Max-Age=2592000;.*HttpOnly; Secure; SameSite=Strict/)
  advance(start+30*day)
  assert.equal((await idle.get('/api/export')).statusCode,401)
  assert.equal((await rolling.get('/api/export')).statusCode,200)
  assert.equal((await rolling.post('/api/logout',{})).statusCode,200)
  assert.equal((await rolling.get('/api/export')).statusCode,401)
  const expiring=member('a')
  advance(start+46*day)
  const reset=await expiring.post('/api/password',{current:next,next:passphrase})
  assert.equal(reset.statusCode,200)
  assert.equal(Array.isArray(reset.headers['set-cookie']),false)
  assert.equal((await expiring.get('/api/export')).statusCode,401)
})

test('urgent coverage waits for both approvals, propagates once and credits at the exact end without a login',async t=>{
  const {member,store,writes,advance,tick}=await fixture(t)
  const a=member('a'),b=member('b'),c=member('c')
  await tick()
  const at=(events:CalendarEvent[],ms:number)=>events.find(e=>e.start<=ms && ms<e.end)?.doctor
  assert.equal(at(writes[0],start),'a')
  const submission={type:'propose',proposal:{...draft,urgent:true}}
  const key=randomUUID()
  assert.equal((await a.act(submission,key)).statusCode,200)
  await a.act(submission,key)
  advance(start+1000)
  await tick()
  const state=await b.state()
  assert.equal(state.requests.length,1)
  assert.equal(state.spans.find(s=>s.start===start)?.doctor,'a')
  const action={type:'approve',id:state.requests[0].id}
  assert.equal((await c.act(action)).statusCode,409)
  assert.equal(writes.length,1)
  const accept=randomUUID()
  const responses=await Promise.all([b.act(action,accept),b.act(action,accept)])
  assert.deepEqual(responses.map(r=>r.statusCode),[200,200])
  await tick()
  assert.equal(writes.length,2)
  assert.equal(at(writes[1],start-1),'c')
  assert.equal(at(writes[1],start),'b')
  assert.equal(at(writes[1],leg.end),'a')
  const state2=await c.state()
  assert.equal(state2.publication.status,'current')
  assert.equal(state2.requests[0].votes.length,2)
  assert.deepEqual(state2.credits,[])
  advance(leg.end-1)
  await tick()
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM credits').get()?.n,0)
  advance(leg.end)
  await tick()
  await tick()
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM credits').get()?.n,1)
  const exportData=await member('c').get('/api/export')
  assert.deepEqual(exportData.json().balances,[{debtor:'a',creditor:'b',minutes:1440}])
  assert.doesNotMatch(exportData.body,/verifier|refreshToken|password|clientSecret|session|@example\.org|@group\./)
  const file=await member('b').get('/api/calendar/b.ics')
  assert.match(file.body,/DTSTART;VALUE=DATE:20300107\r\nDTEND;VALUE=DATE:20300108/)
  assert.doesNotMatch(file.body,/Check these hours/)
})

test('all team members sign the same starting version, with no projection before release',async t=>{
  const {member,writes,tick}=await fixture(t,review)
  const a=member('a'), b=member('b'), c=member('c')
  await tick()
  assert.equal(writes.length,0)
  assert.match((await a.get('/review')).body,/Verify the start/)
  assert.deepEqual((await a.state()).startingDrafts,[{id:'first',title:'First day',legs:[leg]}])
  assert.equal((await a.get('/api/calendar/a.ics')).statusCode,409)
  assert.equal((await c.post('/api/review/sign',{version:0})).statusCode,409)
  const proposal=(await a.get('/api/review/first')).json().draft
  assert.deepEqual(proposal,{...draft,draftId:'first'})
  assert.equal((await c.act({type:'propose',proposal})).statusCode,409)
  assert.equal((await a.act({type:'propose',proposal})).statusCode,200)
  assert.deepEqual((await b.state()).startingDrafts,[])
  const id=(await b.state()).requests[0].id
  assert.equal((await b.act({type:'approve',id})).statusCode,200)
  await tick()
  assert.equal(writes.length,0)
  for(const person of [b,a,c]){
    assert.equal(writes.length,0)
    assert.equal((await person.post('/api/review/sign',{version:2})).statusCode,200)
  }
  await tick()
  assert.equal(writes.length,1)
  assert.equal((await a.state()).reviewAvailable,false)
  assert.equal((await c.get('/api/export')).json().signoffs.length,3)
  assert.equal((await b.get('/api/calendar/b.ics')).statusCode,200)
  assert.equal((await b.get('/api/review/first')).statusCode,404)
  await b.act({type:'propose',proposal:{kind:'cancel',targetId:id,legs:[],note:'Changed plans'}})
  await a.act({type:'approve',id:(await a.state()).requests[1].id})
  const exported=(await c.get('/api/export')).json()
  assert.equal(exported.initialRequests[0].status,'approved')
  assert.equal(exported.requests[0].status,'superseded')
  assert.match((await c.get('/review')).body,/Second covers First/)
})

test('an organizer can load prior agreements and publish immediately without waiting for signoffs',async t=>{
  const {store,member,writes,tick}=await fixture(t,review)
  const a=member('a'), b=member('b'), c=member('c')
  const now=start-hour/4
  const batch={installationId:store.installationId,organizer:'c',setup:{team,review},notes:{first:'Agreed by phone.'}}
  assert.equal((await c.act({type:'import',...batch})).statusCode,400)
  assert.equal((await a.act({type:'propose',proposal:{...draft,imported:true}})).statusCode,400)
  const version=store.importAgreements(batch,now)
  await tick()
  const state=await b.state()
  assert.equal(state.reviewAvailable,false)
  assert.equal(state.syncConfirmation,undefined)
  assert.equal(state.startingDrafts,undefined)
  assert.equal(state.spans.find(s=>s.start===start)?.doctor,'b')
  const [r]=state.requests
  assert.equal(r.status,'approved')
  assert.equal(r.imported,true)
  assert.equal(r.author,'c')
  assert.deepEqual(r.affected,['a','b'])
  assert.deepEqual(r.votes,[])
  assert.deepEqual(state.history.map(h=>[h.event,h.actor,h.at]),[['imported','c',now]])
  assert.equal((await b.get('/api/review/first')).statusCode,404)
  assert.equal((await b.act({type:'approve',id:r.id})).statusCode,409)
  assert.equal((await b.act({type:'propose',proposal:{...draft,draftId:'first'}})).statusCode,409)
  assert.equal((await a.post('/api/review/sign',{version})).statusCode,409)
  const page=(await a.get('/review')).body
  assert.match(page,/sync is live/i)
  assert.doesNotMatch(page,/Confirm for Google Calendar|draft|Verify the start|Confirm starting roster|Review and propose/i)
  const record=(await a.get('/api/export')).json()
  assert.equal(record.draft,false)
  assert.deepEqual(record.signoffs,[])
  assert.doesNotMatch(JSON.stringify(record),/Verify the start|Check these hours|@example\.org|@group\./)
  assert.equal(writes.length,1)
  assert.equal(writes[0].find(e=>e.start===start)?.doctor,'b')
  assert.equal((await b.get('/api/calendar/b.ics')).statusCode,200)
  const cancel={type:'propose',proposal:{kind:'cancel',targetId:r.id,legs:[],note:'Plans changed'}}
  assert.equal((await c.act(cancel)).statusCode,409)
  assert.equal((await a.act(cancel)).statusCode,200)
  const [original,request]=(await a.state()).requests
  assert.equal(original.status,'approved')
  assert.equal(request.status,'pending')
  assert.deepEqual(request.votes.map(v=>v.actor),['a'])
  assert.equal((await b.act({type:'approve',id:request.id})).statusCode,200)
  assert.equal((await c.state()).requests[0].status,'superseded')
  assert.equal((await c.state()).spans.find(s=>s.start===start)?.doctor,'a')
})

test('automatic credit refreshes the ledger without expiring signatures on the unchanged starting roster',async t=>{
  const {member,advance,tick}=await fixture(t,review)
  const a=member('a'),b=member('b')
  const proposal=(await a.get('/api/review/first')).json().draft
  await a.act({type:'propose',proposal})
  await b.act({type:'approve',id:(await b.state()).requests[0].id})
  assert.equal((await a.post('/api/review/sign',{version:2})).statusCode,200)
  advance(leg.end)
  await tick()
  const next=member('b')
  const state=await next.state()
  assert.equal(state.version,3)
  assert.equal(state.credits.length,1)
  assert.match((await next.get('/review')).body,/I reviewed the rotation, dates and decisions in version 2/)
  assert.match((await member('a').get('/review')).body,/You confirmed this version/)
  assert.equal((await next.post('/api/review/sign',{version:2})).statusCode,200)
  assert.equal((await member('c').post('/api/review/sign',{version:2})).statusCode,200)
  const record=(await next.get('/api/export')).json()
  assert.equal(record.release.version,2)
  assert.equal(record.signoffs.length,3)
})

test('an excluded draft records a reason and still needs roster sign-off, with no invented vote or credit',async t=>{
  const {member}=await fixture(t,review)
  const a=member('a'), b=member('b'), c=member('c')
  const proposal={draft:'first',version:0,reason:'Still on original rotation'}
  assert.equal((await c.post('/api/review/omit',proposal)).statusCode,409)
  assert.equal((await b.post('/api/review/omit',proposal)).statusCode,200)
  assert.equal((await a.post('/api/review/sign',{version:0})).statusCode,409)
  assert.match((await c.get('/review')).body,/Still on original rotation/)
  for (const person of [a,b,c]) assert.equal((await person.post('/api/review/sign',{version:1})).statusCode,200)
  const record=(await a.get('/api/export')).json()
  assert.equal(record.omissions[0].actor,'b')
  assert.equal(record.release.version,1)
  assert.deepEqual(record.requests,[])
  assert.deepEqual(record.credits,[])
})

test('separate installations keep their own doctors, session cookies, agreements and balances',async t=>{
  const one=await fixture(t)
  const two=await fixture(t,[],{...team,zone:'America/Chicago',doctors:team.doctors.slice().reverse()})
  const a=one.member('a')
  assert.equal((await two.get('/api/state',a.cookie)).statusCode,401)
  const b=two.member('b'), c=two.member('c')
  const different={...draft,legs:[{...leg,from:'c',start:start+hour,end:start+2*hour}]}
  await c.act({type:'propose',proposal:different})
  await b.act({type:'approve',id:(await b.state()).requests[0].id})
  for (const group of [one,two]) {
    group.advance(start+2*hour)
    await group.tick()
  }
  assert.equal((await a.state()).requests.length,0)
  assert.deepEqual((await a.state()).balances,[])
  assert.deepEqual((await c.state()).balances,[{debtor:'c',creditor:'b',minutes:60}])
})

test('closing the app drains an action-triggered publish before the store closes',async t=>{
  const store=createDatabase(':memory:',{team,review:[]},start)
  t.after(()=>store.close())
  let resume!:()=>void
  const gate=new Promise<void>(resolve=>{resume=resolve})
  let started=false
  const {app}=await buildApp({store,origin,now:()=>start,demo:false,
    config:{...config,installationId:store.installationId},send:async()=>{started=true;await gate}})
  const cookie='__Host-cw_team='+store.startSession('a',start)
  const action=await app.inject({url:'/api/actions',method:'POST',
    headers:{host,origin,cookie,'x-callweek-actor':'a','idempotency-key':randomUUID()},
    payload:{type:'propose',proposal:draft}})
  assert.equal(action.statusCode,200)
  assert.equal(started,true)
  let stopped=false
  const closing=app.close().then(()=>{stopped=true})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(stopped,false)
  resume()
  await closing
  assert.equal(stopped,true)
})

test('demo mode cannot accept Google publisher credentials',async t=>{
  const store=demo(start)
  t.after(()=>store.close())
  await assert.rejects(buildApp({store,demo:true,origin,config:{...config,installationId:store.installationId}}),/cannot publish/)
  const {app}=await buildApp({store,demo:true,origin,now:()=>start})
  t.after(()=>app.close())
  const result=await app.inject({url:'/api/session',headers:{host}})
  assert.equal(result.json().doctors.length,3)
  assert.equal(result.json().demo,true)
})
