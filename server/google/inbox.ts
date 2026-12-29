import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Temporal } from '@js-temporal/polyfill'
import { z } from 'zod'
import type { GoogleChange, Interval } from '../../shared/google.ts'
import type { Team } from '../../shared/types.ts'
import { listAll, type CalendarApi, type Target } from './api.ts'
import { calendarEvents, type CalendarEvent } from './events.ts'

function tables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS google_changes (id TEXT PRIMARY KEY, revision TEXT UNIQUE NOT NULL, entry TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS google_resolutions (id TEXT PRIMARY KEY REFERENCES google_changes(id), entry TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS google_baselines (binding TEXT PRIMARY KEY, slots TEXT NOT NULL);
  `)
  for (const name of ['google_changes', 'google_resolutions']) {
    for (const op of ['UPDATE', 'DELETE']) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS guard_${name}_${op} BEFORE ${op} ON ${name}
        BEGIN SELECT RAISE(ABORT, 'Append only'); END;`)
    }
  }
}

function installed(db: DatabaseSync) {
  return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='google_changes'").get()
}

export function listGoogleChanges(db: DatabaseSync): GoogleChange[] {
  if (!installed(db)) return []
  return db.prepare(`SELECT c.entry, r.entry AS resolution FROM google_changes c
    LEFT JOIN google_resolutions r USING (id) ORDER BY c.rowid DESC`).all().map(row => {
    const change = JSON.parse(String(row.entry))
    if (row.resolution) change.resolution = JSON.parse(String(row.resolution))
    return change
  })
}

export function resolveGoogleChange(db: DatabaseSync, id: string, actor: string, now: number, requestId?: string) {
  if (!installed(db)) return false
  return db.prepare(`INSERT INTO google_resolutions (id, entry)
    SELECT id, ? FROM google_changes WHERE id=? ON CONFLICT(id) DO NOTHING`)
    .run(JSON.stringify({ actor, at: now, requestId }), id).changes === 1
}

export const googleTime = z.object({ date: z.string().optional(), dateTime: z.string().optional() })
type Stamp = z.infer<typeof googleTime>
type Slot = { id: string; before: Interval }
export type Observed = Slot & { etag: string; start?: Stamp; end?: Stamp }

function interval(team: Team, start?: Stamp, end?: Stamp, published?: CalendarEvent): Interval {
  const boundary = (stamp: Stamp | undefined, side: 'start' | 'end') => {
    if (stamp?.dateTime) return Temporal.Instant.from(stamp.dateTime).epochMilliseconds
    if (!stamp?.date) throw new Error('Missing Google event time')
    const date = Temporal.PlainDate.from(stamp.date)
    if (!published) return date.toZonedDateTime({ timeZone: team.zone, plainTime: team.handoff }).epochMilliseconds

    // An all-day bar can represent a partial shift. Move each edge by calendar days in the team's zone.
    const original = Temporal.PlainDate.from(side === 'start' ? published.startDate : published.endDate)
    return Temporal.Instant.fromEpochMilliseconds(published[side]).toZonedDateTimeISO(team.zone)
      .add({ days: original.until(date).days }).epochMilliseconds
  }
  const result = { start: boundary(start, 'start'), end: boundary(end, 'end') }
  if (result.start < result.end) return result
  if (published && start?.date && end?.date) return interval(team, start, end)
  throw new Error('Invalid Google event time')
}

const addition = z.object({
  id: z.string(), summary: z.literal('On call'), status: z.literal('confirmed'),
  organizer: z.object({ self: z.literal(true) }), eventType: z.literal('default').optional(),
  attendees: z.array(z.unknown()).max(0).optional(), attendeesOmitted: z.literal(false).optional(),
  recurrence: z.never().optional(), recurringEventId: z.never().optional(),
  start: googleTime, end: googleTime
})

function digest(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

function binding(target: Target) {
  return digest(target.namespace, target.doctor, target.id)
}

export type Inbox = {
  db: DatabaseSync
  now: () => number
  onChanges?: (changes: GoogleChange[]) => void
}

export async function collectGoogleChanges(
  { db, now }: Inbox, api: CalendarApi, team: Team, target: Target, observed: Observed[], events: CalendarEvent[]
): Promise<GoogleChange[]> {
  tables(db)
  const key = binding(target)
  const insert = db.prepare('INSERT INTO google_changes VALUES (?, ?, ?) ON CONFLICT(revision) DO NOTHING')
  const created: GoogleChange[] = []
  const record = (id: string, revision: unknown, before?: Interval, after?: Interval) => {
    const change: GoogleChange = { id: randomUUID(), doctor: target.doctor, before, after, detectedAt: now() }
    if (insert.run(change.id, digest(key, id, revision), JSON.stringify(change)).changes === 1) {
      created.push(change)
    }
  }
  const row = db.prepare('SELECT slots FROM google_baselines WHERE binding=?').get(key)
  const prior: Slot[] = row ? JSON.parse(String(row.slots)) : []
  for (const { id, before } of prior) {
    if (!observed.some(slot => slot.before.start === before.start) &&
        events.some(e => e.doctor === target.doctor && e.start === before.start)) {
      record(id, 'deleted', before)
    }
  }
  for (const { id, etag, start, end, before } of observed) {
    const published = calendarEvents(team, [{ ...before, doctor: target.doctor }])[0]
    if (start?.date === published.startDate && end?.date === published.endDate) continue
    const after = interval(team, start, end, published)
    if (after.start !== before.start || after.end !== before.end) record(id, etag, before, after)
  }

  const additions = await listAll(api, target.path + '/events', {
    q: 'On call', maxResults: '2500', timeMin: new Date(events[0].start).toISOString(),
    timeMax: new Date(events.at(-1)!.end).toISOString(),
    fields: 'kind,nextPageToken,items(id,summary,status,organizer(self),eventType,attendees(responseStatus),attendeesOmitted,recurrence,recurringEventId,start,end)'
  })
  for (const raw of additions) {
    const item = addition.safeParse(raw)
    if (!item.success || /^ca11[a-f0-9]{64}$/.test(item.data.id)) continue
    const after = interval(team, item.data.start, item.data.end)
    if (after.start >= events[0].start && after.end <= events.at(-1)!.end) {
      record(item.data.id, after, undefined, after)
    }
  }
  return created
}

export function rememberGoogleSlots(db: DatabaseSync, target: Target, observed: Observed[]) {
  const slots = observed.map(({ id, before }) => ({ id, before }))
  db.prepare(`INSERT INTO google_baselines VALUES (?, ?) ON CONFLICT(binding) DO UPDATE
    SET slots=excluded.slots WHERE slots<>excluded.slots`).run(binding(target), JSON.stringify(slots))
}
