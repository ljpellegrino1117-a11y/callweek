import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { GoogleChange } from '../../shared/google.ts'
import type { Team } from '../../shared/types.ts'
import { checkTargets, googleClient, listAll, type CalendarApi, type GoogleConfig, type Target } from './api.ts'
import type { CalendarEvent } from './events.ts'
import { collectGoogleChanges, googleTime, rememberGoogleSlots, type Inbox, type Observed } from './inbox.ts'

const remoteEvent = z.object({
  id: z.string(), etag: z.string().min(1).optional(),
  status: z.string().optional(), eventType: z.string().optional(),
  recurrence: z.array(z.string()).optional(), recurringEventId: z.string().optional(),
  organizer: z.object({ self: z.boolean().optional() }).optional(),
  attendees: z.array(z.unknown()).optional(), attendeesOmitted: z.boolean().optional(),
  summary: z.string().optional(), description: z.string().optional(),
  transparency: z.string().optional(), visibility: z.string().optional(),
  start: googleTime.optional(), end: googleTime.optional(),
  reminders: z.object({ useDefault: z.boolean(), overrides: z.array(z.unknown()).optional() }).optional(),
  extendedProperties: z.object({ private: z.record(z.string(), z.string()).optional() }).optional()
})
type Remote = z.infer<typeof remoteEvent>
type Version = { id: string; etag: string }
type Plan = {
  target: Target
  observed: Observed[]
  changes: { event: CalendarEvent; current?: Version }[]
  reductions: { event: CalendarEvent; current: Version }[]
  stale: Version[]
}

// Keep a stable slot across edits. A new incarnation needs a fresh suffix because
// Google can retain an event ID after its deletion.
function prefix(target: Target, start: number) {
  const key = JSON.stringify([target.namespace, target.id, target.doctor, start])
  return 'ca11' + createHash('sha256').update(key).digest('hex').slice(0, 32)
}

function body(event: CalendarEvent, target: Target) {
  return {
    summary: event.summary, description: event.description,
    start: { date: event.startDate }, end: { date: event.endDate },
    transparency: 'transparent', visibility: 'default', status: 'confirmed',
    reminders: { useDefault: false, overrides: [] },
    extendedProperties: { private: {
      callweek: target.namespace, startMs: String(event.start), endMs: String(event.end)
    } }
  }
}

function matches(item: Remote, event: CalendarEvent) {
  return item.summary === event.summary && item.description === event.description &&
    item.start?.date === event.startDate && item.end?.date === event.endDate &&
    item.extendedProperties?.private?.endMs === String(event.end) &&
    item.transparency === 'transparent' && (item.visibility ?? 'default') === 'default' &&
    (item.status ?? 'confirmed') === 'confirmed' &&
    item.reminders?.useDefault === false && !item.reminders.overrides?.length
}

async function reconcile(api: CalendarApi, target: Target, events: CalendarEvent[]): Promise<Plan> {
  const desired = new Map(events.filter(e => e.doctor === target.doctor).map(e => [e.start, e]))
  const plan: Plan = { target, observed: [], changes: [], reductions: [], stale: [] }
  const seen = new Set<string>()
  const records = await listAll(api, target.path + '/events', {
    privateExtendedProperty: 'callweek=' + target.namespace, maxResults: '2500'
  })

  for (const record of records) {
    const item = remoteEvent.parse(record)
    const tag = item.extendedProperties?.private
    if (item.status === 'cancelled' || tag?.callweek !== target.namespace) continue
    const start = Number(tag.startMs)
    const end = Number(tag.endMs)
    if (!/^ca11[a-f0-9]{64}$/.test(item.id) || !item.id.startsWith(prefix(target, start))) continue
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= end) {
      throw new Error('Invalid managed calendar interval')
    }
    if (end <= events[0].start || start >= events.at(-1)!.end) continue
    if (start < events[0].start || end > events.at(-1)!.end) {
      throw new Error('Expand the publication window to include the entire existing shift')
    }
    if (seen.has(item.id) || !item.etag || item.attendees?.length || item.attendeesOmitted ||
      item.recurrence || item.recurringEventId || (item.organizer && !item.organizer.self) ||
      (item.eventType ?? 'default') !== 'default') {
      throw new Error('Unexpected changes on a managed Google event')
    }
    seen.add(item.id)
    const current = { id: item.id, etag: item.etag }
    plan.observed.push({ ...current, before: { start, end }, start: item.start, end: item.end })
    const event = desired.get(start)
    if (!event) plan.stale.push(current)
    else if (event.end < end) plan.reductions.push({ event, current })
    else if (!matches(item, event)) plan.changes.push({ event, current })
    desired.delete(start)
  }
  for (const event of desired.values()) plan.changes.push({ event })
  return plan
}

