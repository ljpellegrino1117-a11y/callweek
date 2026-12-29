import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app.ts'
import { demo } from '../server/demo.ts'
import { calendarEvents, ics } from '../server/google.ts'
import { makeVerifier } from '../server/password.ts'
import { createDatabase, Store } from '../server/store.ts'
import type { Setup } from '../server/input.ts'
import type { Leg, Proposal, Team } from '../shared/types.ts'

const host = 'call.example.org'
const origin = 'https://' + host
const start = Date.parse('2030-01-07T12:00Z')
const hour = 3600_000
const team: Team = {
  name: 'Harbor Clinic',
  zone: 'America/New_York',
  anchor: '2030-01-07',
  handoff: '07:00',
  doctors: [
    { id: 'a', name: 'Ari', color: 'teal' },
    { id: 'b', name: 'Bea', color: 'blue' },
    { id: 'c', name: 'Cam', color: 'violet' }
  ]
}
const leg: Leg = { from: 'a', to: 'b', start, end: start + 24 * hour }
const draft: Proposal = { kind: 'trade', legs: [leg], note: 'Private secret note' }
const review: Setup['review'] = [{ id: 'first', title: 'First day', detail: 'Verify start.', draft }]

async function fixture(t: TestContext, drafts: Setup['review'] = []) {
  let time = start - hour / 4
  const store = createDatabase(':memory:', { team, review: drafts }, time)
  const { app } = await buildApp({ store, origin, now: () => time, demo: false })
  t.after(async () => { await app.close(); store.close() })
  const hash = await makeVerifier(randomUUID())
  for (const doctor of team.doctors) {
    store.setPassword(doctor.id, hash)
    store.setCalendarAddress(doctor.id, `${doctor.id}@example.org`)
  }
  const get = (url: string, cookie = '') => app.inject({ url, headers: { host, cookie } })
  function member(actor: string) {
    const token = store.startSession(actor, time)
    const cookie = '__Host-cw_team=' + token
    const post = (url: string, payload: object = {}, key: string = randomUUID()) => app.inject({
      url, method: 'POST', headers: { host, origin, cookie, 'x-callweek-actor': actor, 'idempotency-key': key }, payload
    })
    return {
      cookie,
      get: (url: string) => get(url, cookie),
      post
    }
  }
  return { app, store, member, get, advance: (n: number) => { time = n } }
}

