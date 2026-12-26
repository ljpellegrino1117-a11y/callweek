import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { mkdtempSync, readFileSync, rmSync, statSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { openDatabase } from '../server/store.ts'
import { matches } from '../server/password.ts'

test('a new group starts empty, provisions members and restores a snapshot with decisions and hours',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'callweek-admin-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'calendar.sqlite')
  const password=join(dir,'a.txt')
  const saved=join(dir,'saved.sqlite')
  const team=join(dir,'team.json')
  copyFileSync(resolve(import.meta.dirname,'../examples/team.json'),team)
  const run=(...args:string[])=>spawnSync(process.execPath,[resolve(import.meta.dirname,'../server/admin.ts'),...args],
    {env:{...process.env,CALLWEEK_DB:file},encoding:'utf8',timeout:15000})
  assert.equal(run('init',team).status,0)
  assert.notEqual(run('init',team).status,0)
  assert.notEqual(run('issue-password','unknown',password).status,0)
  const issued=run('issue-password','a',password)
  assert.equal(issued.status,0)
  const secret=readFileSync(password,'utf8').trim()
  assert(secret.length>=24)
  assert(!issued.stdout.includes(secret))
  assert.equal(statSync(password).mode & 0o077,0)
  assert.notEqual(run('issue-password','a',password).status,0)
  const store=openDatabase(file)
  const now=Date.parse('2030-01-08T16:00Z')
  const start=Date.parse('2030-01-07T12:00Z')
  t.after(()=>store.close())
  assert.deepEqual(store.current(now).ledger.requests,[])
  assert(await matches(secret,store.verifier('a')))
  assert.equal(store.verifier('b'),undefined)
  store.command('a','submit',{type:'propose',proposal:{kind:'trade',note:'',
    legs:[{from:'a',to:'b',start,end:start+24*3600000}]}},now)
  const id=store.current(now).ledger.requests[0].id
  store.command('b','agree',{type:'approve',id},now)
  assert.equal(run('backup',saved).status,0)
  assert.notEqual(run('backup',saved).status,0)
  assert.equal(statSync(saved).mode & 0o077,0)
  const restored=openDatabase(saved)
  t.after(()=>restored.close())
  assert.equal(restored.installationId,store.installationId)
  assert.equal(restored.current(now).ledger.credits.length,1)
  assert.deepEqual(restored.current(now),store.current(now))
})
