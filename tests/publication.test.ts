import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { googleConfig, publisher } from '../server/publication.ts'
import { authorize } from '../server/authorize.ts'
import { createDatabase } from '../server/store.ts'
import type { GoogleConfig } from '../server/google.ts'

const setup={
  team:{name:'Test Team',zone:'America/New_York',anchor:'2030-01-07',handoff:'07:00',
    doctors:[{id:'a',name:'Ada',color:'blue' as const},{id:'b',name:'Beau',color:'teal' as const}]},
  review:[]
}
const config:GoogleConfig={
  clientId:'fake',clientSecret:'fake',refreshToken:'fake',namespace:'demo-only',
  calendars:{a:'a@group.calendar.google.com',b:'b@group.calendar.google.com'},
  accounts:{a:'a@example.org',b:'b@example.org'}
}
const start=Date.parse('2030-01-07T12:00Z')

test('credentials for one installation cannot publish or renew on another with the same doctor IDs',async t=>{
  const first=createDatabase(':memory:',setup,start)
  const second=createDatabase(':memory:',{
    ...setup,team:{...setup.team,doctors:setup.team.doctors.map(d=>({...d,name:'Other '+d.name}))}
  },start)
  const dir=mkdtempSync(join(tmpdir(),'callweek-consent-'))
  t.after(()=>{first.close();second.close();rmSync(dir,{recursive:true,force:true})})
  const path=join(dir,'calendar.json')
  const {refreshToken,...input}=config
  writeFileSync(path,JSON.stringify(input),{mode:0o600})
  await authorize(path,first,async()=>refreshToken)
  const authorized=googleConfig(path)
  assert.equal(authorized.installationId,first.installationId)
  assert.notEqual(first.installationId,second.installationId)
  let calls=0
  const send=async()=>{calls++}
  assert.throws(()=>publisher({store:second,demo:false,config:authorized,now:()=>start,send}),/different installation/)
  assert.equal(calls,0)
  const contents=readFileSync(path,'utf8')
  await assert.rejects(authorize(path,second,async()=>{calls++;return 'sample'}),/different installation/)
  assert.equal(calls,0)
  await assert.rejects(authorize(path,first,async()=>{throw new Error('Canceled')}),/Canceled/)
  await assert.rejects(authorize(path,first,async()=>undefined),/save authorization/)
  assert.equal(readFileSync(path,'utf8'),contents)
  await authorize(path,first,async()=>'replacement')
  assert.deepEqual(googleConfig(path),{...authorized,refreshToken:'replacement'})
  const pub=publisher({store:first,demo:false,config:googleConfig(path),now:()=>start,send})
  assert.deepEqual(pub.status().calendars,[])
  await pub.refresh()
  assert.equal(calls,1)
  assert.equal(pub.status().calendars.length,2)
  writeFileSync(path,JSON.stringify({...input,accounts:{a:'a@example.org',c:'c@example.org'}}))
  await assert.rejects(authorize(path,first,async()=>{calls++;return 'sample'}),/doctor IDs/)
  assert.equal(calls,1)
})

test('a second approval during a slow publish immediately follows the first run without concurrent writes',async t=>{
  const store=createDatabase(':memory:',setup,start)
  t.after(()=>store.close())
  const calls:string[]=[]
  let release!:()=>void
  const gate=new Promise<void>(res=>{release=res})
  const pub=publisher({store,demo:false,config:{...config,installationId:store.installationId},now:()=>start,send:async(_c,_team,events)=>{
    const entry=events.find(e=>e.start<=start && e.end>start)!
    calls.push(entry.doctor)
    if(calls.length===1) await gate
  }})
  const first=pub.refresh()
  assert.equal(pub.status().status,'queued')
  store.command('a','propose',{type:'propose',proposal:{kind:'trade',note:'',
    legs:[{start,end:start+3600_000,from:'a',to:'b'}]}},start)
  const id=store.current(start).ledger.requests[0].id
  store.command('b','accept',{type:'approve',id},start)
  const second=pub.refresh()
  assert.deepEqual(calls,['a'])
  release()
  await Promise.all([first,second])
  assert.deepEqual(calls,['a','b'])
  assert.equal(pub.status().status,'current')
  await pub.refresh()
  assert.deepEqual(calls,['a','b'])
})

test('failed transfers are visible, respect the backoff and retry the full projection',async t=>{
  const store=createDatabase(':memory:',setup,start)
  t.after(()=>store.close())
  let now=start
  let attempts=0
  const pub=publisher({store,demo:false,config:{...config,installationId:store.installationId},now:()=>now,send:async()=>{
    if (++attempts===2) throw new Error('Offline')
  }})
  await pub.refresh()
  now+=3600_000
  await pub.refresh()
  assert.equal(pub.status().status,'error')
  assert.equal(pub.status().lastSync,start)
  await pub.refresh()
  assert.equal(attempts,2)
  now+=15_000
  await pub.refresh()
  assert.equal(attempts,3)
  assert.equal(pub.status().lastSync,now)
  assert.equal(pub.status().status,'current')
})
