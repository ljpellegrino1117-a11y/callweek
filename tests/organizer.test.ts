import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app.ts'
import { demo } from '../server/demo.ts'
import { makeVerifier } from '../server/password.ts'
import { createDatabase } from '../server/store.ts'
import type { Team } from '../shared/types.ts'

const host = 'call.example.org'
const origin = 'https://' + host
const start = Date.parse('2030-01-07T12:00Z')
const hour = 3600_000
const day = 24 * hour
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

async function fixture(t: TestContext, opts: { organizer?: string; withService?: boolean } = {}) {
  let time = start
  const store = createDatabase(':memory:', { team, review: [] }, time)
  const config = opts.withService ? {
    ownerDoctor: 'a',
    ownerEmail: 'owner@example.org',
    clientEmail: 'publisher@sample.iam.gserviceaccount.com',
    privateKey: 'sample-key',
    namespace: 'org-test',
    installationId: store.installationId,
    calendars: {
      a: 'a@group.calendar.google.com',
      b: 'b@group.calendar.google.com',
      c: 'c@group.calendar.google.com'
    }
  } : undefined
  const { app, tick } = await buildApp({
    store, origin, now: () => time, demo: false,
    organizer: opts.organizer,
    config,
    send: config ? async () => ({ sharedDoctors: ['a', 'b'] }) : undefined
  })
  t.after(async () => { await app.close(); store.close() })
  const pass = randomUUID()
  const hash = await makeVerifier(pass)
  // Activate a and b; leave c inactive for invite tests
  store.setPassword('a', hash)
  store.setPassword('b', hash)
  store.setCalendarAddress('b', 'bea@example.org')
  store.savePushSubscription('b', {
    endpoint: 'https://push.example.org/b/1',
    keys: { p256dh: 'p256dh_key', auth: 'auth_key' }
  }, time)

  function member(actor: string) {
    const cookie = '__Host-cw_team=' + store.startSession(actor, time)
    const get = (url: string) => app.inject({ url, headers: { host, cookie } })
    const post = (url: string, payload: object = {}) => app.inject({
      url, method: 'POST', headers: { host, origin, cookie, 'x-callweek-actor': actor }, payload
    })
    return { cookie, get, post }
  }
  const pubPost = (url: string, payload: object) => app.inject({
    url, method: 'POST', headers: { host, origin }, payload
  })
  return { app, tick, store, member, pubPost, pass, advance: (n: number) => { time = n } }
}

test('organizer resolution validates doctor ID, sets isOrganizer and protects organizer routes', async t => {
  const badStore = createDatabase(':memory:', { team, review: [] }, start)
  t.after(() => badStore.close())
  await assert.rejects(
    buildApp({ store: badStore, origin, demo: false, organizer: 'missing', now: () => start }),
    /Set CALLWEEK_ORGANIZER/
  )

  const { member, tick, app } = await fixture(t, { withService: true })
  await tick()
  const a = member('a'), b = member('b')

  // ownerDoctor fallback grants organizer to a, not b
  assert.equal((await a.get('/api/state')).json().isOrganizer, true)
  assert.equal((await b.get('/api/state')).json().isOrganizer, false)

  // Non-organizer gets 403 on all organizer routes; unauthenticated gets 401
  assert.equal((await app.inject({ url: '/api/organizer/team', headers: { host } })).statusCode, 401)
  assert.equal((await app.inject({
    url: '/api/organizer/team', headers: { host, cookie: a.cookie, 'x-callweek-actor': 'b' }
  })).statusCode, 401)
  assert.equal((await b.get('/api/organizer/team')).statusCode, 403)
  assert.equal((await b.post('/api/organizer/invite', { doctor: 'c' })).statusCode, 403)
  assert.equal((await b.post('/api/organizer/reset-password', { doctor: 'a' })).statusCode, 403)

  // Organizer sees non-secret team status including ownerEmail fallback, googleShared, and pushDevices
  const teamRes = await a.get('/api/organizer/team')
  assert.equal(teamRes.statusCode, 200)
  assert.deepEqual(teamRes.json().members, [
    { id: 'a', name: 'Ari', active: true, inviteExpires: null, resetExpires: null, email: 'owner@example.org', googleShared: true, pushDevices: 0 },
    { id: 'b', name: 'Bea', active: true, inviteExpires: null, resetExpires: null, email: 'bea@example.org', googleShared: true, pushDevices: 1 },
    { id: 'c', name: 'Cam', active: false, inviteExpires: null, resetExpires: null, email: null, googleShared: false, pushDevices: 0 }
  ])
  assert.doesNotMatch(teamRes.body, /p256dh|auth_key|verifier|push\.example\.org/)

  // Demo mode sets isOrganizer=false and returns 404 for organizer & reset routes
  const demoStore = demo(start)
  t.after(() => demoStore.close())
  const { app: demoApp } = await buildApp({ store: demoStore, demo: true, origin, now: () => start })
  t.after(() => demoApp.close())
  const doc0 = demoStore.team.doctors[0].id
  const demoCookie = '__Host-cw_team=' + demoStore.startSession(doc0, start)
  assert.equal((await demoApp.inject({ url: '/api/state', headers: { host, cookie: demoCookie } })).json().isOrganizer, false)
  assert.equal((await demoApp.inject({ url: '/api/organizer/team', headers: { host, cookie: demoCookie } })).statusCode, 404)
  assert.equal((await demoApp.inject({
    url: '/api/organizer/invite', method: 'POST',
    headers: { host, origin, cookie: demoCookie, 'x-callweek-actor': doc0 }, payload: { doctor: doc0 }
  })).statusCode, 404)
  assert.equal((await demoApp.inject({
    url: '/api/reset-password', method: 'POST', headers: { host, origin },
    payload: { user: doc0, code: '0'.repeat(16), password: randomUUID() }
  })).statusCode, 404)
})

