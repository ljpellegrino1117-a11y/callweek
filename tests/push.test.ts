import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app.ts'
import { demo } from '../server/demo.ts'
import { calendarEvents } from '../server/google.ts'
import { collectGoogleChanges } from '../server/google/inbox.ts'
import { makeVerifier } from '../server/password.ts'
import { pushSettings, type PushConfig, type PushPayload, type PushSubscription } from '../server/push.ts'
import { createDatabase } from '../server/store.ts'
import type { GoogleChange } from '../shared/google.ts'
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
const vapid: PushConfig = {
  publicKey: 'BExamplePublicKey1234567890_abcdefghijklmnopqrstuvwxyz',
  privateKey: 'ExamplePrivateKeySecret9876543210',
  subject: 'mailto:alerts@example.org'
}
const subFor = (id: string, device = '1'): PushSubscription => ({
  endpoint: `https://push.example.org/${id}/${device}`,
  keys: { p256dh: `p256dh_${id}_${device}_keydata`, auth: `auth_${id}_${device}` }
})

type Delivery = { subscription: PushSubscription; payload: PushPayload; config: PushConfig }

async function fixture(
  t: TestContext,
  opts: {
    push?: PushConfig
    onSend?: (sub: PushSubscription, payload: PushPayload, config: PushConfig) => Promise<void>
    googleChanges?: GoogleChange[]
  } = {}
) {
  const time = start - hour / 4
  const store = createDatabase(':memory:', { team, review: [] }, time)
  const sent: Delivery[] = []
  const pushSend = async (subscription: PushSubscription, raw: string, config: PushConfig) => {
    const payload = JSON.parse(raw) as PushPayload
    if (opts.onSend) await opts.onSend(subscription, payload, config)
    sent.push({ subscription, payload, config })
  }
  const serviceConfig = opts.googleChanges ? {
    ownerDoctor: 'a',
    ownerEmail: 'a@example.org',
    clientEmail: 'publisher@sample.iam.gserviceaccount.com',
    privateKey: 'sample-key',
    namespace: 'push-test',
    installationId: store.installationId,
    calendars: {
      a: 'a@group.calendar.google.com',
      b: 'b@group.calendar.google.com',
      c: 'c@group.calendar.google.com'
    }
  } : undefined
  let emitted = false
  const { app, tick } = await buildApp({
    store, origin, now: () => time, demo: false,
    push: opts.push,
    pushSend,
    config: serviceConfig,
    send: opts.googleChanges ? async (_cfg, _team, _events, _api, inbox) => {
      if (!emitted && opts.googleChanges) {
        emitted = true
        inbox?.onChanges?.(opts.googleChanges)
      }
      return { sharedDoctors: ['a', 'b', 'c'] }
    } : undefined
  })
  t.after(async () => { await app.close(); store.close() })
  const hash = await makeVerifier(randomUUID())
  for (const doctor of team.doctors) store.setPassword(doctor.id, hash)
  function member(actor: string) {
    const cookie = '__Host-cw_team=' + store.startSession(actor, time)
    const get = (url: string) => app.inject({ url, headers: { host, cookie } })
    const post = (url: string, payload: object = {}, key: string = randomUUID()) => app.inject({
      url, method: 'POST', headers: { host, origin, cookie, 'x-callweek-actor': actor, 'idempotency-key': key }, payload
    })
    return { cookie, get, post }
  }
  return { app, tick, store, sent, member }
}

