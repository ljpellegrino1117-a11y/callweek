import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { calendarEvents, syncGoogle, type CalendarApi, type GoogleConfig } from '../server/google.ts'
import { checkTargets } from '../server/google/api.ts'
import { publisher } from '../server/publication.ts'
import { createDatabase } from '../server/store.ts'
import type { Team } from '../shared/types.ts'

const team: Team = {
  name: 'Harbor Clinic', zone: 'America/Chicago', handoff: '07:00', anchor: '2031-02-03',
  doctors: [
    { id: 'a', name: 'Ari', color: 'blue' },
    { id: 'b', name: 'Bea', color: 'violet' },
    { id: 'c', name: 'Cam', color: 'teal' }
  ]
}
const config: GoogleConfig = {
  clientId: 'fake', clientSecret: 'fake', refreshToken: 'fake', namespace: 'test-only',
  accounts: { a: 'a@example.org', b: 'b@example.org', c: 'c@example.org' },
  calendars: {
    a: 'a@group.calendar.google.com', b: 'b@group.calendar.google.com', c: 'c@group.calendar.google.com'
  }
}
const start = Date.parse('2031-02-03T07:00:00-06:00')
const week = 7 * 86_400_000
const events = (split = start + week) => calendarEvents(team, [
  { doctor: 'a', start, end: split }, { doctor: 'b', start: split, end: start + week * 2 }
])

type Item = {
  id: string; etag: string; summary: string
  start: { date: string }; end: { date: string }
  transparency: string; visibility: string; reminders: { useDefault: boolean }
  extendedProperties: { private: { callweek: string; startMs: string; endMs: string } }
  attendees?: unknown[]
}

function fake() {
  const acl = Object.values(config.accounts).map((value, i) => ({
    role: i === 0 ? 'owner' : 'reader', scope: { type: 'user', value }
  }))
  const data = new Map<string, Item[]>()
  for (const id of Object.values(config.calendars)) data.set(id, [])
  const state = {
    writes: [] as string[], failAt: 0, reads: 0, primary: false, calendars: 0,
    acl, missWrite: false, stale: false, disconnect: false, concurrent: false,
    a: data.get(config.calendars.a)!, b: data.get(config.calendars.b)!, c: data.get(config.calendars.c)!
  }
  let version = 0
  const api: CalendarApi = async (method, path, body, etag) => {
    const url = new URL(path, 'https://example.org')
    const parts = url.pathname.split('/').map(decodeURIComponent)
    const params = url.searchParams
    if (parts[3] === 'calendarList') {
      assert.equal(method, 'GET')
      return { id: parts[4], primary: state.primary, dataOwner: config.accounts.a, accessRole: 'owner' }
    }
    const [, collection, calendar, kind, id] = parts
    assert.equal(collection, 'calendars')
    const items = data.get(calendar)
    assert.ok(items)
    if (method === 'GET') {
      if (!kind) {
        state.calendars++
        const doctor = team.doctors.find(d => config.calendars[d.id] === calendar)!
        return { id: calendar, summary: 'Callweek · ' + doctor.name, timeZone: team.zone }
      }
      const page = params.get('pageToken')
      assert.ok(!page || page === 'p+2')
      if (kind === 'acl') {
        const rules = calendar === config.calendars.c ? state.acl : acl
        return page ? { items: rules.slice(1) } : { items: rules.slice(0, 1), nextPageToken: 'p+2' }
      }
      assert.equal(kind, 'events')
      assert.equal(params.get('privateExtendedProperty'), 'callweek=' + config.namespace)
      state.reads++
      return page ? { items: structuredClone(items) } : { items: [], nextPageToken: 'p+2' }
    }
    assert.equal(kind, 'events')
    assert.equal(params.get('sendUpdates'), 'none')
    state.writes.push(method)
    if (state.writes.length === state.failAt) throw new Error('interrupted write')
    assert.ok(!body || !('attendees' in body))
    if (state.missWrite) return {}
    const next = { ...structuredClone(body), etag: '"' + (++version) + '"' } as Item
    if (method === 'POST') {
      assert.match(next.id, /^[0-9a-v]{5,1024}$/)
      assert.ok(!items.some(item => item.id === next.id))
      items.push(next)
      if (state.concurrent) items.push({ ...next, id: next.id.slice(0, -32) + 'f'.repeat(32) })
    } else {
      const index = items.findIndex(item => item.id === id)
      assert.ok(index >= 0)
      assert.equal(etag, items[index].etag)
      if (state.stale) throw new Error('412')
      if (method === 'DELETE') items.splice(index, 1)
      else items[index] = { ...items[index], ...next }
    }
    if (state.disconnect) throw new Error('lost response')
    return next
  }
  return { state, api, sync: (plan = events(), credentials = config) => syncGoogle(credentials, team, plan, api) }
}

