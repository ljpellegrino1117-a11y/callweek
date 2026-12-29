import { JWT, OAuth2Client } from 'google-auth-library'
import { z } from 'zod'
import type { Team } from '../../shared/types.ts'

export type GoogleConfig = {
  namespace: string
  calendars: Record<string, string>
  accounts: Record<string, string>
  readers?: string[]
} & (
  | { clientId: string; clientSecret: string; refreshToken: string }
  | { clientEmail: string; privateKey: string; ownerDoctor: string; ownerEmail: string }
)

export const googleScopes = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.acls.readonly'
]

export type CalendarApi = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: object, etag?: string
) => Promise<unknown>

export function googleClient(config: GoogleConfig, readOnly = false): CalendarApi {
  const transporterOptions = { timeout: 15_000, redirect: 'error' } as const
  let auth: OAuth2Client
  if ('clientEmail' in config) {
    const scopes = ['calendar.calendars.readonly', 'calendar.acls.readonly']
    if (!readOnly) scopes.push('calendar.events')
    auth = new JWT({ email: config.clientEmail, key: config.privateKey, transporterOptions,
      scopes: scopes.map(s => 'https://www.googleapis.com/auth/' + s) })
  } else {
    auth = new OAuth2Client({ clientId: config.clientId, clientSecret: config.clientSecret, transporterOptions })
    auth.setCredentials({ refresh_token: config.refreshToken })
  }
  return async (method, path, body, etag) => {
    try {
      const response = await auth.request({
        url: 'https://www.googleapis.com/calendar/v3/' + path,
        method, data: body, headers: etag ? { 'If-Match': etag } : {}, retry: false
      })
      return response.data
    } catch (error) {
      // Provider errors may include authorization headers or refresh credentials.
      const status = z.object({ response: z.object({ status: z.number() }) }).safeParse(error)
      throw new Error('Google Calendar request failed' + (status.success ? ' (' + status.data.response.status + ')' : ''))
    }
  }
}

const page = z.object({ items: z.array(z.unknown()).optional(), kind: z.string().optional(), nextPageToken: z.string().optional() })
  .refine(p => p.items || p.kind === 'calendar#events' || p.kind === 'calendar#acl')

export async function listAll(api: CalendarApi, path: string, filter: Record<string, string> = {}) {
  const query = new URLSearchParams(filter)
  const tokens = new Set<string>()
  const results: unknown[] = []
  for (;;) {
    const response = page.parse(await api('GET', path + '?' + query))
    results.push(...response.items ?? [])
    const next = response.nextPageToken
    if (!next) return results
    if (tokens.has(next)) throw new Error('Repeated Google Calendar page')
    tokens.add(next)
    query.set('pageToken', next)
  }
}

const calendar = z.object({
  id: z.string(), accessRole: z.string(), primary: z.boolean().optional(),
  deleted: z.boolean().optional(), dataOwner: z.string().optional()
})
const secondary = z.object({ id: z.string(), timeZone: z.string(), summary: z.string(), dataOwner: z.string().optional() })
const rule = z.object({
  role: z.string(), scope: z.object({ type: z.string(), value: z.string().optional() })
})

export type Target = { doctor: string; id: string; path: string; namespace: string }