test('pushSettings parses VAPID configuration and rejects partial or malformed settings', () => {
  assert.equal(pushSettings({}), undefined)
  assert.throws(() => pushSettings({ CALLWEEK_VAPID_PUBLIC: 'pub' }), /Set both CALLWEEK_VAPID_PUBLIC and CALLWEEK_VAPID_PRIVATE/)
  assert.throws(() => pushSettings({ CALLWEEK_VAPID_PRIVATE: 'priv' }), /Set both CALLWEEK_VAPID_PUBLIC and CALLWEEK_VAPID_PRIVATE/)
  assert.deepEqual(
    pushSettings({ CALLWEEK_VAPID_PUBLIC: ' pub ', CALLWEEK_VAPID_PRIVATE: ' priv ' }),
    { publicKey: 'pub', privateKey: 'priv', subject: 'mailto:notifications@callweek.invalid' }
  )
  assert.deepEqual(
    pushSettings({ CALLWEEK_VAPID_PUBLIC: 'pub', CALLWEEK_VAPID_PRIVATE: 'priv', CALLWEEK_VAPID_SUBJECT: 'https://call.example.org' }),
    { publicKey: 'pub', privateKey: 'priv', subject: 'https://call.example.org' }
  )
  assert.throws(
    () => pushSettings({ CALLWEEK_VAPID_PUBLIC: 'pub', CALLWEEK_VAPID_PRIVATE: 'priv', CALLWEEK_VAPID_SUBJECT: 'http://insecure.example' }),
    /mailto: or https:\/\//
  )
})

test('push subscription CRUD, validation, actor isolation, test push and zero secret leaks', async t => {
  const { member, sent } = await fixture(t, { push: vapid })
  const a = member('a'), b = member('b')

  assert.deepEqual((await a.get('/api/push/config')).json(), {
    enabled: true, publicKey: vapid.publicKey, endpoints: []
  })

  // Validation rejects non-HTTPS, invalid keys, extra fields, oversized endpoints
  for (const bad of [
    { endpoint: 'http://insecure.example/1', keys: { p256dh: 'abc', auth: 'def' } },
    { endpoint: 'https://push.example.org/' + 'x'.repeat(2050), keys: { p256dh: 'abc', auth: 'def' } },
    { endpoint: 'https://push.example.org/1', keys: { p256dh: 'bad key!', auth: 'def' } },
    { endpoint: 'https://push.example.org/1', keys: { p256dh: 'abc', auth: 'def' }, extra: true }
  ]) {
    assert.equal((await a.post('/api/push/subscribe', bad)).statusCode, 400)
  }

  const subA = subFor('a'), subB = subFor('b')
  assert.equal((await a.post('/api/push/subscribe', subA)).statusCode, 200)
  assert.equal((await b.post('/api/push/subscribe', subB)).statusCode, 200)
  assert.deepEqual((await a.get('/api/push/config')).json().endpoints, [subA.endpoint])
  assert.deepEqual((await b.get('/api/push/config')).json().endpoints, [subB.endpoint])

  // Doctor B cannot unsubscribe Doctor A's endpoint
  assert.equal((await b.post('/api/push/unsubscribe', { endpoint: subA.endpoint })).statusCode, 200)
  assert.deepEqual((await a.get('/api/push/config')).json().endpoints, [subA.endpoint])

  // Test notification delivers only to caller's devices
  const testRes = await a.post('/api/push/test', {})
  assert.equal(testRes.statusCode, 200)
  assert.deepEqual(testRes.json(), { ok: true, sent: 1 })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].subscription.endpoint, subA.endpoint)
  assert.equal(sent[0].payload.url, '/')

  // Endpoints, keys, and VAPID private key never leak into /api/state or /api/export
  for (const url of ['/api/state', '/api/export']) {
    const body = (await a.get(url)).body
    assert.doesNotMatch(body, /push\.example\.org|p256dh|auth_a_1|ExamplePrivateKeySecret/)
  }

  // Own unsubscribe removes endpoint
  assert.equal((await a.post('/api/push/unsubscribe', { endpoint: subA.endpoint })).statusCode, 200)
  assert.deepEqual((await a.get('/api/push/config')).json().endpoints, [])
})