test('organizer can issue and extend 7-day invite codes for inactive doctors only', async t => {
  const { member, pubPost, advance } = await fixture(t, { organizer: 'a' })
  const a = member('a')

  // Rejects active and unknown doctors
  assert.equal((await a.post('/api/organizer/invite', { doctor: 'b' })).statusCode, 409)
  assert.equal((await a.post('/api/organizer/invite', { doctor: 'nobody' })).statusCode, 404)

  const first = await a.post('/api/organizer/invite', { doctor: 'c' })
  assert.equal(first.statusCode, 200)
  const inv1 = first.json()
  assert.equal(inv1.doctor, 'c')
  assert.match(inv1.code, /^[0-9A-F]{16}$/)
  assert.equal(inv1.expires, start + 7 * day)

  // Team status reflects unexpired invite
  const status1 = (await a.get('/api/organizer/team')).json().members.find((m: { id: string }) => m.id === 'c')
  assert.equal(status1.inviteExpires, inv1.expires)

  // Re-issuing extends expiry by 7 days and revokes previous code
  advance(start + 2 * day)
  const second = await a.post('/api/organizer/invite', { doctor: 'c' })
  assert.equal(second.statusCode, 200)
  const inv2 = second.json()
  assert.notEqual(inv2.code, inv1.code)
  assert.equal(inv2.expires, start + 9 * day)

  const newPass = randomUUID()
  assert.equal((await pubPost('/api/activate', { user: 'c', code: inv1.code, password: newPass, email: 'c@example.org' })).statusCode, 401)
  const activated = await pubPost('/api/activate', { user: 'c', code: inv2.code, password: newPass, email: 'c@example.org' })
  assert.equal(activated.statusCode, 200)

  // Now active — cannot issue invite anymore
  assert.equal((await a.post('/api/organizer/invite', { doctor: 'c' })).statusCode, 409)
})

