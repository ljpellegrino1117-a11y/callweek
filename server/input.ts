import { Temporal } from '@js-temporal/polyfill'
import { z } from 'zod'
import type { Team, Command } from '../shared/types.ts'

const key = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/).refine(id => !Object.hasOwn(Object.prototype, id))
const instant = z.int().min(Date.UTC(2000, 0)).max(Date.UTC(2101, 0)).multipleOf(60_000)
const leg = z.strictObject({ from: key, to: key, start: instant, end: instant })
const proposal = z.strictObject({
  kind: z.enum(['trade', 'correction', 'cancel']),
  legs: z.array(leg).max(12),
  note: z.string().trim().max(600),
  urgent: z.boolean().optional(),
  targetId: z.uuid().optional(),
  returnFor: z.uuid().optional(),
  draftId: key.optional()
}).refine(p => p.kind === 'cancel' ? !p.legs.length : p.legs.length > 0)
  .refine(p => p.kind === 'trade' ? !p.targetId : !!p.targetId && !p.draftId && !p.returnFor)

export const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('propose'), proposal }),
  z.strictObject({ type: z.enum(['approve','decline','withdraw']), id: z.uuid() }),
  z.strictObject({ type: z.literal('dismissGoogle'), id: z.uuid() }),
  z.strictObject({ type: z.literal('requestGoogle'), id: z.uuid(), version:z.int().nonnegative(), cover:key.optional() })
]) satisfies z.ZodType<Command>

export const loginSchema = z.strictObject({
  user: z.string().trim().max(80).toLowerCase(),
  password: z.string().max(256)
})
export const calendarAddressSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email())
})
const codeField = z.string().max(64).transform(s => s.replace(/[ -]/g, '').toUpperCase()).pipe(z.string().regex(/^[0-9A-F]{16}$/))
const strongPassword = loginSchema.shape.password.refine(value => value.trim().length >= 14)

export const activationSchema = calendarAddressSchema.extend({
  user: loginSchema.shape.user,
  code: codeField,
  password: strongPassword
})
export const resetPasswordSchema = z.strictObject({
  user: loginSchema.shape.user,
  code: codeField,
  password: strongPassword
})
export const organizerDoctorSchema = z.strictObject({
  doctor: key
})
const pushEndpoint = z.string().trim().min(1).max(2048).refine(value => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !!url.hostname
  } catch {
    return false
  }
}, 'Use an HTTPS push endpoint.')
export const pushSubscribeSchema = z.strictObject({
  endpoint: pushEndpoint,
  keys: z.strictObject({
    p256dh: z.string().min(1).max(256).regex(/^[A-Za-z0-9+/_-]+={0,2}$/),
    auth: z.string().min(1).max(128).regex(/^[A-Za-z0-9+/_-]+={0,2}$/)
  })
})
export const pushUnsubscribeSchema = z.strictObject({
  endpoint: pushEndpoint
})
export const passwordSchema = z.strictObject({
  current: z.string().max(256),
  next: z.string().min(14).max(256)
})
export const requestKey = z.uuid()
export const monthQuery = z.strictObject({
  month: z.string().regex(/^(20\d\d|2100)-(0[1-9]|1[012])$/).optional()
})
const doctor = z.strictObject({
  id: key, name: z.string().trim().min(1).max(60),
  color: z.enum(['blue','teal','violet','orange','rose','indigo'])
})
export const monday = z.iso.date().refine(date => {
  try { return Temporal.PlainDate.from(date).dayOfWeek === 1 } catch { return false }
}, 'Use a Monday.')
const teamSchema = z.strictObject({
  name: z.string().trim().min(1).max(75),
  zone: z.string().refine(zone => {
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); return !/^[+-]/.test(zone) }
    catch { return false }
  }, 'Use an IANA time zone.'),
  anchor: monday,
  handoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  doctors: z.array(doctor).min(2).max(6)
}).refine(t => new Set(t.doctors.map(d => d.id)).size === t.doctors.length, 'Duplicate doctor ID.')
  .refine(t => new Set(t.doctors.map(d => d.color)).size === t.doctors.length, 'Choose distinct colors.') satisfies z.ZodType<Team>

export const setupSchema = z.strictObject({
  team: teamSchema,
  review: z.array(z.strictObject({
    id: key, title: z.string().trim().min(1).max(110), detail: z.string().max(900),
    draft: proposal.refine(p => p.kind === 'trade' && !p.draftId && !p.returnFor)
  })).max(100).default([])
}).refine(s => new Set(s.review.map(r => r.id)).size === s.review.length, 'Duplicate review item.')
  .refine(s => s.review.every(r => r.draft.legs.every(l =>
    l.from !== l.to && l.end > l.start && [l.from,l.to].every(id => s.team.doctors.some(d => d.id === id))
  )), 'Review items require valid team members and time ranges.')

export type Setup = z.infer<typeof setupSchema>

export const importSchema = z.strictObject({
  installationId:z.uuid(), organizer:key, setup:setupSchema,
  notes:z.record(key,z.string().trim().min(1).max(600))
})

export type AgreementImport = z.infer<typeof importSchema>

export function monthRange(zone: string, now: number, month?: string) {
  const first = month ? Temporal.PlainDate.from(month + '-01')
    : Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate().with({day: 1})
  return {
    start: first.subtract({weeks: 2}).toZonedDateTime(zone).epochMilliseconds,
    end: first.add({months: 1, weeks: 2}).toZonedDateTime(zone).epochMilliseconds
  }
}