const service = {
  namespace: config.namespace, calendars: config.calendars, ownerDoctor: 'a', ownerEmail: config.accounts.a,
  clientEmail: 'publisher@sample.iam.gserviceaccount.com', privateKey: 'fixture'
}
const writer = { scope: { type: 'user', value: service.clientEmail }, role: 'writer' }

function pendingRoster(t: TestContext) {
  const store = createDatabase(':memory:', {team, review: [{
    id: 'prior', title: 'Prior swap', detail: '', draft: {
      kind: 'trade', note: '', legs: [{ from: 'a', to: 'b', start, end: start + week }]
    }
  }]}, start)
  t.after(() => store.close())
  return store
}

test('service account checks only metadata until everyone signs and each account has reader access', async t => {
  const { state, api } = fake()
  const readers = state.acl.splice(1, 2, writer)
  const store = pendingRoster(t)
  let now = start
  const pub = publisher({store, now: () => now, demo: false, api, config: {...service, installationId: store.installationId}})
  assert.match(pub.status().message!, /Checking/)
  await pub.refresh()
  assert.equal(state.calendars, 3)
  assert.equal(pub.status().lastSync, null)
  assert.match(pub.status().message!, /connected/)
  assert.doesNotMatch(JSON.stringify(pub.status()), /@|fixture|%40/)
  await pub.refresh()
  assert.equal(state.calendars, 3)
  store.omit('a', 'prior', 0, 'Keep rotation', now)
  for (const actor of ['a', 'b']) store.sign(actor, 1, now)
  store.setPassword('b', 'fixture')
  store.setCalendarAddress('b', config.accounts.b)
  await pub.refresh()
  store.sign('c', 1, now)
  await pub.refresh()
  assert.equal(state.reads, 0)
  store.setPassword('c', 'fixture')
  store.setCalendarAddress('c', config.accounts.c)
  await pub.refresh()
  assert.equal(pub.status().status, 'error')
  assert.deepEqual(pub.status().calendars, [])
  assert.equal(state.reads, 0)
  assert.deepEqual(state.writes, [])
  state.acl.push(...readers)
  now += 15_000
  await pub.refresh()
  assert.equal(pub.status().status, 'current')
  assert.equal(pub.status().calendars.length, 3)
  assert.ok(state.writes.length)
  const writes = state.writes.length
  store.setCalendarAddress('b', 'changed@example.org')
  await pub.refresh()
  assert.equal(pub.status().status, 'error')
  assert.deepEqual(pub.status().calendars, [])
  assert.equal(state.writes.length, writes)
})

test('service account rejects swapped targets, owner conflicts, missing writer and unauthorized sharing before event access', async () => {
  const { api, state } = fake()
  const target = { ...service, accounts: config.accounts }
  const [owner, b, c] = state.acl
  for (const invalid of [
    [owner, b, c], [b, c, writer], [owner, b, c, { ...writer, role: 'reader' }],
    [{...owner, role: 'reader'}, {...b, role: 'owner'}, c, writer],
    [owner, b, c, writer, { scope: { type: 'default', value: '' }, role: 'reader' }],
    [owner, b, c, writer, { scope: { type: 'user', value: 'other@example.org' }, role: 'reader' }]
  ]) {
    state.acl.splice(0, state.acl.length, ...invalid)
    await assert.rejects(checkTargets(target, team, api, true))
    await assert.rejects(syncGoogle(target, team, events(), api))
  }
  state.acl.splice(0, state.acl.length, owner, b, c, writer)
  const { a: first, b: second } = config.calendars
  await assert.rejects(syncGoogle({ ...target, calendars: { ...config.calendars, a: second, b: first } }, team, events(), api))
  await assert.rejects(syncGoogle({ ...target, accounts: { ...target.accounts, a: 'other@example.org' } }, team, events(), api))
  await assert.rejects(syncGoogle({ ...target, accounts: { ...target.accounts, c: target.accounts.b } }, team, events(), api))
  await assert.rejects(syncGoogle(target, { ...team, zone: 'America/New_York' }, events(), api))
  assert.equal(state.reads, 0)
  assert.deepEqual(state.writes, [])
})