test('actions notify affected doctors (excluding actor) on propose/urgent/approve/decline/withdraw without duplicates', async t => {
  const { member, sent } = await fixture(t, { push: vapid })
  const a = member('a'), b = member('b'), c = member('c')
  await a.post('/api/push/subscribe', subFor('a'))
  await b.post('/api/push/subscribe', subFor('b'))
  await c.post('/api/push/subscribe', subFor('c'))

  const leg1: Leg = { from: 'a', to: 'b', start, end: start + 24 * hour }
  const urgentTrade: Proposal = { kind: 'trade', legs: [leg1], note: 'Private family note', urgent: true }
  const key = randomUUID()
  assert.equal((await a.post('/api/actions', { type: 'propose', proposal: urgentTrade }, key)).statusCode, 200)
  // Idempotent replay should NOT send a second push
  assert.equal((await a.post('/api/actions', { type: 'propose', proposal: urgentTrade }, key)).statusCode, 200)
  await new Promise(resolve => setImmediate(resolve))

  const req1Id = (await b.get('/api/state')).json().requests[0].id
  assert.equal(sent.length, 1)
  assert.equal(sent[0].subscription.endpoint, subFor('b').endpoint)
  assert.match(sent[0].payload.title, /^Urgent: Ari requested call coverage/)
  assert.equal(sent[0].payload.url, '/?request=' + req1Id)
  assert.doesNotMatch(JSON.stringify(sent[0].payload), /Private family note/)

  // Approve notifies requester (a), not approver (b)
  assert.equal((await b.post('/api/actions', { type: 'approve', id: req1Id })).statusCode, 200)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(sent.length, 2)
  assert.equal(sent[1].subscription.endpoint, subFor('a').endpoint)
  assert.match(sent[1].payload.title, /approved/i)
  assert.equal(sent[1].payload.url, '/?request=' + req1Id)

  // Decline notifies requester (a), not decliner (c)
  const leg2: Leg = { from: 'a', to: 'c', start: start + 24 * hour, end: start + 48 * hour }
  assert.equal((await a.post('/api/actions', { type: 'propose', proposal: { kind: 'trade', legs: [leg2], note: '' } })).statusCode, 200)
  await new Promise(resolve => setImmediate(resolve))
  const req2Id = (await c.get('/api/state')).json().requests[1].id
  assert.equal(sent.length, 3)
  assert.equal(sent[2].subscription.endpoint, subFor('c').endpoint)
  assert.doesNotMatch(sent[2].payload.title, /^Urgent:/)

  assert.equal((await c.post('/api/actions', { type: 'decline', id: req2Id })).statusCode, 200)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(sent.length, 4)
  assert.equal(sent[3].subscription.endpoint, subFor('a').endpoint)
  assert.match(sent[3].payload.title, /Cam declined request/)
  assert.equal(sent[3].payload.url, '/?request=' + req2Id)

  // Withdraw notifies affected colleague (b), not requester (a)
  const leg3: Leg = { from: 'a', to: 'b', start: start + 48 * hour, end: start + 72 * hour }
  assert.equal((await a.post('/api/actions', { type: 'propose', proposal: { kind: 'trade', legs: [leg3], note: '' } })).statusCode, 200)
  await new Promise(resolve => setImmediate(resolve))
  const req3Id = (await a.get('/api/state')).json().requests[2].id
  assert.equal(sent.length, 5)
  assert.equal((await a.post('/api/actions', { type: 'withdraw', id: req3Id })).statusCode, 200)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(sent.length, 6)
  assert.equal(sent[5].subscription.endpoint, subFor('b').endpoint)
  assert.match(sent[5].payload.title, /Ari withdrew request/)
  assert.equal(sent[5].payload.url, '/?request=' + req3Id)
})

