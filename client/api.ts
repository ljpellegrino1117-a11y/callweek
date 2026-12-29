import type { Command, Entry, OrganizerMember, Proposal, Snapshot } from '../shared/types.ts'
import { canBrowse, monthOf, moveMonth, zoned } from './time.ts'
import { continuous } from './model.ts'

export type PushSubscriptionPayload = {
  endpoint: string
  keys: { p256dh: string; auth: string }
}
export type PushConfigResponse = {
  enabled: boolean
  publicKey: string | null
  endpoints: string[]
}
export type IssuedCode = {
  doctor: string
  code: string
  expires: number
}

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000), ...init })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new HttpError(response.status, data?.error || 'Could not reach your calendar. Try again.')
  return data
}

export const message = (e: unknown) =>
  e instanceof HttpError ? e.message : 'Could not reach your calendar. Check your connection and try again.'

const postJson = <T>(url: string, data: unknown, headers?: Record<string, string>) =>
  json<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
  })

const post = (url: string, data: unknown, headers?: Record<string, string>) =>
  postJson<{ ok: boolean }>(url, data, headers)

export const session = () => json<Entry>('/api/session')
export const login = (user: string, password: string) => post('/api/login', { user, password })
export const activate = (data: { user: string; code: string; email: string; password: string }) => post('/api/activate', data)
export const resetPassword = (data: { user: string; code: string; password: string }) => post('/api/reset-password', data)
export const calendarAddress = (actor: string) =>
  json<{ email: string | null }>('/api/calendar-address', { headers: { 'X-Callweek-Actor': actor } })

export async function calendarAddresses(actor: string): Promise<Record<string, string | null> | null> {
  try {
    const result = await json<{ addresses: Record<string, string | null> }>('/api/calendar-addresses', {
      headers: { 'X-Callweek-Actor': actor },
    })
    return result.addresses
  } catch (e) {
    if (e instanceof HttpError && (e.status === 403 || e.status === 404)) return null
    throw e
  }
}

export const saveCalendarAddress = (actor: string, email: string) =>
  post('/api/calendar-address', { email }, { 'X-Callweek-Actor': actor })
export const feedToken = (actor: string) =>
  json<{ token: string }>('/api/feed-token', { headers: { 'X-Callweek-Actor': actor } })
export const resetFeedToken = (actor: string) =>
  postJson<{ token: string }>('/api/feed-token/reset', {}, { 'X-Callweek-Actor': actor })
export const pushConfig = (actor: string) =>
  json<PushConfigResponse>('/api/push/config', { headers: { 'X-Callweek-Actor': actor } })
export const subscribePush = (actor: string, sub: PushSubscriptionPayload) =>
  post('/api/push/subscribe', sub, { 'X-Callweek-Actor': actor })
export const unsubscribePush = (actor: string, endpoint: string) =>
  post('/api/push/unsubscribe', { endpoint }, { 'X-Callweek-Actor': actor })
export const testPush = (actor: string) =>
  postJson<{ ok: boolean; sent: number }>('/api/push/test', {}, { 'X-Callweek-Actor': actor })
export const organizerTeam = (actor: string) =>
  json<{ members: OrganizerMember[] }>('/api/organizer/team', { headers: { 'X-Callweek-Actor': actor } })
export const issueInvite = (actor: string, doctor: string) =>
  postJson<IssuedCode>('/api/organizer/invite', { doctor }, { 'X-Callweek-Actor': actor })
export const issuePasswordReset = (actor: string, doctor: string) =>
  postJson<IssuedCode>('/api/organizer/reset-password', { doctor }, { 'X-Callweek-Actor': actor })
export const changePassword = (actor: string, current: string, next: string) =>
  post('/api/password', { current, next }, { 'X-Callweek-Actor': actor })
export const logout = () => post('/api/logout', {})
export const submit = (action: Command, actor: string, key: string) =>
  post('/api/actions', action, { 'Idempotency-Key': key, 'X-Callweek-Actor': actor })
export const draft = (id: string) => json<{ draft: Proposal }>('/api/review/' + encodeURIComponent(id))
export const state = (month?: string) => json<Snapshot>('/api/state' + (month ? '?month=' + encodeURIComponent(month) : ''))

export function sameView(before: Snapshot, after: Snapshot) {
  return before.actor === after.actor && before.version === after.version
}

export async function upcoming(data: Snapshot) {
  const runs = continuous(data.spans)
  let next = moveMonth(monthOf(zoned(data.now, data.team).toPlainDate()), 1)
  for (let i = 0; i < 2 && canBrowse(next); i++) {
    const current = runs.find(r => r.start <= data.now && data.now < r.end)
    const mine = runs.find(r => r.start > data.now && r.doctor === data.actor)
    if (current && runs.at(-1) !== current && mine) break
    const extra = await state(next)
    if (!sameView(data, extra)) return continuous(data.spans)
    for (const span of extra.spans) {
      const prev = runs.at(-1)
      if (!prev) runs.push({ ...span })
      else if (span.end > prev.end) {
        if (span.doctor === prev.doctor && span.start <= prev.end) prev.end = span.end
        else runs.push({ ...span, start: Math.max(prev.end, span.start) })
      }
    }
    next = moveMonth(next, 1)
  }
  return runs
}
