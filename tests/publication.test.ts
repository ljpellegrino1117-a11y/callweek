import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { googleConfig, googleSettings, publisher } from '../server/publication.ts'
import { buildApp } from '../server/app.ts'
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

test('service settings bind to one private installation and only the owner sees the default address',async t=>{
  const store=createDatabase(':memory:',setup,start)
  const service={
    ownerDoctor:'a',ownerEmail:config.accounts.a,calendars:config.calendars,
    clientEmail:'publisher@sample.iam.gserviceaccount.com',privateKey:'sample-key',
    namespace:config.namespace,installationId:store.installationId
  }
  const encoded=(input:object)=>({CALLWEEK_SERVICE_B64:Buffer.from(JSON.stringify(input)).toString('base64')})
  const settings=googleSettings(encoded(service))
  assert.deepEqual(settings,service)
  const dir=mkdtempSync(join(tmpdir(),'callweek-service-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'google.json')
  writeFileSync(path,JSON.stringify(service),{mode:0o600})
  assert.deepEqual(googleSettings({CALLWEEK_GOOGLE:path}),service)
  await assert.rejects(authorize(path,store,async()=>{throw new Error('Unexpected consent')}),/Invalid/)
  chmodSync(path,0o640)
  assert.throws(()=>googleSettings({CALLWEEK_GOOGLE:path}),/600/)
  chmodSync(path,0o600)
  writeFileSync(path,JSON.stringify({...service,subject:'untrusted'}))
  assert.throws(()=>googleSettings({CALLWEEK_GOOGLE:path}),/^Error: Google settings file is invalid\.$/)
  assert.throws(()=>googleSettings({...encoded(service),CALLWEEK_GOOGLE:'elsewhere'}),/one authorization/)
  for (const invalid of [{clientEmail:'person@example.org'},{refreshToken:'invalid'},{ownerEmail:null},{subject:'other'}]) {
    assert.throws(()=>googleSettings(encoded({...service,...invalid})),/^Error: Google settings for the service account are invalid\.$/)
  }
  const now=()=>start
  assert.throws(()=>publisher({store,demo:true,config:settings,now}),/cannot publish/)
  assert.throws(()=>publisher({store,demo:false,config:{...service,installationId:'wrong'},now}),/different installation/)
  assert.throws(()=>publisher({store,demo:false,config:{...service,ownerDoctor:'missing'},now}),/name an owner/)
  const host='call.example.org',origin='https://'+host
  const {app}=await buildApp({store,now,origin,demo:false,config:settings,send:async()=>({sharedDoctors:['a']})})
  t.after(async()=>{await app.close();store.close()})
  store.setPassword('b','fixture')
  const cookie=(actor:string)=>'__Host-cw_team='+store.startSession(actor,start)
  const url='/api/calendar-address'
  const owner=cookie('a'),other=cookie('b')
  assert.deepEqual((await app.inject({url,headers:{host,cookie:owner}})).json(),{email:service.ownerEmail})
  assert.deepEqual((await app.inject({url,headers:{host,cookie:other}})).json(),{email:null})
  assert.equal((await app.inject({url:'/api/calendar-addresses',headers:{host}})).statusCode,401)
  assert.equal((await app.inject({url:'/api/calendar-addresses',headers:{host,cookie:other}})).statusCode,403)
  assert.equal((await app.inject({url:'/api/calendar-addresses',headers:{host,cookie:owner,'x-callweek-actor':'b'}})).statusCode,401)
  assert.deepEqual((await app.inject({url:'/api/calendar-addresses',headers:{host,cookie:owner}})).json(),{
    addresses:{a:service.ownerEmail,b:null}
  })
  assert.equal((await app.inject({url,method:'POST',headers:{host,origin,cookie:other,'x-callweek-actor':'b'},
    payload:{email:'b@example.org'}})).statusCode,200)
  assert.deepEqual((await app.inject({url:'/api/calendar-addresses',headers:{host,cookie:owner}})).json(),{
    addresses:{a:service.ownerEmail,b:'b@example.org'}
  })
  assert.equal((await app.inject({url,method:'POST',headers:{host,origin,cookie:owner,'x-callweek-actor':'a'},
    payload:{email:'wrong@example.org'}})).statusCode,409)
  assert.equal(store.calendarAddress('a'),null)
  for (const sessionCookie of [owner, other]) {
    const exported=await app.inject({url:'/api/export',headers:{host,cookie:sessionCookie}})
    assert.equal(exported.statusCode,200)
    assert.doesNotMatch(exported.body,/@|%40|sample-key|serviceaccount|ownerEmail/)
    const state=await app.inject({url:'/api/state',headers:{host,cookie:sessionCookie}})
    assert.equal(state.statusCode,200)
    assert.doesNotMatch(state.body,/@|example\.org|sample-key|serviceaccount|ownerEmail/)
    const snapshot=state.json()
    assert.doesNotMatch(JSON.stringify({...snapshot,publication:{...snapshot.publication,calendars:[]}}),/@|%40|sample-key|serviceaccount|ownerEmail/)
    assert.deepEqual(snapshot.publication.addressSavedDoctors,['b'])
  }
})

test('calendar-addresses endpoint returns 403 without a dedicated service config',async t=>{
  const store=createDatabase(':memory:',setup,start)
  const host='call.example.org',origin='https://'+host
  const {app}=await buildApp({store,now:()=>start,origin,demo:false,config:{...config,installationId:store.installationId}})
  t.after(async()=>{await app.close();store.close()})
  const cookie='__Host-cw_team='+store.startSession('a',start)
  assert.equal((await app.inject({url:'/api/calendar-addresses',headers:{host,cookie}})).statusCode,403)
})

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

test('CALLWEEK_GOOGLE_READERS parses, validates, checks overlaps and stays absent from API responses',async t=>{
  const store=createDatabase(':memory:',setup,start)
  const dir=mkdtempSync(join(tmpdir(),'callweek-readers-'))
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})})
  const service={
    ownerDoctor:'a',ownerEmail:config.accounts.a,calendars:config.calendars,
    clientEmail:'publisher@sample.iam.gserviceaccount.com',privateKey:'sample-key',
    namespace:config.namespace,installationId:store.installationId
  }
  const encoded=(input:object)=>({CALLWEEK_SERVICE_B64:Buffer.from(JSON.stringify(input)).toString('base64')})

  // Blank or whitespace-only CALLWEEK_GOOGLE_READERS leaves readers omitted.
  assert.deepEqual(googleSettings({...encoded(service),CALLWEEK_GOOGLE_READERS:'   '}),service)

  // Trims, lowercases, ignores empty segments, and deduplicates.
  const parsed=googleSettings({
    ...encoded(service),
    CALLWEEK_GOOGLE_READERS:'  Spouse@Example.ORG , , spouse@example.org , partner@example.org, '
  })
  assert.deepEqual(parsed,{...service,readers:['spouse@example.org','partner@example.org']})

  // Merges and deduplicates JSON readers with CALLWEEK_GOOGLE_READERS for Desktop OAuth too.
  const oauthPath=join(dir,'oauth.json')
  const oauth={...config,installationId:store.installationId,readers:['Partner@Example.org']}
  writeFileSync(oauthPath,JSON.stringify(oauth),{mode:0o600})
  assert.deepEqual(googleSettings({CALLWEEK_GOOGLE:oauthPath,CALLWEEK_GOOGLE_READERS:'spouse@example.org, partner@example.org'}),{
    ...config,installationId:store.installationId,readers:['partner@example.org','spouse@example.org']
  })

  // Rejects invalid emails, group calendars, and service accounts.
  for (const bad of [
    'not-an-email',
    'spouse@example.org, bad',
    'cal@group.calendar.google.com',
    'CAL@GROUP.CALENDAR.GOOGLE.COM',
    'bot@sample.iam.gserviceaccount.com',
    'BOT@SAMPLE.IAM.GSERVICEACCOUNT.COM'
  ]) {
    assert.throws(
      ()=>googleSettings({...encoded(service),CALLWEEK_GOOGLE_READERS:bad}),
      /^Error: Google settings for read-only readers are invalid\.$/
    )
    assert.throws(
      ()=>googleSettings({CALLWEEK_GOOGLE_READERS:bad}),
      /^Error: Google settings for read-only readers are invalid\.$/
    )
  }

  // checkBinding / publisher rejects readers overlapping ownerEmail or accounts.
  const now=()=>start
  assert.throws(
    ()=>publisher({store,demo:false,config:{...service,readers:[service.ownerEmail]},now}),
    /^Error: Google settings for read-only readers must not overlap team or service accounts\.$/
  )
  assert.throws(
    ()=>publisher({store,demo:false,config:{...config,installationId:store.installationId,readers:[config.accounts.b]},now}),
    /^Error: Google settings for read-only readers must not overlap team or service accounts\.$/
  )

  // Readers never leak in /api/state, /api/export, /api/organizer/team, or /api/calendar-addresses.
  const host='call.example.org',origin='https://'+host
  const {app}=await buildApp({store,now,origin,demo:false,config:parsed,send:async()=>({sharedDoctors:['a']})})
  t.after(()=>app.close())
  store.setPassword('b','fixture')
  const owner='__Host-cw_team='+store.startSession('a',start)
  const other='__Host-cw_team='+store.startSession('b',start)
  for (const sessionCookie of [owner, other]) {
    const state=await app.inject({url:'/api/state',headers:{host,cookie:sessionCookie}})
    assert.equal(state.statusCode,200)
    assert.doesNotMatch(state.body,/spouse|partner|readers/i)
    const exported=await app.inject({url:'/api/export',headers:{host,cookie:sessionCookie}})
    assert.equal(exported.statusCode,200)
    assert.doesNotMatch(exported.body,/spouse|partner|readers/i)
  }
  for (const url of ['/api/organizer/team','/api/calendar-addresses']) {
    const res=await app.inject({url,headers:{host,cookie:owner}})
    assert.equal(res.statusCode,200)
    assert.doesNotMatch(res.body,/spouse|partner|readers/i)
  }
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