test('full permissions do not release a draft and an address change during reconciliation stops the write', async t => {
  const { state, api } = fake()
  state.acl.push(writer)
  const store = pendingRoster(t)
  for (const id of ['b', 'c']) {
    store.setPassword(id, 'fixture')
    store.setCalendarAddress(id, config.accounts[id])
  }
  const pub = publisher({store, now: () => start, demo: false, config: {...service, installationId: store.installationId},
    api: async (...args) => {
      if (args[1].includes('/events') && !state.reads) store.setCalendarAddress('b', 'changed@example.org')
      return api(...args)
    }
  })
  await pub.refresh()
  assert.equal(state.reads, 0)
  assert.match(pub.status().message!, /connected/)
  store.omit('a', 'prior', 0, 'Keep rotation', start)
  for (const actor of ['a', 'b', 'c']) store.sign(actor, 1, start)
  await pub.refresh()
  assert.ok(state.reads)
  assert.equal(pub.status().status, 'error')
  assert.deepEqual(state.writes, [])
})

test('Google events are transparent and quiet, read back after writes and unchanged on retry', async () => {
  const { state, sync } = fake()
  await sync()
  assert.deepEqual(state.writes, ['POST', 'POST'])
  assert.ok(state.reads >= 10)
  const first = state.a[0]
  assert.equal(first.transparency, 'transparent')
  assert.equal(first.visibility, 'default')
  assert.equal(first.reminders.useDefault, false)
  assert.deepEqual(first.start, { date: '2031-02-03' })
  assert.deepEqual(first.end, { date: '2031-02-10' })
  assert.equal(state.c.length, 0)
  await sync()
  assert.equal(state.writes.length, 2)
  state.a[0].summary = 'manual edit'
  state.b[0].reminders.useDefault = true
  await sync()
  assert.deepEqual(state.writes.slice(2), ['PATCH', 'PATCH'])
  assert.equal(state.a[0].summary, events()[0].summary)
  assert.equal(state.b[0].reminders.useDefault, false)
})

test('a change keeps the existing logical slot, creates replacement coverage before cleanup and spares unrelated events', async () => {
  const { state, sync } = fake()
  await sync()
  const original = state.a[0].id
  const foreign = { ...state.a[0], id: 'unrelated' }
  const unrelated = structuredClone(state.a[0])
  unrelated.extendedProperties.private.callweek = 'other'
  state.a.push(foreign)
  state.c.push(unrelated)
  const revised = events(start + week - 12 * 3_600_000)
  await sync(revised)
  assert.deepEqual(state.writes.slice(2), ['POST', 'PATCH', 'DELETE'])
  assert.equal(state.a[0].id, original)
  assert.equal(state.a[0].summary, revised[0].summary)
  assert.equal(state.b.length, 1)
  assert.equal(state.b[0].summary, revised[1].summary)
  assert.equal(state.a[1], foreign)
  assert.equal(state.c[0], unrelated)
  await sync(revised)
  assert.equal(state.writes.length, 5)
})

test('a lost insert response converges without duplicates, including after a concurrent copy', async () => {
  const { state, sync } = fake()
  state.disconnect = true
  await assert.rejects(sync())
  assert.equal(state.a.length, 1)
  state.disconnect = false
  await sync()
  assert.deepEqual(state.writes, ['POST', 'POST'])
  const other = fake()
  await other.sync()
  state.a.push(other.state.a[0])
  await sync()
  assert.equal(state.a.length, 1)
  assert.equal(state.writes.at(-1), 'DELETE')
})

test('a simultaneous insert discovered on readback is reported until duplicates are resolved', async () => {
  const { state, sync } = fake()
  state.concurrent = true
  await assert.rejects(sync())
  state.concurrent = false
  await sync()
  assert.equal(state.a.length, 1)
  assert.equal(state.b.length, 1)
})

test('no stale deletion when a write fails readback or an edit loses its precondition', async () => {
  const { state, sync } = fake()
  await sync()
  const revised = events(start + week - 12 * 3_600_000)
  state.missWrite = true
  await assert.rejects(sync(revised))
  assert.deepEqual(state.writes.slice(2), ['POST'])
  state.missWrite = false
  state.stale = true
  await assert.rejects(sync(revised))
  assert.ok(!state.writes.includes('DELETE'))
  state.stale = false
  await sync(revised)
  assert.equal(state.b.length, 1)
  assert.equal(state.b[0].summary, revised[1].summary)
})

