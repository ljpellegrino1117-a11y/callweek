import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { calendarEvents, syncGoogle, type CalendarApi, type GoogleConfig } from '../server/google.ts'
import { checkTargets } from '../server/google/api.ts'
import { listGoogleChanges, resolveGoogleChange } from '../server/google/inbox.ts'
import { publisher } from '../server/publication.ts'
import { createDatabase, openDatabase } from '../server/store.ts'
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
  start: { date?: string; dateTime?: string }; end: { date?: string; dateTime?: string }
  transparency: string; visibility: string; reminders: { useDefault: boolean }
  extendedProperties: { private: { callweek: string; startMs: string; endMs: string } }
  attendees?: unknown[]
}

function fake(dedicated = false) {
  const acl = Object.values(config.accounts).map((value, i) => ({
    role: i === 0 ? 'owner' : 'reader', scope: { type: 'user', value }
  }))
  const data = new Map<string, Item[]>()
  for (const id of Object.values(config.calendars)) data.set(id, [])
  const state = {
    writes: [] as string[], failAt: 0, reads: 0, primary: false, calendars: 0,
    additions: [] as unknown[], transform: (rules: typeof acl) => rules,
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
        const base = calendar === config.calendars.c ? state.acl : acl
        const editor = config.accounts[calendar.split('@')[0]]
        const roles = dedicated ? base.map(r => r.role === 'reader' && r.scope.value === editor
          ? { ...r, role: 'writer' } : r) : base
        const rules = state.transform([{ role: 'owner', scope: { type: 'user', value: calendar } }, ...roles])
        return page ? { items: rules.slice(1) } : { items: rules.slice(0, 1), nextPageToken: 'p+2' }
      }
      assert.equal(kind, 'events')
      state.reads++
      if (params.has('q')) {
        assert.ok(dedicated)
        assert.equal(params.get('q'), 'On call')
        assert.ok(params.get('timeMin') && params.get('timeMax'))
        assert.doesNotMatch(params.get('fields')!, /email|description/)
        return calendar === config.calendars.a ? { items: state.additions } : { kind: 'calendar#events' }
      }
      assert.equal(params.get('privateExtendedProperty'), 'callweek=' + config.namespace)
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

test('service account gates drafts on signoff, then publishes immediately and tracks sharedDoctors incrementally', async t => {
  const { state, api } = fake(true)
  const readers = state.acl.splice(1, 2, writer)
  const store = pendingRoster(t)
  let now = start
  const pub = publisher({store, now: () => now, demo: false, api, config: {...service, installationId: store.installationId}})
  assert.match(pub.status().message!, /Checking/)
  await pub.refresh()
  assert.equal(state.calendars, 3)
  assert.equal(pub.status().lastSync, null)
  assert.deepEqual(pub.status().sharedDoctors, ['a'])
  assert.deepEqual(pub.status().addressSavedDoctors, [])
  assert.match(pub.status().message!, /connected/)
  assert.doesNotMatch(JSON.stringify(pub.status()), /@|fixture|%40/)
  await pub.refresh()
  assert.equal(state.calendars, 3)
  store.omit('a', 'prior', 0, 'Keep rotation', now)
  for (const actor of ['a', 'b']) store.sign(actor, 1, now)
  store.setPassword('b', 'fixture')
  store.setCalendarAddress('b', config.accounts.b)
  await pub.refresh()
  assert.equal(state.reads, 0)
  assert.deepEqual(state.writes, [])
  assert.deepEqual(pub.status().sharedDoctors, ['a'])
  assert.deepEqual(pub.status().addressSavedDoctors, ['b'])
  store.sign('c', 1, now)
  await pub.refresh()
  assert.equal(pub.status().mode, 'google')
  assert.equal(pub.status().status, 'current')
  assert.equal(pub.status().calendars.length, 3)
  assert.deepEqual(pub.status().sharedDoctors, ['a'])
  assert.deepEqual(pub.status().addressSavedDoctors, ['b'])
  assert.ok(state.writes.length)
  store.setPassword('c', 'fixture')
  store.setCalendarAddress('c', config.accounts.c)
  await pub.refresh()
  assert.equal(pub.status().status, 'current')
  assert.deepEqual(pub.status().sharedDoctors, ['a'])
  assert.deepEqual(pub.status().addressSavedDoctors, ['b', 'c'])
  state.acl.push(...readers)
  const reads = state.reads
  const original = state.a[0].start.date!
  state.a[0].start = { date: state.a[0].end.date! }
  state.a[0].end = { date: new Date(Date.parse(state.a[0].start.date!) + week).toISOString().slice(0, 10) }
  now += 59_999
  await pub.refresh()
  assert.equal(state.reads, reads)
  now++
  await pub.refresh()
  assert.equal(pub.status().status, 'current')
  assert.deepEqual(pub.status().sharedDoctors, ['a', 'b', 'c'])
  assert.equal(listGoogleChanges(store.db).length, 1)
  assert.equal(state.a[0].start.date, original)
  const writes = state.writes.length
  store.setCalendarAddress('b', 'changed@example.org')
  await pub.refresh()
  assert.equal(pub.status().status, 'error')
  assert.deepEqual(pub.status().calendars, [])
  assert.equal(pub.status().sharedDoctors, undefined)
  assert.equal(state.writes.length, writes)
})

test('imported roster publishes on first tick with only owner email and joins colleagues once all calendar ACLs match', async t => {
  const store = pendingRoster(t)
  store.importAgreements({
    installationId: store.installationId, setup: store.setup, organizer: 'a', notes: { prior: 'Agreed earlier.' }
  }, start)
  const extraAcl = new Map<string, { role: string; scope: { type: string; value: string } }[]>([
    [config.calendars.a, []], [config.calendars.b, []], [config.calendars.c, []]
  ])
  const { state, api: baseApi } = fake(true)
  state.acl.splice(1, 2, writer)
  const api: CalendarApi = async (method, path, body, etag) => {
    const result = await baseApi(method, path, body, etag)
    if (method === 'GET' && path.includes('/acl') && !path.includes('pageToken=')) {
      const cal = decodeURIComponent(path.split('/')[1])
      const extras = extraAcl.get(cal) ?? []
      const page = result as { items: unknown[]; nextPageToken?: string }
      return { ...page, items: [...page.items, ...extras] }
    }
    return result
  }
  let now = start
  const pub = publisher({store, now: () => now, demo: false, api, config: {...service, installationId: store.installationId}})
  await pub.refresh()
  assert.equal(pub.status().mode, 'google')
  assert.equal(pub.status().status, 'current')
  assert.equal(pub.status().calendars.length, 3)
  assert.deepEqual(pub.status().sharedDoctors, ['a'])
  assert.deepEqual(pub.status().addressSavedDoctors, [])
  assert.ok(state.writes.length > 0)
  assert.equal(state.b.some(e => e.extendedProperties.private.startMs === String(start)), true)

  // Colleague saves email before Google calendars are shared: sync stays healthy.
  store.setPassword('b', 'fixture')
  store.setCalendarAddress('b', config.accounts.b)
  await pub.refresh()
  assert.equal(pub.status().status, 'current')
  assert.deepEqual(pub.status().sharedDoctors, ['a'])
  assert.deepEqual(pub.status().addressSavedDoctors, ['b'])

  // Partial sharing across only 2 of 3 calendars does NOT add colleague to sharedDoctors yet.
  extraAcl.get(config.calendars.a)!.push({ role: 'reader', scope: { type: 'user', value: config.accounts.b } })
  extraAcl.get(config.calendars.b)!.push({ role: 'writer', scope: { type: 'user', value: config.accounts.b } })
  now += 60_000
  await pub.refresh()
  assert.equal(pub.status().status, 'current')
  assert.deepEqual(pub.status().sharedDoctors, ['a'])

  // Wrong role on colleague's own calendar fails closed with zero writes.
  extraAcl.get(config.calendars.b)![0] = { role: 'reader', scope: { type: 'user', value: config.accounts.b } }
  const writesBeforeError = state.writes.length
  now += 60_000
  await pub.refresh()
  assert.equal(pub.status().status, 'error')
  assert.deepEqual(pub.status().calendars, [])
  assert.equal(state.writes.length, writesBeforeError)

  // Fixing role and sharing the 3rd calendar automatically adds colleague to sharedDoctors.
  extraAcl.get(config.calendars.b)![0] = { role: 'writer', scope: { type: 'user', value: config.accounts.b } }
  extraAcl.get(config.calendars.c)!.push({ role: 'reader', scope: { type: 'user', value: config.accounts.b } })
  now += 60_000
  await pub.refresh()
  assert.equal(pub.status().status, 'current')
  assert.deepEqual(pub.status().sharedDoctors, ['a', 'b'])

  // Unauthorized Google account or public ACL still fails closed with zero writes.
  const writesBeforeIntruder = state.writes.length
  extraAcl.get(config.calendars.a)!.push({ role: 'reader', scope: { type: 'user', value: 'intruder@example.org' } })
  now += 60_000
  await pub.refresh()
  assert.equal(pub.status().status, 'error')
  assert.equal(state.writes.length, writesBeforeIntruder)
  extraAcl.get(config.calendars.a)!.pop()
  extraAcl.get(config.calendars.a)!.push({ role: 'reader', scope: { type: 'default', value: '' } })
  now += 60_000
  await pub.refresh()
  assert.equal(pub.status().status, 'error')
  assert.equal(state.writes.length, writesBeforeIntruder)
})

test('service account rejects swapped targets, owner conflicts, missing writer and unauthorized sharing before event access', async () => {
  const { api, state } = fake(true)
  const target = { ...service, accounts: config.accounts }
  const [owner, b, c] = state.acl
  for (const invalid of [
    [owner, b, c], [b, c, writer], [owner, b, c, { ...writer, role: 'reader' }],
    [{...owner, role: 'reader'}, {...b, role: 'owner'}, c, writer],
    [owner, b, c, writer, { scope: { type: 'default', value: '' }, role: 'reader' }],
    [owner, b, c, writer, { scope: { type: 'user', value: 'other@example.org' }, role: 'reader' }]
  ]) {
    state.acl.splice(0, state.acl.length, ...invalid)
    await assert.rejects(checkTargets(target, team, api))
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

test('allowlisted external readers are strictly read-only, optional per calendar, and excluded from sharedDoctors', async () => {
  const reader = 'spouse@example.org'
  const secondReader = 'partner@example.org'
  const { api: baseApi, state } = fake(true)
  state.acl.push(writer)
  const extraAcl = new Map<string, { role: string; scope: { type: string; value: string } }[]>([
    [config.calendars.a, [{ role: 'reader', scope: { type: 'user', value: reader } }]],
    [config.calendars.b, []],
    [config.calendars.c, []]
  ])
  const api: CalendarApi = async (method, path, body, etag) => {
    const result = await baseApi(method, path, body, etag)
    if (method === 'GET' && path.includes('/acl') && !path.includes('pageToken=')) {
      const cal = decodeURIComponent(path.split('/')[1])
      const extras = extraAcl.get(cal) ?? []
      const page = result as { items: unknown[]; nextPageToken?: string }
      return { ...page, items: [...page.items, ...extras] }
    }
    return result
  }

  const target: GoogleConfig = { ...service, accounts: config.accounts, readers: [reader, secondReader] }

  // Invalid reader entries fail closed before any reads or writes.
  for (const badReaders of [
    ['not-an-email'],
    ['Spouse@Example.org'],
    ['cal@group.calendar.google.com'],
    ['bot@sample.iam.gserviceaccount.com'],
    [service.clientEmail],
    [service.ownerEmail],
    [config.accounts.b],
    [reader, reader]
  ]) {
    await assert.rejects(checkTargets({ ...target, readers: badReaders }, team, api), /Invalid Google Calendar configuration/)
    await assert.rejects(syncGoogle({ ...target, readers: badReaders }, team, events(), api), /Invalid Google Calendar configuration/)
  }

  // Elevated roles on an allowlisted reader fail closed with zero event writes.
  for (const badRole of ['writer', 'owner', 'freeBusyReader']) {
    extraAcl.set(config.calendars.a, [{ role: badRole, scope: { type: 'user', value: reader } }])
    await assert.rejects(checkTargets(target, team, api), /Unexpected Google calendar role/)
    await assert.rejects(syncGoogle(target, team, events(), api), /Unexpected Google calendar role/)
  }

  // Duplicate ACL entry for the same allowlisted reader on one calendar fails closed.
  extraAcl.set(config.calendars.a, [
    { role: 'reader', scope: { type: 'user', value: reader } },
    { role: 'reader', scope: { type: 'user', value: reader } }
  ])
  await assert.rejects(checkTargets(target, team, api), /Unexpected Google calendar account/)
  await assert.rejects(syncGoogle(target, team, events(), api), /Unexpected Google calendar account/)

  // Unlisted users and public/domain/group ACLs still fail closed with zero writes.
  for (const intruder of [
    { role: 'reader', scope: { type: 'user', value: 'intruder@example.org' } },
    { role: 'reader', scope: { type: 'default', value: '' } },
    { role: 'reader', scope: { type: 'domain', value: 'example.org' } },
    { role: 'reader', scope: { type: 'group', value: 'team@example.org' } }
  ]) {
    extraAcl.set(config.calendars.a, [{ role: 'reader', scope: { type: 'user', value: reader } }, intruder])
    await assert.rejects(checkTargets(target, team, api))
    await assert.rejects(syncGoogle(target, team, events(), api))
  }
  assert.equal(state.reads, 0)
  assert.deepEqual(state.writes, [])

  // Valid allowlisted reader on calendar A only (absent from B and C; secondReader absent from all) succeeds.
  extraAcl.set(config.calendars.a, [{ role: 'reader', scope: { type: 'user', value: reader } }])
  const checked = await checkTargets(target, team, api)
  assert.deepEqual(checked.sharedDoctors, ['a', 'b', 'c'])
  const synced = await syncGoogle(target, team, events(), api)
  assert.deepEqual(synced.sharedDoctors, ['a', 'b', 'c'])
  assert.deepEqual(state.writes, ['POST', 'POST'])

  // Desktop OAuth config also honors optional read-only readers per calendar.
  const oauth = fake(false)
  oauth.state.acl = [...oauth.state.acl, { role: 'reader', scope: { type: 'user', value: reader } }]
  const oauthChecked = await checkTargets({ ...config, readers: [reader] }, team, oauth.api)
  assert.deepEqual(oauthChecked.sharedDoctors, ['a', 'b', 'c'])
  await assert.rejects(checkTargets(config, team, oauth.api), /Unexpected Google calendar account/)
})

test('full permissions do not release a draft and an address change during reconciliation stops the write', async t => {
  const { state, api } = fake(true)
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
  const { state, api, sync } = fake()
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
  const oauthChecked = await checkTargets(config, team, api)
  assert.deepEqual(oauthChecked.sharedDoctors, ['a', 'b', 'c'])
  await assert.rejects(checkTargets({ ...config, accounts: { ...config.accounts, b: '' } }, team, api))
  await sync()
  state.b[0].attendees = [{ email: 'outside@example.org' }]
  await assert.rejects(sync(events(start + week - 60_000)))
  assert.equal(state.writes.length, 2)
})

test('only the target itself may have an extra owner rule, and each doctor edits only their calendar', async () => {
  const { state, api } = fake(true)
  state.acl.push(writer)
  const credentials = { ...service, accounts: config.accounts }
  const checked = await checkTargets(credentials, team, api)
  assert.deepEqual(checked.sharedDoctors, ['a', 'b', 'c'])
  for (const transform of [
    (rules: typeof state.acl) => [...rules, rules[0]],
    (rules: typeof state.acl) => [...rules, { role: 'owner', scope: { type: 'user', value: config.calendars.c } }],
    (rules: typeof state.acl) => rules.map(r => r.role === 'reader' ? { ...r, role: 'writer' } : r),
    (rules: typeof state.acl) => rules.map(r => r.scope.value === config.accounts.b ? { ...r, role: 'reader' } : r),
    (rules: typeof state.acl) => rules.map((r, i) => i ? r : { ...r, role: 'writer' })
  ]) {
    state.transform = transform
    await assert.rejects(checkTargets(credentials, team, api))
  }
  assert.equal(state.reads, 0)
})

function liveFixture(t: TestContext) {
  const { state, api } = fake(true)
  state.acl.push(writer)
  const dir = mkdtempSync(join(tmpdir(), 'calendar-inbox-'))
  const file = join(dir, 'calendar.sqlite')
  let store = createDatabase(file, {team, review: []}, start)
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const sync = (plan = events(), provider = api) => syncGoogle({ ...service, accounts: config.accounts },
    team, plan, provider, { db: store.db, now: () => start })
  return {
    state, api, sync, changes: () => listGoogleChanges(store.db),
    get db() { return store.db },
    restart() { store.close(); store = openDatabase(file) }
  }
}

test('all-day moves retain a weekend handoff and survive failed restoration, restart and deletion without repeats', async t => {
  const inbox = liveFixture(t)
  const { state, sync, changes } = inbox
  const friday = start + week - 60 * 3_600_000
  const plan = events(friday)
  assert.deepEqual(changes(), [])
  assert.equal(inbox.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='google_changes'").get(), undefined)
  await sync(plan)
  assert.deepEqual(changes(), [])
  const id = state.b[0].id
  state.b[0].start = { date: '2031-02-08' }
  state.b[0].etag = '"moved"'
  state.stale = true
  await assert.rejects(sync(plan), /412/)
  const [move] = changes()
  assert.equal(move.doctor, 'b')
  assert.equal(move.detectedAt, start)
  assert.deepEqual(move.before, { start: friday, end: start + 2 * week })
  assert.deepEqual(move.after, { start: friday + 86_400_000, end: start + 2 * week })
  assert.equal(resolveGoogleChange(inbox.db, move.id, 'b', start + 1, 'request'), true)
  assert.equal(resolveGoogleChange(inbox.db, move.id, 'c', start + 2), false)
  inbox.restart()
  state.stale = false
  await sync(plan)
  assert.equal(state.b[0].start.date, plan[1].startDate)
  assert.equal(state.b[0].id, id)
  assert.deepEqual(changes(), [{ ...move, resolution: { actor: 'b', at: start + 1, requestId: 'request' } }])
  state.b.pop()
  state.disconnect = true
  await assert.rejects(sync(plan), /lost response/)
  state.disconnect = false
  inbox.restart()
  await sync(plan)
  await sync(plan)
  assert.notEqual(state.b[0].id, id)
  assert.equal(changes().length, 2)
  const deletion = changes()[0]
  assert.deepEqual(deletion.before, move.before)
  assert.equal(deletion.after, undefined)
  assert.equal(resolveGoogleChange(inbox.db, deletion.id, 'b', start + 3), true)
  assert.deepEqual(changes()[0].resolution, { actor: 'b', at: start + 3 })
  assert.equal(resolveGoogleChange(inbox.db, 'missing', 'b', start), false)
  assert.throws(() => inbox.db.exec('DELETE FROM google_changes'), /Append only/)
  assert.throws(() => inbox.db.exec('UPDATE google_resolutions SET entry=NULL'), /Append only/)
})

test('moving one 8 AM duty day in Google preserves both 8 AM handoffs', async t => {
  const { state, sync, changes } = liveFixture(t)
  const before = { start: start + 3_600_000, end: start + 25 * 3_600_000 }
  const plan = calendarEvents(team, [
    { doctor: 'a', ...before }, { doctor: 'b', start: before.end, end: start + week }
  ])
  await sync(plan)
  assert.equal(state.a[0].end.date, '2031-02-04')
  assert.equal(state.b[0].start.date, '2031-02-04')
  state.a[0].start = { date: '2031-02-04' }
  state.a[0].end = { date: '2031-02-05' }
  state.a[0].etag = '"moved"'
  await sync(plan)
  await sync(plan)
  assert.equal(changes().length, 1)
  assert.deepEqual(changes()[0].before, before)
  assert.deepEqual(changes()[0].after, { start: before.start + 86_400_000, end: before.end + 86_400_000 })
  assert.equal(state.a[0].end.date, '2031-02-04')
})

test('a resized all-day bar that collapses a partial shift uses handoff times without blocking other calendars', async t => {
  const { state, sync, changes } = liveFixture(t)
  const before = { start: start + 5 * 3_600_000, end: start + 29 * 3_600_000 }
  const plan = calendarEvents(team, [
    { doctor: 'a', ...before }, { doctor: 'b', start: before.end, end: start + week }
  ])
  await sync(plan)
  assert.equal(state.a[0].end.date, '2031-02-05')
  state.a[0].end = { date: '2031-02-04' }
  state.a[0].etag = '"resized"'
  state.b[0].summary = 'manual edit'
  await sync(plan)
  assert.equal(state.a[0].end.date, '2031-02-05')
  assert.equal(state.b[0].summary, plan[1].summary)
  await sync(plan)
  assert.equal(changes().length, 1)
  assert.deepEqual(changes()[0].before, before)
  assert.deepEqual(changes()[0].after, { start, end: start + 86_400_000 })
})

test('timed edits are captured by revision and a concurrent edit must be seen before repair', async t => {
  const { state, sync, changes, api } = liveFixture(t)
  await sync()
  const event = state.a[0]
  event.start = { dateTime: '2031-02-03T13:45:00Z' }
  event.end = { dateTime: '2031-02-05T07:15:00-06:00' }
  event.etag = '"first"'
  await assert.rejects(sync(events(), async (...args) => {
    if (args[0] === 'PATCH') {
      assert.equal(args[3], event.etag)
      event.start = { dateTime: '2031-02-03T14:15:00Z' }
      event.etag = '"second"'
      throw new Error('412')
    }
    return api(...args)
  }), /412/)
  await sync()
  await sync()
  assert.deepEqual(changes().map(r => r.after), [
    { start: start + 75 * 60_000, end: start + 2 * 86_400_000 + 15 * 60_000 },
    { start: start + 45 * 60_000, end: start + 2 * 86_400_000 + 15 * 60_000 }
  ])
  assert.equal(state.a[0].start.date, '2031-02-03')
})

test('only explicit new On call markers enter the inbox, without importing personal details or changing originals', async t => {
  const { state, sync, changes } = liveFixture(t)
  const marker = {
    id: 'manual', summary: 'On call', status: 'confirmed', organizer: { self: true, email: 'private@example.org' },
    start: { date: '2031-02-10' }, end: { date: '2031-02-11' }, description: 'private details'
  }
  state.additions = [marker, { ...marker, id: 'timed',
    start: { dateTime: '2031-02-10T17:00:00Z' }, end: { dateTime: '2031-02-10T18:30:00Z' }
  }, ...[{ summary: 'On call today' }, { organizer: { self: false } }, { attendees: [{}] },
    { status: 'cancelled' }, { recurringEventId: 'another' }, { recurrence: ['daily'] },
    { eventType: 'focusTime' }, { attendeesOmitted: true }].map((patch, i) => ({ ...marker, id: 'other' + i, ...patch }))]
  const original = structuredClone(state.additions)
  await sync()
  await sync()
  assert.equal(changes().length, 2)
  assert.deepEqual(changes().map(c => c.after), [
    { start: start + week + 4 * 3_600_000, end: start + week + 5.5 * 3_600_000 },
    { start: start + week, end: start + week + 86_400_000 }
  ])
  assert.ok(changes().every(c => !c.before && c.doctor === 'a'))
  assert.doesNotMatch(JSON.stringify(changes()), /@|private|manual|description|summary/)
  assert.deepEqual(state.additions, original)
  state.additions = []
  await sync()
  assert.equal(changes().length, 2)
  assert.deepEqual(state.writes, ['POST', 'POST'])
})

test('outbound schedule changes, retries and rolling projections do not generate Google requests', async t => {
  const { sync, state, changes } = liveFixture(t)
  await sync()
  const revised = events(start + week - 12 * 3_600_000)
  state.disconnect = true
  await assert.rejects(sync(revised))
  state.disconnect = false
  await sync(revised)
  state.a[0].summary = 'cosmetic only'
  await sync(revised)
  const next = calendarEvents(team, [{ doctor: 'c', start: start + 2 * week, end: start + 3 * week }])
  await sync(next)
  await sync(next)
  assert.deepEqual(changes(), [])
})
