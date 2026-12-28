import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app.ts'
import { apply, emptyLedger } from '../server/domain.ts'
import { googleReview } from '../server/google-review.ts'
import { collectGoogleChanges } from '../server/google/inbox.ts'
import { calendarEvents } from '../server/google.ts'
import { createDatabase } from '../server/store.ts'
import type { Setup } from '../server/input.ts'
import type { GoogleChange } from '../shared/google.ts'
import type { Snapshot, Team } from '../shared/types.ts'

const team: Team={
  name:'Sample',anchor:'2031-02-03',zone:'America/Chicago',handoff:'07:00',
  doctors:[{id:'a',name:'Ari',color:'blue'},{id:'b',name:'Bea',color:'teal'},{id:'c',name:'Cal',color:'violet'}]
}
const start=Date.parse('2031-02-03T13:00Z'), day=86400_000, week=day*7
const host='example.org', origin='https://'+host
const leg={from:'a',to:'b',start,end:start+day}
const review: Setup['review']=[{id:'first',title:'Existing',detail:'Prior agreement.',draft:{kind:'trade',legs:[leg],note:''}}]
const change: GoogleChange={id:randomUUID(),doctor:'b',after:{start,end:start+day},detectedAt:start-day}

async function fixture(t:TestContext, drafts:Setup['review']=[]) {
  const now=()=>start-day
  const store=createDatabase(':memory:',{team,review:drafts},now())
  const {app}=await buildApp({store,origin,demo:false,now})
  t.after(async()=>{await app.close();store.close()})
  const events=calendarEvents(team,[{doctor:'a',start,end:start+week}])
  const target={doctor:'b',id:'test-calendar',namespace:'group',path:'example'}
  await collectGoogleChanges({db:store.db,now},async()=>({items:[{
    summary:'On call',id:'new-event',status:'confirmed',organizer:{self:true},
    start:{date:'2031-02-03'},end:{date:'2031-02-04'}
  }]}),team,target,[],events)
  function member(actor:string) {
    const headers={host,origin,cookie:'__Host-cw_team='+store.startSession(actor,now()),'x-callweek-actor':actor}
    const get=async (url:string)=>(await app.inject({url,headers})).json()
    return {
      state:async():Promise<Snapshot>=>get('/api/state'),
      report:()=>get('/api/export'),
      act:async(payload:object,key:string=randomUUID())=>(await app.inject({
        url:'/api/actions',method:'POST',headers:{...headers,'idempotency-key':key},payload
      })).statusCode
    }
  }
  return {store,app,a:member('a'),b:member('b')}
}

test('only the calendar doctor can submit the exact change, once, for normal approval',async t=>{
  const {a,b,app}=await fixture(t)
  const before=await b.state()
  const edit=before.googleChanges![0]
  assert.deepEqual(edit.review?.options[0].proposal.legs,[leg])
  assert.equal((await a.state()).googleChanges![0].review,undefined)
  for (const url of ['/api/state','/api/export']) assert.equal((await app.inject({url,headers:{host}})).statusCode,401)
  const command={type:'requestGoogle',id:edit.id,version:before.version}
  assert.equal(await a.act(command),409)
  assert.equal(await b.act({...command,version:1}),409)
  assert.equal(await b.act({...command,cover:'a'}),409)
  assert.equal(await b.act({...command,proposal:review[0].draft}),400)
  assert.equal(await b.act({...command,actor:'a'}),400)
  const key=randomUUID()
  assert.equal(await b.act(command,key),200)
  assert.equal(await b.act(command,key),200)
  assert.equal(await b.act({...command,version:1}),409)
  const pending=await a.state()
  assert.equal(pending.requests.length,1)
  const request=pending.requests[0]
  assert.deepEqual(request.legs,[leg])
  assert.deepEqual(request.votes,[{actor:'b',at:start-day,decision:'approve'}])
  assert.equal(request.status,'pending')
  assert.equal(pending.spans.find(s=>s.start===start)?.doctor,'a')
  assert.deepEqual(pending.googleChanges![0].resolution,{actor:'b',at:start-day,requestId:request.id})
  assert.equal(await a.act({type:'approve',id:request.id}),200)
  assert.equal((await a.state()).spans.find(s=>s.start===start)?.doctor,'b')
  const report=await b.report()
  assert.equal(report.googleChanges[0].resolution.requestId,request.id)
  assert.doesNotMatch(JSON.stringify(report),/test-calendar|new-event/)
})

