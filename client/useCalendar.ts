import { useCallback, useEffect, useRef, useState } from 'react'
import type { Command, Entry, Leg, Request, Snapshot, Span, Team } from '../shared/types.ts'
import { barPeriod } from '../shared/calendar.ts'
import { draft, HttpError, logout, message, sameView, session, state, submit, upcoming } from './api.ts'
import { continuous, firstName, intersects, waitingFor } from './model.ts'
import { at, dateLabel, day, dutyDay, monthOf, timeAt, weekStart, when, zoned, type Day } from './time.ts'
import { requestTitle } from './trades.ts'
import type { Screen } from './ui.tsx'

const currentMonth = (data: Snapshot) => monthOf(zoned(data.now, data.team).toPlainDate())

export const PULL_REFRESH_THRESHOLD = 64

export function swipeMonthDelta(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy) * 1.3) return 0
  return dx < 0 ? 1 : -1
}

export function pullRefreshTriggered(dy: number, dx: number): boolean {
  return dy >= PULL_REFRESH_THRESHOLD && dy > Math.abs(dx) * 1.5
}

export function buildFeedUrls(host: string, protocol: string, token: string, target: string) {
  const path = `/api/feed/${encodeURIComponent(token)}/${encodeURIComponent(target)}.ics`
  const scheme = protocol === 'http:' ? 'http:' : 'https:'
  return {
    webcal: `webcal://${host}${path}`,
    https: `${scheme}//${host}${path}`,
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replaceAll('-', '+').replaceAll('_', '/')
  const raw = atob(base64)
  const output = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i)
  return output
}

export function formatCode(code: string): string {
  const clean = code.replace(/[\s-]+/g, '').toUpperCase()
  return clean.match(/.{1,4}/g)?.join(' ') ?? clean
}

const nonBreakingTime = (ms: number, team: Team) =>
  timeAt(ms, team).replace(/ (AM|PM)$/, '\u00a0$1')

export function formatHandoffRange(start: number, end: number, team: Team): string {
  const s = zoned(start, team).toPlainDate()
  const e = zoned(end, team).toPlainDate()
  return `${dateLabel(s, false)} · ${nonBreakingTime(start, team)} – ${dateLabel(e, false)} · ${nonBreakingTime(end, team)}`
}

export type AgendaItem =
  | { kind: 'coverage'; doctor: string; start: number; end: number; date: Day }
  | { kind: 'proposed'; doctor: string; from?: string; start: number; end: number; date: Day; request: Request; leg?: Leg }

export type AgendaGroup = {
  key: string
  weekStart: Day
  label: string
  items: AgendaItem[]
}

const shortMonthDay = (d: Day) => d.toLocaleString('en-US', { month: 'short', day: 'numeric' })

export function agendaGroups(
  month: string,
  team: Team,
  spans: Span[],
  requests: Request[],
  hidden: string[],
): AgendaGroup[] {
  const first = day(month + '-01')
  const monthStart = at(first, team)
  const monthEnd = at(first.add({ months: 1 }), team)
  const windowRange = { start: monthStart, end: monthEnd }
  const items: AgendaItem[] = []

  for (const run of continuous(spans)) {
    if (hidden.includes(run.doctor)) continue
    if (!intersects(barPeriod(run, team), windowRange)) continue
    const anchorMs = Math.max(run.start, monthStart)
    items.push({
      kind: 'coverage',
      doctor: run.doctor,
      start: run.start,
      end: run.end,
      date: dutyDay(anchorMs, team),
    })
  }

  for (const r of requests) {
    if (r.status !== 'pending') continue
    if (r.kind === 'cancel') {
      const prior = requests.find(p => p.id === r.targetId)
      const priorLegs = prior?.legs ?? []
      if (!priorLegs.length || !r.affected.some(id => !hidden.includes(id))) continue
      const matching = priorLegs.filter(leg => intersects(barPeriod(leg, team), windowRange))
      if (!matching.length) continue
      const start = Math.min(...matching.map(l => l.start))
      const end = Math.max(...matching.map(l => l.end))
      items.push({
        kind: 'proposed',
        doctor: r.author,
        start,
        end,
        date: dutyDay(Math.max(start, monthStart), team),
        request: r,
      })
      continue
    }
    for (const leg of r.legs) {
      if (hidden.includes(leg.to)) continue
      if (!intersects(barPeriod(leg, team), windowRange)) continue
      items.push({
        kind: 'proposed',
        doctor: leg.to,
        from: leg.from,
        start: leg.start,
        end: leg.end,
        date: dutyDay(Math.max(leg.start, monthStart), team),
        request: r,
        leg,
      })
    }
  }

  items.sort((a, b) =>
    a.start - b.start ||
    (a.kind === b.kind ? 0 : a.kind === 'coverage' ? -1 : 1) ||
    a.end - b.end ||
    a.doctor.localeCompare(b.doctor)
  )

  const groups: AgendaGroup[] = []
  const byWeek = new Map<string, AgendaGroup>()
  for (const item of items) {
    const startOfWeek = weekStart(item.date)
    const key = startOfWeek.toString()
    let group = byWeek.get(key)
    if (!group) {
      const endOfWeek = startOfWeek.add({ days: 6 })
      group = {
        key,
        weekStart: startOfWeek,
        label: `${shortMonthDay(startOfWeek)} – ${shortMonthDay(endOfWeek)}`,
        items: [],
      }
      byWeek.set(key, group)
      groups.push(group)
    }
    group.items.push(item)
  }
  return groups
}

