import { createHash } from 'node:crypto'
import { Temporal } from '@js-temporal/polyfill'
import type { Span, Team } from '../../shared/types.ts'
import { barPeriod } from '../../shared/calendar.ts'

type Shift = Pick<Span, 'doctor' | 'start' | 'end'>

export type CalendarEvent = Shift & {
  startDate: string
  endDate: string
  summary: string
  description: string
}

function doctorName(team: Team, id: string): string {
  const doctor = team.doctors.find(item => item.id === id)
  if (!doctor) throw new Error('Unknown calendar member')
  return doctor.name
}

function clock(time: Temporal.ZonedDateTime) {
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][time.dayOfWeek - 1]
  const hour = time.hour % 12 || 12
  return day + ' ' + hour + ':' + String(time.minute).padStart(2, '0') + (time.hour < 12 ? ' AM' : ' PM')
}

export function calendarEvents(team: Team, spans: Span[]): CalendarEvent[] {
  const local = (ms: number) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(team.zone)
  const handoff = Temporal.PlainTime.from(team.handoff)
  function dutyDate(time: Temporal.ZonedDateTime) {
    return time.toPlainDate().subtract({ days: Temporal.PlainTime.compare(time.toPlainTime(), handoff) < 0 ? 1 : 0 })
  }

  const shifts: Shift[] = []
  for (const { doctor, start, end } of spans) {
    const last = shifts.at(-1)
    if (start >= end || (last && last.end !== start)) throw new Error('Expected continuous coverage')
    if (last?.doctor === doctor) last.end = end
    else shifts.push({ doctor, start, end })
  }

  return shifts.map(shift => {
    const first = local(shift.start)
    const finish = local(shift.end)
    const name = doctorName(team, shift.doctor)
    const partial = !first.toPlainTime().equals(handoff) || !finish.toPlainTime().equals(handoff)
    const title = partial ? clock(first) + ' to ' + clock(finish) : 'On call'
    const describe = (time: Temporal.ZonedDateTime) => time.toPlainDate().toString() + ' · ' + clock(time) + ' UTC' + time.offset
    return {
      ...shift,
      startDate: dutyDate(first).toString(),
      endDate: dutyDate(local(barPeriod(shift, team).end - 1)).add({ days: 1 }).toString(),
      summary: name + ' · ' + title,
      description: [team.name, 'From ' + describe(first), 'Until ' + describe(finish), team.zone].join('\n')
    }
  })
}

function text(value: string) {
  return value.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n')
}

function fold(line: string) {
  let bytes = 0
  let output = ''
  for (const char of line) {
    const size = Buffer.byteLength(char)
    if (bytes + size > 75) {
      output += '\r\n '
      bytes = 1
    }
    output += char
    bytes += size
  }
  return output
}

export function ics(team: Team, doctor: string, events: CalendarEvent[]): string {
  const label = doctor === 'all' ? 'All Call' : doctorName(team, doctor)
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Callweek//Duty Roster//EN',
    'X-WR-CALNAME:' + text(team.name + ' · ' + label),
    'X-WR-TIMEZONE:' + text(team.zone),
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    'X-PUBLISHED-TTL:PT15M'
  ]
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  for (const event of events) {
    if (doctor !== 'all' && event.doctor !== doctor) continue
    const key = JSON.stringify([team.name, team.zone, team.anchor, event.doctor, event.start])
    const uid = createHash('sha256').update(key).digest('hex')
    lines.push(
      'BEGIN:VEVENT', 'UID:' + uid + '@callweek.invalid', 'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + event.startDate.replaceAll('-', ''),
      'DTEND;VALUE=DATE:' + event.endDate.replaceAll('-', ''),
      'SUMMARY:' + text(event.summary), 'DESCRIPTION:' + text(event.description),
      'TRANSP:TRANSPARENT', 'CLASS:PRIVATE', 'END:VEVENT'
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