test('24-hour password reset codes invalidate prior sessions, forbid self-reset and block replay or expiry', async t => {
  const { app, member, pubPost, pass, store, advance } = await fixture(t, { organizer: 'a' })
  const a = member('a')
  const bSession1 = member('b')
  const bSession2 = member('b')

  // Organizer cannot self-reset or reset an inactive/unknown doctor
  assert.equal((await a.post('/api/organizer/reset-password', { doctor: 'a' })).statusCode, 409)
  assert.equal((await a.post('/api/organizer/reset-password', { doctor: 'c' })).statusCode, 409)
  assert.equal((await a.post('/api/organizer/reset-password', { doctor: 'nobody' })).statusCode, 404)

  const issued = await a.post('/api/organizer/reset-password', { doctor: 'b' })
  assert.equal(issued.statusCode, 200)
  const reset1 = issued.json()
  assert.equal(reset1.doctor, 'b')
  assert.match(reset1.code, /^[0-9A-F]{16}$/)
  assert.equal(reset1.expires, start + 24 * hour)

  // Team status shows active reset expiry and clears once expired
  assert.equal((await a.get('/api/organizer/team')).json().members[1].resetExpires, reset1.expires)
  advance(reset1.expires)
  assert.equal((await a.get('/api/organizer/team')).json().members[1].resetExpires, null)

  // Expired, wrong, unknown, inactive all yield identical generic 401
  const expiredRes = await pubPost('/api/reset-password', { user: 'b', code: reset1.code, password: randomUUID() })
  assert.equal(expiredRes.statusCode, 401)
  for (const payload of [
    { user: 'b', code: '0'.repeat(16), password: randomUUID() },
    { user: 'nobody', code: reset1.code, password: randomUUID() },
    { user: 'c', code: reset1.code, password: randomUUID() }
  ]) {
    const res = await pubPost('/api/reset-password', payload)
    assert.equal(res.statusCode, 401)
    assert.equal(res.body, expiredRes.body)
  }

  // Short password / malformed code return 400
  assert.equal((await pubPost('/api/reset-password', { user: 'b', code: 'bad', password: randomUUID() })).statusCode, 400)
  assert.equal((await pubPost('/api/reset-password', { user: 'b', code: reset1.code, password: 'short' })).statusCode, 400)

  // Re-issue a fresh reset code and test simultaneous redemptions (only one succeeds!)
  const reset2 = (await a.post('/api/organizer/reset-password', { doctor: 'b' })).json()
  const formattedCode = reset2.code.slice(0, 4).toLowerCase() + '-' + reset2.code.slice(4, 8) + ' ' + reset2.code.slice(8)
  const nextPass = randomUUID()
  const [r1, r2] = await Promise.all([
    pubPost('/api/reset-password', { user: ' B ', code: formattedCode, password: nextPass }),
    pubPost('/api/reset-password', { user: 'b', code: reset2.code, password: randomUUID() })
  ])
  assert.deepEqual([r1.statusCode, r2.statusCode].sort(), [200, 401])
  const winner = r1.statusCode === 200 ? r1 : r2
  const winningPass = r1.statusCode === 200 ? nextPass : undefined
  assert.match(String(winner.headers['set-cookie']), /Max-Age=2592000;.*HttpOnly; Secure; SameSite=Strict/)

  // Both prior sessions for b are immediately invalidated, while new session works
  assert.equal((await bSession1.get('/api/state')).statusCode, 401)
  assert.equal((await bSession2.get('/api/state')).statusCode, 401)
  const freshCookie = winner.cookies[0].name + '=' + winner.cookies[0].value
  const freshStateRes = await app.inject({ url: '/api/state', headers: { host, cookie: freshCookie } })
  assert.equal(freshStateRes.statusCode, 200)
  assert.equal(freshStateRes.json().actor, 'b')
  assert.equal((await a.get('/api/state')).statusCode, 200) // organizer session unaffected!
  assert.equal((await pubPost('/api/login', { user: 'b', password: pass })).statusCode, 401)
  if (winningPass) {
    assert.equal((await pubPost('/api/login', { user: 'b', password: winningPass })).statusCode, 200)
  }

  // Reusing the spent reset code fails
  assert.equal((await pubPost('/api/reset-password', { user: 'b', code: reset2.code, password: randomUUID() })).statusCode, 401)

  // Manual setPassword retires any pending reset code
  const reset3 = (await a.post('/api/organizer/reset-password', { doctor: 'b' })).json()
  store.setPassword('b', await makeVerifier(randomUUID()))
  assert.equal((await pubPost('/api/reset-password', { user: 'b', code: reset3.code, password: randomUUID() })).statusCode, 401)
})

test('public reset-password endpoint is rate-limited', async t => {
  const { pubPost } = await fixture(t, { organizer: 'a' })
  for (let i = 0; i < 12; i++) {
    assert.equal((await pubPost('/api/reset-password', { user: 'b', code: '0'.repeat(16), password: randomUUID() })).statusCode, 401)
  }
  assert.equal((await pubPost('/api/reset-password', { user: 'b', code: '0'.repeat(16), password: randomUUID() })).statusCode, 429)
})