export function unreadCount(requests: Request[], actor: string, googleChanges?: { review?: unknown }[]) {
  const pendingMine = requests.filter(r => waitingFor(r).includes(actor)).length
  const googleMine = (googleChanges ?? []).filter(c => c.review).length
  return pendingMine + googleMine
}

export function formatDoctorList(names: string[]) {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return names[0] + ' & ' + names[1]
  return names.slice(0, -1).join(', ') + ' & ' + names.at(-1)
}

export function requestSharePayload(r: Request, team: Team, actor: string, origin: string) {
  const others = r.affected.filter(id => id !== actor).map(id => firstName(team, id))
  const label = others.length ? 'Share with ' + formatDoctorList(others) : 'Share request'
  const url = origin + '/?request=' + encodeURIComponent(r.id)
  const prefix = r.urgent ? 'Urgent · ' : ''
  const title = prefix + requestTitle(r) + ' — ' + team.name
  let summary: string
  if (r.kind === 'cancel') {
    summary = 'Request to cancel agreed call shifts'
  } else {
    const legs = r.legs.slice(0, 2).map(leg =>
      `${firstName(team, leg.from)} -> ${firstName(team, leg.to)} (${when(leg.start, team)} to ${when(leg.end, team)})`
    )
    summary = legs.join('; ') + (r.legs.length > 2 ? ` (+${r.legs.length - 2} more)` : '')
  }
  const text = `Callweek ${prefix}${requestTitle(r)}: ${summary}. Review and accept:`
  return { label, title, text, url }
}

export function findCreatedRequest(
  priorIds: ReadonlySet<string>,
  requests: Request[],
  actor: string,
): Request | undefined {
  const fresh = requests.filter(r => !priorIds.has(r.id))
  if (!fresh.length) return undefined
  return fresh.sort((a, b) =>
    Number(b.author === actor) - Number(a.author === actor) ||
    Number(b.status === 'pending') - Number(a.status === 'pending') ||
    b.createdAt - a.createdAt
  )[0]
}

