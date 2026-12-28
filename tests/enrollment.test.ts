import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { buildApp } from '../server/app.ts'
import { createDatabase, Store } from '../server/store.ts'

const host='call.example.org'
const origin='https://'+host
const now=Date.parse('2030-01-07T12:00Z')
const code='ABCDEF0123456789'
const digest=createHash('sha256').update(code).digest('hex')
const address='/api/calendar-address'
const fields={user:' One ',code:'abcd-ef01 2345-6789',password:randomUUID(),email:' One@Example.org '}

async function fixture(t:TestContext, demo=false) {
  const store=createDatabase(':memory:',{team:{
    name:'Example',zone:'America/New_York',handoff:'07:00',anchor:'2030-01-07',
    doctors:[{id:'one',name:'First',color:'blue'},{id:'two',name:'Second',color:'teal'}]
  },review:[]},now)
  const {app}=await buildApp({store,origin,demo,now:()=>now})
  t.after(async()=>{await app.close();store.close()})
  const get=(url:string,cookie='')=>app.inject({url,headers:{host,cookie}})
  const post=(url:string,payload:object,cookie='',actor='one')=>app.inject({
    url,method:'POST',payload,headers:{host,origin,cookie,'x-callweek-actor':actor}
  })
  const activate=(data:object=fields)=>post('/api/activate',data)
  return {store,app,get,post,activate}
}

test('activation starts a normal session and keeps the calendar address private',async t=>{
  const {store,get,activate,post,app}=await fixture(t)
  store.issueInvite('one',digest,now+1000)
  const response=await activate()
  assert.equal(response.statusCode,200)
  assert.deepEqual(response.json(),{ok:true})
  assert.match(String(response.headers['set-cookie']),/Max-Age=2592000;.*HttpOnly; Secure; SameSite=Strict/)
  const cookie='__Host-cw_team='+response.cookies[0].value
  assert.equal((await get('/api/state',cookie)).json().actor,'one')
  assert.deepEqual((await get(address,cookie)).json(),{email:'one@example.org'})
  assert.equal((await get(address)).statusCode,401)
  assert.equal((await app.inject({url:address,headers:{host,cookie,'x-callweek-actor':'two'}})).statusCode,401)
  assert.equal((await post(address,{email:'new@example.org'})).statusCode,401)
  assert.equal((await post(address,{email:'new@example.org'},cookie,'two')).statusCode,401)
  assert.equal((await post(address,{email:'invalid'},cookie)).statusCode,400)
  assert.equal((await post(address,{email:'new@example.org',user:'two'},cookie)).statusCode,400)
  assert.equal((await post(address,{email:' New@Example.org '},cookie)).statusCode,200)
  assert.deepEqual((await get(address,cookie)).json(),{email:'new@example.org'})
  store.setPassword('two',store.verifier('one')!)
  const other='__Host-cw_team='+store.startSession('two',now)
  assert.deepEqual((await get(address,other)).json(),{email:null})
  for(const url of ['/api/export','/api/state']) assert.doesNotMatch((await get(url,other)).body,/@example.org/)
  assert.equal((await post('/api/login',{user:'one',password:fields.password})).statusCode,200)
})

test('only the latest unexpired invitation for the assigned doctor works',async t=>{
  const {store,activate,app}=await fixture(t)
  assert.throws(()=>store.issueInvite('unknown',digest,now+1))
  assert.throws(()=>store.issueInvite('one',code,now+1))
  assert.throws(()=>store.issueInvite('one',digest,NaN))
  store.issueInvite('one',digest,now)
  const expired=await activate()
  assert.equal(expired.statusCode,401)
  store.issueInvite('one',digest,now+1)
  for(const data of [{user:'absent'},{user:'two'},{code:'0'.repeat(16)}]){
    const wrong=await activate({...fields,...data})
    assert.equal(wrong.statusCode,401)
    assert.equal(wrong.body,expired.body)
    assert.equal(wrong.cookies.length,0)
  }
  for(const data of [{email:'invalid'},{code:'not-a-code'},{password:'short'},{extra:'field'}]){
    assert.equal((await activate({...fields,...data})).statusCode,400)
  }
  const foreign=await app.inject({method:'POST',url:'/api/activate',payload:fields,headers:{host,origin:'https://elsewhere.example'}})
  assert.equal(foreign.statusCode,403)
  const next='0'.repeat(16)
  store.issueInvite('one',createHash('sha256').update(next).digest('hex'),now+1)
  assert.equal((await activate()).statusCode,401)
  assert.equal(store.verifier('one'),undefined)
  assert.equal((await activate({...fields,code:next})).statusCode,200)
  assert.throws(()=>store.issueInvite('one',digest,now+1))
})

test('simultaneous redemptions can only create one account and one session',async t=>{
  const {store,activate}=await fixture(t)
  store.issueInvite('one',digest,now+1)
  const responses=await Promise.all([activate(),activate({...fields,password:randomUUID(),email:'other@example.org'})])
  assert.deepEqual(responses.map(r=>r.statusCode).sort(),[200,401])
  assert.equal(responses.flatMap(r=>r.cookies).length,1)
  const saved=store.verifier('one')
  const email=responses[0].statusCode===200?'one@example.org':'other@example.org'
  assert.equal(store.calendarAddress('one'),email)
  assert.equal((await activate()).statusCode,401)
  assert.equal(store.verifier('one'),saved)
  assert.equal(store.calendarAddress('one'),email)
})

test('legacy installations reopen safely and manual provisioning retires outstanding invitations',async t=>{
  const {store,activate}=await fixture(t)
  store.db.exec('DROP TABLE calendar_addresses; DROP TABLE invitations')
  const reopened=new Store(store.db)
  reopened.issueInvite('one',digest,now+1)
  const current=new Store(store.db)
  current.setPassword('one','existing')
  assert.equal((await activate()).statusCode,401)
  assert.equal(current.verifier('one'),'existing')
  assert.equal(current.calendarAddress('one'),null)
})

test('activation has a request limit and demo installations expose no onboarding endpoints',async t=>{
  const privateApp=await fixture(t)
  for(let i=0;i<12;i++) assert.equal((await privateApp.activate()).statusCode,401)
  assert.equal((await privateApp.activate()).statusCode,429)
  const memberCookie='__Host-cw_team='+privateApp.store.startSession('one',now)
  assert.equal((await privateApp.get('/api/calendar-addresses',memberCookie)).statusCode,403)
  const sample=await fixture(t,true)
  const cookie='__Host-cw_team='+sample.store.startSession('one',now)
  assert.equal((await sample.activate()).statusCode,404)
  assert.equal((await sample.get(address,cookie)).statusCode,404)
  assert.equal((await sample.get('/api/calendar-addresses',cookie)).statusCode,404)
  assert.equal((await sample.post(address,{email:fields.email},cookie)).statusCode,404)
})
