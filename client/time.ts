import { Temporal } from '@js-temporal/polyfill'
import type { Team } from '../shared/types.ts'

export type Day = Temporal.PlainDate
export type Period = { start: number; end: number }

export const day = (iso: string) => Temporal.PlainDate.from(iso)
export const zoned = (ms: number, team: Team) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(team.zone)
export const local = (ms: number, team: Team) => zoned(ms,team).toPlainDateTime().toString({smallestUnit:'minute'})
export const at = (date: Day, team: Team) => date.toZonedDateTime({timeZone:team.zone,plainTime: team.handoff}).epochMilliseconds
export const weekStart = (date: Day) => date.subtract({days:date.dayOfWeek-1})
export const monthOf = (day: Day) => day.toString().slice(0,7)
export const moveMonth = (iso: string, amount: number) => monthOf(day(iso+'-01').add({months:amount}))
export const canBrowse = (iso: string) => iso >= '2000-01' && iso <= '2100-12'
export const minutes = (period: Period) => (period.end - period.start) / 60000
export const duration = (period: Period) => hours(minutes(period))

export function fromLocal(input: string, team: Team) {
  return Temporal.PlainDateTime.from(input).toZonedDateTime(team.zone, {disambiguation:'reject'}).epochMilliseconds
}

export function dutyDay(ms: number, team: Team) {
  const date = zoned(ms, team).toPlainDate()
  return ms < at(date,team) ? date.subtract({days:1}) : date
}

export function hours(count: number) {
  const h = Math.floor(Math.abs(count)/60)
  const m = Math.abs(count)%60
  return (count < 0 ? '−' : '') + (h ? h+'h' : '') + (m ? (h ? ' ' : '') + m+'m' : h ? '' : '0h')
}

export function clock(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return (hour%12||12) + (minute ? ':'+String(minute).padStart(2,'0') : '') + (hour<12 ? ' AM' : ' PM')
}

export const timeAt = (ms: number, team: Team) => clock(local(ms,team).slice(11))
export const shortZone = (team: Team, ms: number) => new Intl.DateTimeFormat('en-US',{timeZone:team.zone, timeZoneName:'short'}).formatToParts(ms).find(part => part.type==='timeZoneName')?.value || team.zone
export const dateLabel = (date: Day, year = true) =>
  date.toLocaleString('en-US',{weekday:'short',month:'short',day:'numeric',year: year?'numeric':undefined})
export const when = (ms: number, team: Team) =>
  dateLabel(zoned(ms,team).toPlainDate())+' at '+timeAt(ms,team)
export const stamp = (ms: number, team: Team) => new Intl.DateTimeFormat('en-US', {
  timeZone:team.zone, month:'short', day:'numeric', year:'numeric', hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'
}).format(ms)

export function periodLabel(period: Period, team: Team) {
  const first = zoned(period.start,team).toPlainDate()
  const last = zoned(period.end,team).toPlainDate()
  const date = (d: Day, year: boolean) => d.toLocaleString('en-US', {month:'short',day:'numeric',year: year ? 'numeric' : undefined})
  return first.equals(last) ? date(first,true) : date(first,first.year !== last.year)+' – '+date(last,true)
}