export function useCalendar() {
  const [entry, setEntry] = useState<Entry>()
  const [data, setData] = useState<Snapshot>()
  const [extra, setExtra] = useState<{ month: string; data: Snapshot }>()
  const [runs, setRuns] = useState<Span[]>([])
  const [selected, setSelected] = useState<string>()
  const [stack, setStack] = useState<Screen[]>([])
  const [busy, setBusy] = useState(false)
  const [awaitingRead, setAwaitingRead] = useState(false)
  const [error, setError] = useState('')
  const [syncError, setSyncError] = useState('')
  const [success, setSuccess] = useState('')
  const actor = useRef<string | null>(null)
  const retry = useRef<{ body: string; key: string } | null>(null)
  const pendingCreated = useRef<{ priorIds: Set<string>; actor: string } | null>(null)
  const params = useRef(new URLSearchParams(location.search))
  const [refreshCount, setRefreshCount] = useState(0)
  const refresh = useCallback(() => setRefreshCount(i => i + 1), [])

  useEffect(() => {
    if (busy || entry) return
    let ignore = false
    async function load() {
      try {
        const fresh = await state()
        if (ignore) return
        if (actor.current && actor.current !== fresh.actor) {
          window.location.reload()
          return
        }
        actor.current = fresh.actor
        setData(fresh)
        setAwaitingRead(false)
        setRuns(continuous(fresh.spans))
        setSyncError('')

        if (pendingCreated.current) {
          const { priorIds, actor: author } = pendingCreated.current
          pendingCreated.current = null
          const created = findCreatedRequest(priorIds, fresh.requests, author)
          setStack(created ? [{ page: 'request', id: created.id, justCreated: true }] : [{ page: 'history' }])
          setSuccess('Submitted for approval.')
        }

        const another = selected && selected !== currentMonth(fresh)
        const [calendar, next] = await Promise.all([another ? state(selected) : undefined, upcoming(fresh)])
        if (ignore) return
        if (calendar && selected) {
          if (!sameView(fresh, calendar)) {
            setSyncError('The schedule changed while loading this month.')
            return
          }
          setExtra({ month: selected, data: calendar })
        }
        setRuns(next)
        const id = params.current.get('review')
        const request = params.current.get('request')
        const open = params.current.get('open')
        if (id && fresh.reviewAvailable) {
          const initial = await draft(id)
          if (ignore) return
          setStack([{ page: 'compose', initial: { ...initial.draft, draftId: id } }])
        } else if (request) setStack([{ page: 'request', id: request }])
        else if (open === 'calendars' || open === 'history' || open === 'hours' || open === 'notifications' || open === 'team') setStack([{ page: open }])
        if (id || request || open) {
          params.current = new URLSearchParams()
          history.replaceState(null, '', location.pathname)
        }
      } catch (e) {
        if (ignore) return
        setAwaitingRead(false)
        if (pendingCreated.current) {
          pendingCreated.current = null
          setStack([{ page: 'history' }])
        }
        if (e instanceof HttpError && e.status === 401) {
          setData(undefined)
          setStack([])
          setExtra(undefined)
          actor.current = null
          try {
            const info = await session()
            if (!ignore) setEntry(info)
          } catch (reason) {
            if (!ignore) setSyncError(message(reason))
          }
        } else if (e instanceof HttpError && params.current.has('review') && e.status === 404) {
          params.current = new URLSearchParams()
          setError(message(e))
        } else setSyncError(message(e))
      }
    }
    void load()
    return () => { ignore = true }
  }, [busy, entry, refreshCount, selected])

  useEffect(() => {
    if (!data || busy) return
    const check = () => { if (document.visibilityState === 'visible') refresh() }
    const timer = window.setInterval(check, 30000)
    const boundary = data.spans.find(span => span.end > data.now)?.end
    const delay = boundary ? boundary - data.now : Infinity
    const handoff = delay < 30000 ? window.setTimeout(check, delay + 100) : undefined
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(handoff)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [data, busy, refresh])

  useEffect(() => {
    if (!success) return
    const timer = window.setTimeout(() => setSuccess(''), 4500)
    return () => window.clearTimeout(timer)
  }, [success])

  function navigate(next: Screen[]) {
    setError('')
    setSuccess('')
    setStack(next)
  }

  async function change(action: Command) {
    if (busy || awaitingRead || !data) return
    setBusy(true)
    setError('')
    try {
      const body = JSON.stringify(action)
      if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() }
      await submit(action, data.actor, retry.current.key)
      setAwaitingRead(true)
      retry.current = null
      if (action.type === 'propose' || action.type === 'requestGoogle') {
        pendingCreated.current = { priorIds: new Set(data.requests.map(r => r.id)), actor: data.actor }
      } else if (action.type === 'dismissGoogle') {
        setSuccess('Current schedule kept.')
      } else {
        setSuccess({ approve: 'Acceptance recorded.', decline: 'Request declined.', withdraw: 'Request withdrawn.' }[action.type])
      }
    } catch (e) {
      pendingCreated.current = null
      setError(message(e))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  async function signOut() {
    if (busy) return
    setBusy(true)
    try {
      await logout()
      window.location.replace(location.pathname)
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }

  const month = selected ?? (data ? currentMonth(data) : '')
  const spans = data && (month === currentMonth(data) ? data.spans : extra?.month === month && sameView(data, extra.data) ? extra.data.spans : undefined)
  return {
    entry, data, runs, month, spans, stack,
    busy: busy || awaitingRead, error, syncError, success,
    setSelected, refresh, navigate, change, signOut,
  }
}