test('410/404 responses prune stale subscriptions automatically and 500 failures never throw', async t => {
  const gone = subFor('a', 'gone')
  const ok = subFor('a', 'ok')
  const failing = subFor('b', 'err')
  const { member, sent, store } = await fixture(t, {
    push: vapid,
    onSend: async sub => {
      if (sub.endpoint === gone.endpoint) throw Object.assign(new Error('Gone'), { statusCode: 410 })
      if (sub.endpoint === failing.endpoint) throw Object.assign(new Error('Upstream error'), { statusCode: 500 })
    }
  })
  const a = member('a'), b = member('b')
  await a.post('/api/push/subscribe', gone)
  await a.post('/api/push/subscribe', ok)
  await b.post('/api/push/subscribe', failing)

  const resA = await a.post('/api/push/test', {})
  assert.equal(resA.statusCode, 200)
  assert.deepEqual(resA.json(), { ok: true, sent: 1 })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].subscription.endpoint, ok.endpoint)
  assert.deepEqual(store.pushEndpoints('a'), [ok.endpoint])

  // 500 error does not crash and does not delete subscription
  const resB = await b.post('/api/push/test', {})
  assert.equal(resB.statusCode, 200)
  assert.deepEqual(resB.json(), { ok: true, sent: 0 })
  assert.deepEqual(store.pushEndpoints('b'), [failing.endpoint])
})

test('Google Calendar changes notify only affected doctors on new detections and disabled/demo modes no-op', async t => {
  const change: GoogleChange = {
    id: randomUUID(), doctor: 'b', detectedAt: start,
    before: { start, end: start + 24 * hour }, after: { start: start + hour, end: start + 24 * hour }
  }
  const { member, tick, sent } = await fixture(t, { push: vapid, googleChanges: [change] })
  await member('a').post('/api/push/subscribe', subFor('a'))
  await member('b').post('/api/push/subscribe', subFor('b'))

  await tick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].subscription.endpoint, subFor('b').endpoint)
  assert.deepEqual(sent[0].payload, {
    title: 'Google Calendar change',
    body: 'Review your calendar edit in Callweek.',
    url: '/?open=history',
    tag: 'google-' + change.id
  })

  // Second tick does not re-notify
  await tick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(sent.length, 1)

  // Disabled push config gracefully no-ops
  const disabled = await fixture(t, { push: undefined })
  const aDisabled = disabled.member('a')
  assert.deepEqual((await aDisabled.get('/api/push/config')).json(), { enabled: false, publicKey: null, endpoints: [] })
  await aDisabled.post('/api/push/subscribe', subFor('a'))
  assert.deepEqual((await aDisabled.post('/api/push/test', {})).json(), { ok: true, sent: 0 })
  assert.equal(disabled.sent.length, 0)

  // Demo mode exposes no push routes
  const demoStore = demo(start)
  t.after(() => demoStore.close())
  const { app: demoApp } = await buildApp({ store: demoStore, demo: true, origin, now: () => start })
  t.after(() => demoApp.close())
  const demoCookie = '__Host-cw_team=' + demoStore.startSession(demoStore.team.doctors[0].id, start)
  assert.equal((await demoApp.inject({ url: '/api/push/config', headers: { host, cookie: demoCookie } })).statusCode, 404)
  assert.equal((await demoApp.inject({
    url: '/api/push/subscribe', method: 'POST',
    headers: { host, origin, cookie: demoCookie, 'x-callweek-actor': demoStore.team.doctors[0].id }, payload: subFor('a')
  })).statusCode, 404)
})

test('collectGoogleChanges returns only newly inserted changes and deduplicates repeated observations', async t => {
  const store = createDatabase(':memory:', { team, review: [] }, start)
  t.after(() => store.close())
  const events = calendarEvents(team, [
    { doctor: 'a', start, end: start + 7 * 24 * hour },
    { doctor: 'b', start: start + 7 * 24 * hour, end: start + 14 * 24 * hour }
  ])
  const target = { doctor: 'b', id: 'b@group.calendar.google.com', namespace: 'dedupe', path: '/calendars/b' }
  const api = async () => ({
    items: [{
      id: 'user-added-1',
      summary: 'On call',
      status: 'confirmed',
      organizer: { self: true },
      start: { date: '2030-01-08' },
      end: { date: '2030-01-09' }
    }]
  })
  const first = await collectGoogleChanges({ db: store.db, now: () => start }, api, team, target, [], events)
  assert.equal(first.length, 1)
  assert.equal(first[0].doctor, 'b')
  const second = await collectGoogleChanges({ db: store.db, now: () => start + 1000 }, api, team, target, [], events)
  assert.deepEqual(second, [])
})