test('dismissal is recorded and cannot create a trade or erase a prior choice',async t=>{
  const {store,a,b}=await fixture(t)
  const id=store.googleChanges()[0].id
  const keep={type:'dismissGoogle',id}
  assert.equal(await a.act(keep),409)
  assert.equal(await b.act({...keep,requestId:randomUUID()}),400)
  assert.equal(await b.act(keep),200)
  assert.equal(await b.act(keep),409)
  assert.equal(await b.act({type:'requestGoogle',id,version:1}),409)
  const state=await b.state()
  assert.deepEqual(state.googleChanges![0].resolution,{actor:'b',at:start-day})
  assert.deepEqual(state.requests,[])
  assert.deepEqual(state.credits,[])
})

test('draft rosters block Google edits before consent, and imported agreements stay closed while unlocking sync',async t=>{
  const {store,b}=await fixture(t,review)
  const id=store.db.prepare('SELECT id FROM google_changes').get()!.id
  assert.deepEqual((await b.state()).googleChanges,[])
  assert.deepEqual((await b.report()).googleChanges,[])
  assert.equal(await b.act({type:'dismissGoogle',id}),409)
  assert.equal(await b.act({type:'requestGoogle',id,version:0}),409)
  store.importAgreements({installationId:store.installationId,setup:store.setup,organizer:'a',notes:{first:'Prior agreement'}},start-day)
  assert.equal((await b.state()).googleChanges?.length,1)
  assert.equal((await b.report()).googleChanges.length,1)
  const trade=store.current(start-day).ledger.requests[0]
  const cancel={type:'propose' as const,proposal:{kind:'cancel' as const,legs:[],note:'',targetId:trade.id}}
  store.command('a','remove',cancel,start-day)
  store.command('b','agree',{type:'approve',id:store.current(start-day).ledger.requests[1].id},start-day)
  assert.equal(await b.act({type:'propose',proposal:{...review[0].draft,draftId:'first'}}),409)
})

test('moving a week preserves exact clock times, dates and handoff boundaries',()=>{
  const before={start:start+week,end:start+2*week}
  const after={start:start+week+day/2,end:start+2*week+day/2}
  const move=googleReview({...change,before,after},team,emptyLedger())
  assert.deepEqual(move.options.map(o=>o.cover),['a','c'])
  assert.deepEqual(move.options[0].proposal.legs,[
    {from:'b',to:'a',start:before.start,end:after.start},
    {from:'c',to:'b',start:before.end,end:after.end}
  ])
  const deleted=googleReview({...change,before,after:undefined},team,emptyLedger())
  assert.deepEqual(deleted.options[1].proposal.legs,[{from:'b',to:'c',...before}])
  const extending=googleReview({...change,before,after:{...after,start:before.start}},team,emptyLedger())
  assert.deepEqual(extending.options[0].proposal.legs,[{from:'c',to:'b',start:before.end,end:after.end}])
  const crossing=googleReview({...change,doctor:'c',after:{start,end:start+week+day}},team,emptyLedger())
  assert.deepEqual(crossing.options[0].proposal.legs,[
    {from:'a',to:'c',start,end:start+week},{from:'b',to:'c',start:start+week,end:start+week+day}
  ])
})

test('a moved week needs review when a later Wednesday trade changed its shared hours',()=>{
  const ledger=emptyLedger()
  const before={start:start+week,end:start+2*week}
  const after={start:before.start+day,end:before.end+day}
  const wednesday={from:'b',to:'a',start:before.start+2*day,end:before.start+3*day}
  apply(team,ledger,'b',{type:'propose',proposal:{kind:'trade',legs:[wednesday],note:''}},start-day)
  const id=ledger.requests[0].id
  apply(team,ledger,'a',{type:'approve',id},start-day)
  const move=googleReview({...change,before,after},team,ledger)
  assert.deepEqual(move.conflicts,[id])
  assert.deepEqual(move.options,[])
  assert.match(move.message!,/schedule changed/)
})

test('correcting one leg keeps the return, and unrelated doctors cannot replace that trade',()=>{
  const ledger=emptyLedger()
  const back={from:'b',to:'a',start:start+week,end:start+week+day}
  apply(team,ledger,'a',{type:'propose',proposal:{kind:'trade',legs:[leg,back],note:''}},start-day)
  const id=ledger.requests[0].id
  apply(team,ledger,'b',{type:'approve',id},start-day)
  const cut={start,end:start+day/2}
  const choice=googleReview({...change,before:change.after,after:cut},team,ledger).options[0]
  assert.equal(choice.cover,'a')
  assert.equal(choice.proposal.kind,'correction')
  assert.equal(choice.proposal.targetId,id)
  assert.deepEqual(choice.proposal.legs,[{...leg,end:cut.end},back])
  const conflict=googleReview({...change,doctor:'c'},team,ledger)
  assert.deepEqual(conflict.conflicts,[id])
  assert.deepEqual(conflict.options,[])
  assert.deepEqual(googleReview(change,team,ledger).options,[])
})
