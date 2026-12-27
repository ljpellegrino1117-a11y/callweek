import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDatabase, openDatabase } from '../server/store.ts'
import type { Setup } from '../server/input.ts'
import type { Action } from '../shared/types.ts'
import { balances } from '../server/domain.ts'

const anchor = Date.parse('2030-01-07T12:00Z')
const hr = 3600000
const setup:Setup = {
  team:{name:'Example',zone:'America/New_York',handoff:'07:00',anchor:'2030-01-07',
    doctors:[{id:'one',name:'One',color:'blue'},{id:'two',name:'Two',color:'teal'}]},
  review:[]
}
const trade:Action = {type:'propose',proposal:{kind:'trade',note:'Any return date',
  legs:[{from:'one',to:'two',start:anchor,end:anchor+24*hr}]}}
test('a retried submission, restart and delayed credit preserve a single auditable agreement',t=>{
  const path=mkdtempSync(join(tmpdir(),'callweek-store-'))
  const file=join(path,'test.sqlite')
  let store = createDatabase(file,setup,anchor-2*hr)
  t.after(()=>{store.close();rmSync(path,{recursive:true,force:true})})
  assert.throws(()=>createDatabase(file,setup,anchor))
  assert.equal(store.command('one','send',trade,anchor-hr),1)
  assert.equal(store.command('one','send',trade,anchor-hr+1),1)
  const id=store.current(anchor).ledger.requests[0].id
  const ok:Action={type:'approve',id}
  assert.throws(()=>store.command('one','send',ok,anchor-1000))
  store.command('two','accept',ok,anchor-1)
  assert.equal(store.current(anchor+24*hr-1).ledger.credits.length,0)
  store.close()
  store=openDatabase(file)
  const status=store.current(anchor+25*hr)
  assert.deepEqual(balances(status.ledger),[{debtor:'one',creditor:'two',minutes:1440}])
  assert.equal(status.ledger.credits[0].posted,anchor+25*hr)
  assert.equal(status.ledger.credits[0].due,anchor+24*hr)
  assert.equal(store.command('two','accept',ok,anchor+26*hr),2)
  assert.deepEqual(store.current(anchor+26*hr),status)
  for(const table of ['history','credits','commands']) assert.throws(()=>store.db.exec('DELETE FROM '+table),/Append only/)
  assert.deepEqual(store.current(anchor+27*hr),status)
})
test('a draft has no effect, and a changed starting schedule needs current signoffs',t=>{
  const store=createDatabase(':memory:',{...setup,review:[{id:'first',title:'First day',detail:'Check time',draft:trade.proposal}]},anchor)
  t.after(()=>store.close())
  assert.equal(store.released(),false)
  assert.deepEqual(store.current(anchor).ledger.requests,[])
  assert.throws(()=>store.sign('one',0,anchor),/Review all/)
  const action:Action={type:'propose',proposal:{...trade.proposal,draftId:'first'}}
  store.command('one','new',action,anchor)
  assert.throws(()=>store.command('one','duplicate',action,anchor))
  assert.throws(()=>store.sign('two',0,anchor))
  assert.throws(()=>store.sign('two',1,anchor))
  const id=store.current(anchor).ledger.requests[0].id
  store.command('two','accept',{type:'approve',id},anchor)
  store.sign('two',2,anchor)
  assert.equal(store.released(),false)
  const duplicate:Action={type:'propose',proposal:{...trade.proposal,legs:[{from:'one',to:'two',start:anchor+24*hr,end:anchor+48*hr}]}}
  store.command('one','other',duplicate,anchor)
  assert.throws(()=>store.sign('one',2,anchor))
  const other=store.current(anchor).ledger.requests.at(-1)!
  store.command('two','decline',{type:'decline',id:other.id},anchor)
  store.sign('one',4,anchor)
  assert.equal(store.released(),false)
  store.sign('two',4,anchor)
  assert.equal(store.released(),true)
  assert.throws(()=>store.command('one','late',action,anchor))
  assert.equal(store.release()?.version,4)
})

test('prior agreements import atomically, credit past coverage once and survive reopen',t=>{
  const path=mkdtempSync(join(tmpdir(),'callweek-prior-'))
  const file=join(path,'test.sqlite')
  const first={id:'first',title:'First day',detail:'Check time',draft:trade.proposal}
  const next={...first,id:'next',draft:{...trade.proposal,
    legs:[{from:'one',to:'two',start:anchor+24*hr,end:anchor+48*hr}]}}
  const initial={...setup,review:[first,next]}
  const now=anchor+24*hr
  let store=createDatabase(file,initial,now)
  t.after(()=>{store.close();rmSync(path,{recursive:true,force:true})})
  const batch={setup:initial,installationId:store.installationId,organizer:'one',
    notes:{first:'Previously agreed on Monday.',next:'Previously agreed on Tuesday.'}}
  assert.throws(()=>store.importAgreements({...batch,installationId:crypto.randomUUID()},now),/does not match/)
  assert.throws(()=>store.importAgreements({...batch,setup:{...setup,review:[first,{...next,draft:first.draft}]}},now),/does not match/)
  assert.throws(()=>store.importAgreements({...batch,notes:{first:'Incomplete'}},now),/source note/)
  assert.throws(()=>store.importAgreements({...batch,organizer:'outside'},now),/organizer/)
  assert.equal(store.current(now).version,0)
  assert.equal(store.importAgreements(batch,now),1)
  const state=store.current(now)
  assert.equal(state.ledger.credits.length,1)
  assert.deepEqual(balances(state.ledger),[{debtor:'one',creditor:'two',minutes:1440}])
  assert.deepEqual(state.ledger.requests.map(r=>r.note),Object.values(batch.notes))
  assert.deepEqual(state.ledger.history.map(e=>e.event),['imported','imported','credited'])
  assert.deepEqual(store.allSignoffs(),[])
  store.close()
  store=openDatabase(file)
  assert.throws(()=>store.importAgreements(batch,now),/untouched/)
  assert.deepEqual(store.current(now),state)
  assert.equal(store.current(anchor+48*hr).ledger.credits.length,2)
  assert.equal(store.current(anchor+49*hr).ledger.credits.length,2)
})

test('a conflict rolls back every imported shift and existing decisions prevent import',t=>{
  const first={id:'first',title:'First day',detail:'Check time',draft:trade.proposal}
  const next={...first,id:'next'}
  const initial={...setup,review:[first,next]}
  const store=createDatabase(':memory:',initial,anchor)
  t.after(()=>store.close())
  const batch={setup:initial,installationId:store.installationId,organizer:'one',notes:{first:'By phone',next:'By text'}}
  const pristine=store.current(anchor)
  assert.throws(()=>store.importAgreements(batch,anchor+24*hr),/overlaps/)
  assert.deepEqual(store.current(anchor+24*hr),pristine)
  store.omit('one','first',0,'No shift change',anchor)
  assert.throws(()=>store.importAgreements(batch,anchor),/untouched/)
  assert.equal(store.omissions().length,1)
  assert.deepEqual(store.current(anchor).ledger,pristine.ledger)
})
