import { OAuth2Client } from 'google-auth-library'
import { z } from 'zod'
import type { Team } from '../../shared/types.ts'

export type GoogleConfig = {
  clientId: string
  clientSecret: string
  refreshToken: string
  namespace: string
  calendars: Record<string, string>
  accounts: Record<string, string>
}

export const googleScopes = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.acls.readonly'
]

export type CalendarApi = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: object, etag?: string
) => Promise<unknown>

export function googleClient(config: GoogleConfig): CalendarApi {
  const auth = new OAuth2Client({
    clientId: config.clientId, clientSecret: config.clientSecret,
    transporterOptions: { timeout: 15_000, redirect: 'error' }
  })
  auth.setCredentials({ refresh_token: config.refreshToken })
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

const page = z.object({ items: z.array(z.unknown()), nextPageToken: z.string().optional() })

export async function listAll(api: CalendarApi, path: string, filter: Record<string, string> = {}) {
  const query = new URLSearchParams(filter)
  const tokens = new Set<string>()
  const results: unknown[] = []
  for (;;) {
    const response = page.parse(await api('GET', path + '?' + query))
    results.push(...response.items)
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
const rule = z.object({
  role: z.string(), scope: z.object({ type: z.string(), value: z.string().optional() })
})

export type Target = { doctor: string; id: string; path: string; namespace: string }

export async function checkTargets(config: GoogleConfig, team: Team, api: CalendarApi) {
  const { namespace, accounts, calendars } = config
  const targets: Target[] = []
  const emails = new Set<string>()
  if (typeof namespace !== 'string' || !/^[\w-]{1,128}$/.test(namespace) || !accounts || !calendars ||
    [accounts, calendars].some(map => Object.keys(map).length !== team.doctors.length)) {
    throw new Error('Invalid Google Calendar configuration')
  }
  for (const { id: doctor } of team.doctors) {
    const id = calendars[doctor]
    const email = accounts[doctor]?.toLowerCase()
    if (!id || !/^[a-zA-Z0-9._-]+@group\.calendar\.google\.com$/.test(id) ||
      !email || !z.email().safeParse(email).success || emails.has(email) ||
      targets.some(target => target.id.toLowerCase() === id.toLowerCase())) {
      throw new Error('Each member needs a distinct Google account and secondary calendar')
    }
    emails.add(email)
    targets.push({ doctor, id, path: 'calendars/' + encodeURIComponent(id), namespace })
  }

  let owner: string | undefined
  for (const target of targets) {
    const entry = calendar.parse(await api('GET', 'users/me/calendarList/' + encodeURIComponent(target.id)))
    if (entry.id !== target.id || entry.primary || entry.deleted || entry.accessRole !== 'owner') {
      throw new Error('Expected an owned secondary Google calendar')
    }
    const expected = new Set(emails)
    let manager: string | undefined
    for (const raw of await listAll(api, target.path + '/acl')) {
      const { role, scope } = rule.parse(raw)
      if (role === 'none') continue
      const account = scope.value?.toLowerCase()
      if (scope.type !== 'user' || !account || !expected.delete(account) ||
        (role !== 'reader' && (role !== 'owner' || manager))) {
        throw new Error('Calendar sharing must be limited to one owner and team readers')
      }
      if (role === 'owner') manager = account
    }
    if (expected.size || !manager || (owner && owner !== manager) ||
      (entry.dataOwner && entry.dataOwner.toLowerCase() !== manager)) {
      throw new Error('Calendar owner or readers do not match the configured team')
    }
    owner = manager
  }
  return targets
}