test('ics emits Apple Calendar subscription headers and supports all-team feed with unique stable UIDs', () => {
  const s1 = Date.parse('2030-01-07T07:00:00-05:00')
  const s2 = Date.parse('2030-01-08T19:00:00-05:00')
  const s3 = Date.parse('2030-01-14T07:00:00-05:00')
  const events = calendarEvents(team, [
    { doctor: 'a', start: s1, end: s2, requestId: 'secret-req-1' },
    { doctor: 'b', start: s2, end: s3, requestId: 'secret-req-2' }
  ])

  const single = ics(team, 'a', events)
  const singleFlat = single.replaceAll('\r\n ', '')
  for (const line of single.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  assert.match(singleFlat, /X-WR-CALNAME:Harbor Clinic · Ari/)
  assert.match(singleFlat, /X-WR-TIMEZONE:America\/New_York/)
  assert.match(singleFlat, /REFRESH-INTERVAL;VALUE=DURATION:PT15M/)
  assert.match(singleFlat, /X-PUBLISHED-TTL:PT15M/)
  assert.equal((singleFlat.match(/BEGIN:VEVENT/g) ?? []).length, 1)

  const all = ics(team, 'all', events)
  const allFlat = all.replaceAll('\r\n ', '')
  for (const line of all.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  assert.match(allFlat, /X-WR-CALNAME:Harbor Clinic · All Call/)
  assert.match(allFlat, /X-WR-TIMEZONE:America\/New_York/)
  assert.match(allFlat, /REFRESH-INTERVAL;VALUE=DURATION:PT15M/)
  assert.match(allFlat, /X-PUBLISHED-TTL:PT15M/)
  assert.equal((allFlat.match(/BEGIN:VEVENT/g) ?? []).length, 2)
  assert.match(allFlat, /SUMMARY:Ari · Mon 7:00 AM to Tue 7:00 PM/)
  assert.match(allFlat, /SUMMARY:Bea · Tue 7:00 PM to Mon 7:00 AM/)
  assert.doesNotMatch(allFlat, /secret-req/)

  const uids = [...allFlat.matchAll(/^UID:(.+)$/gm)].map(m => m[1])
  assert.equal(uids.length, 2)
  assert.notEqual(uids[0], uids[1])
  assert.equal(uids[0], singleFlat.match(/^UID:(.+)$/m)?.[1])
  assert.throws(() => ics(team, 'unknown', events))
})

test('live calendar feed tokens serve per-doctor and all-team feeds, rotate cleanly and never leak', async t => {
  const { app, member, get } = await fixture(t)
  const a = member('a'), b = member('b')

  // Unauthenticated access to token endpoints is denied
  assert.equal((await get('/api/feed-token')).statusCode, 401)
  assert.equal((await app.inject({
    url: '/api/feed-token', headers: { host, cookie: a.cookie, 'x-callweek-actor': 'b' }
  })).statusCode, 401)

  // First read creates token; repeated read returns same token
  const t1 = (await a.get('/api/feed-token')).json().token
  assert.equal(typeof t1, 'string')
  assert.ok(t1.length >= 40)
  assert.equal((await a.get('/api/feed-token')).json().token, t1)

  // Approve a trade with a private note to verify feeds reflect updated schedule without leaking notes or emails
  assert.equal((await a.post('/api/actions', { type: 'propose', proposal: draft })).statusCode, 200)
  const reqId = (await b.get('/api/state')).json().requests[0].id
  assert.equal((await b.post('/api/actions', { type: 'approve', id: reqId })).statusCode, 200)

  // Public tokenized feed works without session cookie for both individual doctor and all-team
  const doctorFeed = await get(`/api/feed/${t1}/b.ics`)
  assert.equal(doctorFeed.statusCode, 200)
  assert.equal(doctorFeed.headers['content-type'], 'text/calendar; charset=utf-8')
  assert.equal(doctorFeed.headers['content-disposition'], undefined)
  assert.match(String(doctorFeed.headers['cache-control']), /private, no-store/)
  const doctorFlat = doctorFeed.body.replaceAll('\r\n ', '')
  assert.match(doctorFlat, /X-WR-CALNAME:Harbor Clinic · Bea/)
  assert.match(doctorFlat, /REFRESH-INTERVAL;VALUE=DURATION:PT15M/)
  assert.match(doctorFlat, /DTSTART;VALUE=DATE:20300107\r\nDTEND;VALUE=DATE:20300108/)
  assert.doesNotMatch(doctorFlat, /Private secret note|@example\.org/)

  const allFeed = await get(`/api/feed/${t1}/all.ics`)
  assert.equal(allFeed.statusCode, 200)
  assert.equal(allFeed.headers['content-type'], 'text/calendar; charset=utf-8')
  assert.equal(allFeed.headers['content-disposition'], undefined)
  const allFlat = allFeed.body.replaceAll('\r\n ', '')
  assert.match(allFlat, /X-WR-CALNAME:Harbor Clinic · All Call/)
  assert.match(allFlat, /SUMMARY:Ari · On call/)
  assert.match(allFlat, /SUMMARY:Bea · On call/)
  assert.match(allFlat, /SUMMARY:Cam · On call/)
  assert.doesNotMatch(allFlat, /Private secret note|@example\.org/)

  // Invalid token and invalid targets return 404
  assert.equal((await get('/api/feed/invalid-token/all.ics')).statusCode, 404)
  assert.equal((await get(`/api/feed/${t1}/nobody.ics`)).statusCode, 404)

  // Feed tokens never leak in /api/state or /api/export
  for (const url of ['/api/state', '/api/export']) {
    assert.doesNotMatch((await a.get(url)).body, new RegExp(t1))
    assert.doesNotMatch((await b.get(url)).body, new RegExp(t1))
  }

  // Rotation immediately revokes old token and activates new token
  const rotated = await a.post('/api/feed-token/reset', {})
  assert.equal(rotated.statusCode, 200)
  const t2 = rotated.json().token
  assert.notEqual(t2, t1)
  assert.equal((await a.get('/api/feed-token')).json().token, t2)
  assert.equal((await get(`/api/feed/${t1}/all.ics`)).statusCode, 404)
  assert.equal((await get(`/api/feed/${t2}/all.ics`)).statusCode, 200)
})

test('draft rosters return 409 for valid feed tokens, 404 for unknown tokens, and demo mode disables feeds', async t => {
  const { member, get, store } = await fixture(t, review)
  const a = member('a')
  const token = (await a.get('/api/feed-token')).json().token
  assert.equal((await get(`/api/feed/${token}/all.ics`)).statusCode, 409)
  assert.equal((await get(`/api/feed/${token}/a.ics`)).statusCode, 409)
  assert.equal((await get('/api/feed/nonexistent/all.ics')).statusCode, 404)

  // Legacy database reopen creates feed_tokens cleanly
  store.db.exec('DROP TABLE feed_tokens')
  const reopened = new Store(store.db)
  assert.equal(reopened.feedOwner(token), null)
  const recreated = reopened.feedToken('a', start)
  assert.equal(reopened.feedOwner(recreated), 'a')

  // Demo mode exposes no feed routes
  const demoStore = demo(start)
  t.after(() => demoStore.close())
  const { app: demoApp } = await buildApp({ store: demoStore, demo: true, origin, now: () => start })
  t.after(() => demoApp.close())
  const demoCookie = '__Host-cw_team=' + demoStore.startSession(demoStore.team.doctors[0].id, start)
  assert.equal((await demoApp.inject({ url: '/api/feed-token', headers: { host, cookie: demoCookie } })).statusCode, 404)
  assert.equal((await demoApp.inject({
    url: '/api/feed-token/reset', method: 'POST',
    headers: { host, origin, cookie: demoCookie, 'x-callweek-actor': demoStore.team.doctors[0].id }, payload: {}
  })).statusCode, 404)
  assert.equal((await demoApp.inject({ url: '/api/feed/anytoken/all.ics', headers: { host } })).statusCode, 404)
})
