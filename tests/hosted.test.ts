import test, {type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { openHosted } from '../server/hosted.ts'
import { createDatabase } from '../server/store.ts'

function fixture(t:TestContext) {
  const mount=mkdtempSync(join(tmpdir(),'callweek-hosted-'))
  t.after(()=>rmSync(mount,{recursive:true,force:true}))
  return {mount,file:join(mount,'roster.sqlite'),demo:false,origin:'https://call.example.org'}
}

test('first launch uses a closed private seed once and restarts reuse the saved schedule',t=>{
  const args=fixture(t)
  const source=join(args.mount,'test.sqlite')
  const sample=JSON.parse(readFileSync(new URL('../examples/team.json',import.meta.url),'utf8'))
  const original=createDatabase(source,sample,Date.now())
  original.close()
  const seed=gzipSync(readFileSync(source)).toString('base64')
  const live=openHosted({...args,seed})
  assert.equal(live.installationId,original.installationId)
  assert.equal(statSync(args.file).mode & 0o777,0o600)
  live.setPassword('a','test-verifier')
  live.close()
  for (const next of [seed,undefined,'bad']) {
    const restarted=openHosted({...args,seed:next})
    assert.equal(restarted.verifier('a'),'test-verifier')
    restarted.close()
  }
})

test('hosted mode requires a private origin and a database at the volume root',t=>{
  const args=fixture(t)
  for (const origin of ['http://127.0.0.1','https://call.example.org/','https://user@call.example.org']) {
    assert.throws(()=>openHosted({...args,origin}),/HTTPS/)
  }
  assert.throws(()=>openHosted({...args,demo:true}),/HTTPS/)
  assert.throws(()=>openHosted({...args,mount:undefined}),/mounted/)
  assert.throws(()=>openHosted({...args,file:join(args.mount,'sub','roster.sqlite')}),/mounted/)
  symlinkSync('absent',args.file)
  assert.throws(()=>openHosted(args),/regular/)
})

test('missing or invalid seeds never create a calendar, and orphaned state blocks reseeding',t=>{
  const args=fixture(t)
  for (const seed of [undefined,'invalid',gzipSync('broken SQLite').toString('base64')]) {
    assert.throws(()=>openHosted({...args,seed}))
    assert.deepEqual(readdirSync(args.mount),[])
  }
  writeFileSync(args.file+'-wal','incomplete')
  assert.throws(()=>openHosted({...args,seed:'bad'}),/fresh volume/)
  assert.deepEqual(readdirSync(args.mount),['roster.sqlite-wal'])
})
