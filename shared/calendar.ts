import { Temporal } from '@js-temporal/polyfill'
import type { Span, Team } from './types.ts'

export function barPeriod({start,end}: Pick<Span,'start'|'end'>, team: Team) {
  const finish = Temporal.Instant.fromEpochMilliseconds(end).toZonedDateTimeISO(team.zone)
  if (finish.hour < 12) {
    const handoff = finish.toPlainDate().toZonedDateTime({timeZone:team.zone, plainTime:team.handoff}).epochMilliseconds
    if (start < handoff && handoff < end) return {start, end:handoff}
  }
  return {start,end}
}