test('an interrupted weekend transfer preserves coverage until both changed boundaries are verified', async () => {
  const { state, sync } = fake()
  await sync()
  const friday = start + week - 60 * 3_600_000
  const tuesday = start + week + 86_400_000
  const revised = calendarEvents(team, [
    { doctor: 'a', start, end: friday },
    { doctor: 'b', start: friday, end: tuesday },
    { doctor: 'c', start: tuesday, end: start + week * 2 }
  ])
  state.failAt = state.writes.length + 2
  await assert.rejects(sync(revised), /interrupted write/)
  const intervals = () => [...state.a, ...state.b, ...state.c].map(item => {
    const { startMs, endMs } = item.extendedProperties.private
    return [Number(startMs), Number(endMs)]
  }).sort(([a], [b]) => a - b)
  let covered = start
  for (const [from, to] of intervals()) {
    assert.ok(from <= covered, 'uncovered handoff during outage')
    covered = Math.max(covered, to)
  }
  assert.equal(covered, start + week * 2)
  await sync(revised)
  assert.deepEqual(intervals(), revised.map(e => [e.start, e.end]))
  const writes = state.writes.length
  await sync(revised)
  assert.equal(state.writes.length, writes)
})

test('one calendar can extend a shift before reducing a different shift on that calendar', async () => {
  const { state, sync } = fake()
  const schedule = (delta: number) => calendarEvents(team, [
    { doctor: 'a', start, end: start + week - delta },
    { doctor: 'b', start: start + week - delta, end: start + 2 * week },
    { doctor: 'a', start: start + 2 * week, end: start + 3 * week + delta },
    { doctor: 'b', start: start + 3 * week + delta, end: start + 4 * week }
  ])
  await sync(schedule(0))
  const changed = schedule(86_400_000)
  state.failAt = state.writes.length + 2
  await assert.rejects(sync(changed), /interrupted write/)
  assert.equal(state.a[0].end.date, schedule(0)[0].endDate)
  assert.equal(state.a[1].end.date, changed[2].endDate)
  await sync(changed)
  assert.equal(state.a[0].end.date, changed[0].endDate)
  assert.equal(state.b.length, 2)
})

test('completely separate history is preserved and a cut through existing coverage fails closed', async () => {
  const { state, sync } = fake()
  const prior = calendarEvents(team, [{ doctor: 'c', start: start - week, end: start }])
  await sync(prior)
  await sync()
  assert.equal(state.c.length, 1)
  await assert.rejects(sync(calendarEvents(team, [{ doctor: 'b', start: start + 60_000, end: start + week }])))
  assert.deepEqual(state.writes, ['POST', 'POST', 'POST'])
})

test('invalid mapping, primary calendar, broken coverage, guests or unsafe ACL prevent any writes', async () => {
  const { state, sync } = fake()
  for (const id of ['primary', 'other@example.org', config.calendars.b]) {
    await assert.rejects(sync(events(), { ...config, calendars: { ...config.calendars, a: id } }))
  }
  await assert.rejects(sync(events(), { ...config, accounts: { ...config.accounts, c: config.accounts.a } }))
  await assert.rejects(sync(events(), { ...config, namespace: '' }))
  await assert.rejects(sync([]))
  const broken = events()
  broken[0].end--
  await assert.rejects(sync(broken))
  state.primary = true
  await assert.rejects(sync())
  state.primary = false
  const valid = state.acl
  for (const type of ['default', 'domain', 'group', 'user']) {
    state.acl = [...valid, { scope: { type, value: 'outside@example.org' }, role: 'reader' }]
    await assert.rejects(sync())
  }
  state.acl = valid.slice(0, 2)
  await assert.rejects(sync())
  state.acl = [...valid.slice(0, 2), { ...valid[2], role: 'writer' }]
  await assert.rejects(sync())
  assert.deepEqual(state.writes, [])
  state.acl = valid
  await sync()
  state.b[0].attendees = [{ email: 'outside@example.org' }]
  await assert.rejects(sync(events(start + week - 60_000)))
  assert.equal(state.writes.length, 2)
})