function sameVersions(expected: Version[], actual: Version[]) {
  const versions = new Map(expected.map(item => [item.id, item.etag]))
  return expected.length === actual.length && actual.every(item => versions.get(item.id) === item.etag)
}

async function publishPhase(api: CalendarApi, plans: Plan[], events: CalendarEvent[], phase: 'changes' | 'reductions') {
  const affected = plans.filter(plan => plan[phase].length)
  for (const plan of affected) {
    const { target } = plan
    const path = target.path + '/events'
    for (const { event, current } of plan[phase]) {
      const data = body(event, target)
      if (current) {
        await api('PATCH', path + '/' + current.id + '?sendUpdates=none', data, current.etag)
      } else {
        const id = prefix(target, event.start) + randomBytes(16).toString('hex')
        await api('POST', path + '?sendUpdates=none', { ...data, id })
      }
    }
  }
  for (const plan of affected) {
    const { target, reductions, stale } = plan
    const check = await reconcile(api, target, events)
    const deferred = phase === 'changes' ? reductions : []
    if (check.changes.length || !sameVersions(stale, check.stale) ||
      !sameVersions(deferred.map(r => r.current), check.reductions.map(r => r.current))) {
      throw new Error('Google Calendar did not confirm the new coverage')
    }
    plan.observed = check.observed
  }
}

export async function syncGoogle(
  config: GoogleConfig, team: Team, events: CalendarEvent[], api: CalendarApi = googleClient(config), inbox?: Inbox
): Promise<{ sharedDoctors: string[] }> {
  if (!events.length || events.some((event, i) =>
    !Number.isSafeInteger(event.start) || !Number.isSafeInteger(event.end) || event.start >= event.end ||
    (i > 0 && events[i - 1].end !== event.start) || !team.doctors.some(d => d.id === event.doctor)
  )) throw new Error('Publishing requires complete, continuous coverage')

  const { targets, sharedDoctors } = await checkTargets(config, team, api)
  const plans: Plan[] = []
  for (const target of targets) plans.push(await reconcile(api, target, events))

  if (inbox) {
    const created: GoogleChange[] = []
    for (const plan of plans) {
      created.push(...await collectGoogleChanges(inbox, api, team, plan.target, plan.observed, events))
    }
    if (created.length) {
      try { inbox.onChanges?.(created) } catch {}
    }
  }

  await publishPhase(api, plans, events, 'changes')
  await publishPhase(api, plans, events, 'reductions')
  for (const plan of plans) {
    const { target, stale } = plan
    if (!stale.length) continue
    for (const { id, etag } of stale) {
      await api('DELETE', target.path + '/events/' + id + '?sendUpdates=none', undefined, etag)
    }
    const check = await reconcile(api, target, events)
    if (check.changes.length || check.reductions.length || check.stale.length) throw new Error('Google Calendar cleanup is incomplete')
    plan.observed = check.observed
  }
  if (inbox) for (const plan of plans) rememberGoogleSlots(inbox.db, plan.target, plan.observed)
  return { sharedDoctors }
}
