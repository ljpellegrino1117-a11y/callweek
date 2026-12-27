import { randomUUID } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseLeg } from '../client/trades.ts'
import { buildApp } from '../server/app.ts'
import { googleReview } from '../server/google-review.ts'
import { createDatabase } from '../server/store.ts'
import type { Setup } from '../server/input.ts'
import type { Snapshot } from '../shared/types.ts'

const setup: Setup = {
  team: {
    name:'Harbor', anchor:'2030-03-18', zone:'America/New_York', handoff:'07:00',
    doctors:[{id:'a',name:'Ari',color:'teal'},{id:'b',name:'Bea',color:'blue'}]
  },
  review:[]
}
const firstMonday='2030-03-11'
const start=Date.parse('2030-03-11T11:00Z')
const now=()=>Date.parse('2030-03-24T12:00Z')
const origin='https://example.org'
const early={from:'a',to:'b',start:start-3600000,end:start}
const proposal={kind:'trade' as const,legs:[early],note:''}

test('first local handoff bounds the app, Google and calendar download without shifting the rotation',async t=>{
  const store=createDatabase(':memory:',setup,now())
  const config={
    installationId:store.installationId,clientId:'test',clientSecret:'test',refreshToken:'test',namespace:'team',
    accounts:{a:'a@example.org',b:'b@example.org'},calendars:{a:'aa@group.calendar.google.com',b:'bb@group.calendar.google.com'}
  }
  let firstPublished: number|undefined
  const {app,tick}=await buildApp({store,demo:false,origin,now,firstMonday,config,
    send:async (_config,_team,events)=>{ firstPublished=events[0].start }})
  t.after(async()=>{await app.close();store.close()})
  const headers={host:'example.org',cookie:'__Host-cw_team='+store.startSession('a',now())}
  const state:Snapshot=(await app.inject({url:'/api/state',headers})).json()
  assert.equal(state.spans[0].start,start)
  assert.equal(state.spans[0].doctor,'b')
  assert.equal(state.team.firstHandoff,start)
  assert.deepEqual(store.setup,setup)
  assert.deepEqual((await app.inject({url:'/api/state?month=2030-01',headers})).json().spans,[])
  await tick()
  assert.equal(firstPublished,start)
  const ics=(await app.inject({url:'/api/calendar/b.ics',headers})).body
  assert.equal(ics.match(/DTSTART;VALUE=DATE:(\d+)/)?.[1],'20300311')

  assert.throws(()=>parseLeg(state.team,{from:'a',to:'b',start:'2030-03-11T06:00',end:'2030-03-11T07:00'}),/first handoff/)
  for (const end of [start,start+60000]) {
    const leg={...early,end}
    assert.throws(()=>store.command('a',randomUUID(),{type:'propose',proposal:{...proposal,legs:[leg]}},now()),/first handoff/)
    const review=googleReview({id:'change',doctor:'a',after:leg,detectedAt:now()},state.team,state)
    assert.match(review.message ?? '',/first handoff/)
    assert.deepEqual(review.options,[])
  }
  store.command('a',randomUUID(),{type:'propose',proposal:{...proposal,legs:[{from:'b',to:'a',start,end:start+60000}]}},now())
})

test('invalid, future and conflicting schedule boundaries stop startup',async t=>{
  const store=createDatabase(':memory:',setup,now())
  const drafts=createDatabase(':memory:',{...setup,review:[{id:'old',title:'Trade',detail:'',draft:proposal}]},now())
  t.after(()=>{store.close();drafts.close()})
  for (const bad of ['', '2030-3-11','2030-02-30','2030-03-12','2030-03-25']) {
    assert.throws(()=>store.setFirstMonday(bad,now()),/CALLWEEK_FIRST_MONDAY/)
  }
  assert.throws(()=>store.setFirstMonday(firstMonday,start-1),/CALLWEEK_FIRST_MONDAY/)
  assert.throws(()=>drafts.setFirstMonday(firstMonday,now()),/CALLWEEK_FIRST_MONDAY/)
  store.command('a',randomUUID(),{type:'propose',proposal},now())
  assert.throws(()=>store.setFirstMonday(firstMonday,now()),/CALLWEEK_FIRST_MONDAY/)
  const id=store.current(now()).ledger.requests[0].id
  store.command('b',randomUUID(),{type:'approve',id},now())
  assert.throws(()=>store.setFirstMonday(firstMonday,now()),/CALLWEEK_FIRST_MONDAY/)
})