export async function checkTargets(config: GoogleConfig, team: Team, api: CalendarApi) {
  const { namespace, accounts, calendars } = config
  const service = 'clientEmail' in config ? config : undefined
  const writer = service?.clientEmail.toLowerCase()
  let owner = service?.ownerEmail.toLowerCase()
  const targets: Target[] = []
  const emails = new Set<string>()
  if (typeof namespace !== 'string' || !/^[\w-]{1,128}$/.test(namespace) || !accounts || !calendars ||
    [accounts, calendars].some(map => Object.keys(map).length !== team.doctors.length || team.doctors.some(d => !Object.hasOwn(map, d.id))) ||
    (service && (!writer || !owner || !team.doctors.some(d => d.id === service.ownerDoctor) || accounts[service.ownerDoctor]?.toLowerCase() !== owner))) {
    throw new Error('Invalid Google Calendar configuration')
  }
  for (const { id: doctor } of team.doctors) {
    const id = calendars[doctor]
    const email = accounts[doctor]?.toLowerCase()
    if (!id || !/^[a-zA-Z0-9._-]+@group\.calendar\.google\.com$/.test(id) ||
      (!email && !service) || (email && (!z.email().safeParse(email).success || email.endsWith('@group.calendar.google.com') || emails.has(email) || email === writer)) ||
      targets.some(target => target.id.toLowerCase() === id.toLowerCase())) {
      throw new Error('Each member needs a distinct Google account and secondary calendar')
    }
    if (email) emails.add(email)
    targets.push({ doctor, id, path: 'calendars/' + encodeURIComponent(id), namespace })
  }
  const extraReaders = new Set<string>()
  if (config.readers !== undefined) {
    if (!Array.isArray(config.readers)) throw new Error('Invalid Google Calendar configuration')
    for (const reader of config.readers) {
      if (typeof reader !== 'string' || reader !== reader.toLowerCase() || !z.email().safeParse(reader).success ||
        reader.endsWith('@group.calendar.google.com') || reader.endsWith('.iam.gserviceaccount.com') ||
        reader === writer || reader === owner || emails.has(reader) || extraReaders.has(reader)) {
        throw new Error('Invalid Google Calendar configuration')
      }
      extraReaders.add(reader)
    }
  }

  const shared = new Set(team.doctors.filter(d => !service || d.id === service.ownerDoctor || !!accounts[d.id]).map(d => d.id))
  const names = new Set<string>()
  for (const [i, target] of targets.entries()) {
    let dataOwner: string | undefined
    if (service) {
      const entry = secondary.parse(await api('GET', target.path))
      const label = 'Callweek · ' + team.doctors[i].name.split(/\s/)[0]
      if (entry.id !== target.id || entry.timeZone !== team.zone || entry.summary !== label || names.has(label)) {
        throw new Error('Google calendar name, ID or time zone does not match the roster')
      }
      names.add(label)
      dataOwner = entry.dataOwner
    } else {
      const entry = calendar.parse(await api('GET', 'users/me/calendarList/' + encodeURIComponent(target.id)))
      if (entry.id !== target.id || entry.primary || entry.deleted || entry.accessRole !== 'owner') {
        throw new Error('Expected an owned secondary Google calendar')
      }
      dataOwner = entry.dataOwner
    }
    const expected = new Set(emails)
    if (writer) expected.add(writer)
    const seenExtra = new Set<string>()
    const editor = service && target.doctor !== service.ownerDoctor ? accounts[target.doctor]?.toLowerCase() || undefined : undefined
    let self = false
    let manager: string | undefined
    for (const raw of await listAll(api, target.path + '/acl')) {
      const { role, scope } = rule.parse(raw)
      if (role === 'none') continue
      const account = scope.value?.toLowerCase()
      if (scope.type !== 'user' || !account) throw new Error('Unexpected Google calendar access')
      if (!self && role === 'owner' && account === target.id.toLowerCase()) {
        self = true
        continue
      }
      if (!expected.delete(account)) {
        if (extraReaders.has(account) && !seenExtra.has(account)) {
          seenExtra.add(account)
          if (role !== 'reader') throw new Error('Unexpected Google calendar role')
          continue
        }
        throw new Error('Unexpected Google calendar account')
      }
      if (role === 'owner' && !manager && account !== writer) manager = account
      else if (role !== (account === writer || account === editor ? 'writer' : 'reader')) {
        throw new Error('Unexpected Google calendar role')
      }
    }
    if ((!service && expected.size) || (writer && expected.has(writer)) ||
      !manager || (owner && owner !== manager) || (dataOwner && dataOwner.toLowerCase() !== manager)) {
      throw new Error('Calendar owner or readers do not match the configured team')
    }
    if (service) {
      for (const doctor of shared) {
        if (doctor !== service.ownerDoctor && expected.has(accounts[doctor].toLowerCase())) shared.delete(doctor)
      }
    }
    owner = manager
  }
  return { targets, sharedDoctors: [...shared] }
}
