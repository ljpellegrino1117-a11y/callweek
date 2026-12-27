import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarEvents, ics } from '../server/google.ts'
import type { Team } from '../shared/types.ts'

const team: Team = {
  name: 'Harbor Clinic', zone: 'America/Chicago', handoff: '07:00', anchor: '2031-02-03',
  doctors: [
    { id: 'a', name: 'Ari', color: 'blue' },
    { id: 'b', name: 'Bea', color: 'violet' }
  ]
}

const ms = Date.parse

test('weekly bars end before Monday while the details retain the exact DST handoff', () => {
  for (const [first, last, hours] of [
    ['2031-03-03T07:00:00-06:00', '2031-03-10T07:00:00-05:00', 167],
    ['2031-10-27T07:00:00-05:00', '2031-11-03T07:00:00-06:00', 169]
  ] as const) {
    const [event] = calendarEvents(team, [{ doctor: 'a', start: ms(first), end: ms(last) }])
    assert.equal(event.startDate, first.slice(0, 10))
    assert.equal(event.endDate, last.slice(0, 10))
    assert.equal((event.end - event.start) / 3_600_000, hours)
    assert.ok(event.description.includes(team.zone))
    assert.match(event.description, /7:00 AM/)
    assert.ok(event.description.includes(last.slice(0, 10)))
  }
})

test('an 8 AM handoff across spring forward occupies one date in Google and iCalendar', () => {
  const start = ms('2031-03-08T08:00:00-06:00')
  const end = ms('2031-03-09T08:00:00-05:00')
  const [event] = calendarEvents(team, [{ doctor: 'a', start, end }])
  assert.equal(event.startDate, '2031-03-08')
  assert.equal(event.endDate, '2031-03-09')
  assert.equal(event.end - event.start, 23 * 3_600_000)
  assert.match(event.description, /Until .*2031-03-09.*8:00 AM/)
  assert.ok(ics(team, 'a', [event]).includes('DTSTART;VALUE=DATE:20310308\r\nDTEND;VALUE=DATE:20310309'))
})

test('separate trades merge visually, include both partial-day times and keep the original ledger private', () => {
  const friday = ms('2031-04-11T19:00:00-05:00')
  const sunday = ms('2031-04-13T07:00:00-05:00')
  const monday = ms('2031-04-14T07:00:00-05:00')
  const spans = [
    { doctor: 'a', start: ms('2031-04-07T07:00:00-05:00'), end: friday },
    { doctor: 'b', start: friday, end: sunday, requestId: 'unpublished-first' },
    { doctor: 'b', start: sunday, end: monday, requestId: 'unpublished-second' }
  ]
  const events = calendarEvents(team, spans)
  assert.equal(events.length, 2)
  assert.equal(spans[1].end, sunday)
  assert.equal(events[0].endDate, '2031-04-12')
  assert.equal(events[1].startDate, '2031-04-11')
  assert.equal(events[1].endDate, '2031-04-14')
  assert.match(events[0].summary, /7:00 PM/)
  assert.match(events[1].summary, /7:00 PM.*7:00 AM/)
  assert.equal(events[1].end - events[1].start, 60 * 3_600_000)
  assert.doesNotMatch(JSON.stringify(events), /unpublished/)
})

test('overnight relief before the configured handoff stays on the outgoing duty date', () => {
  const event = calendarEvents({ ...team, handoff: '09:15' }, [
    { doctor: 'b', start: ms('2031-04-14T08:30:00-05:00'), end: ms('2031-04-14T09:15:00-05:00') }
  ])[0]
  assert.equal(event.startDate, '2031-04-13')
  assert.equal(event.endDate, '2031-04-14')
  assert.match(event.summary, /Mon.*8:30 AM.*9:15 AM/)
})

test('iCalendar is a private, non-blocking snapshot with stable UIDs, folded UTF-8 and escaped text', () => {
  const name = 'Ari, Jr.; ' + '🌊'.repeat(31) + '\\' + '\r\nATTENDEE:fake'
  const special: Team = { ...team, doctors: [{ ...team.doctors[0], name }, team.doctors[1]] }
  const start = ms('2031-02-03T07:00:00-06:00')
  const end = ms('2031-02-10T07:00:00-06:00')
  const events = calendarEvents(special, [
    { doctor: 'a', start, end }, { doctor: 'b', start: end, end: end + 86_400_000 }
  ])
  const file = ics(special, 'a', events)
  const flat = file.replaceAll('\r\n ', '')
  assert.ok(file.endsWith('END:VCALENDAR\r\n'))
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  assert.doesNotMatch(file, /\r\nATTENDEE|Bea|\uFFFD/)
  assert.equal((flat.match(/BEGIN:VEVENT/g) ?? []).length, 1)
  assert.ok(flat.includes('Ari\\, Jr.\\; '))
  assert.ok(flat.includes('🌊'.repeat(31)))
  assert.ok(flat.includes('DTSTART;VALUE=DATE:20310203\r\nDTEND;VALUE=DATE:20310210'))
  assert.match(flat, /TRANSP:TRANSPARENT/)
  assert.match(flat, /CLASS:PRIVATE/)
  const shorter = ics(special, 'a', calendarEvents(special, [{ doctor: 'a', start, end: end - 86_400_000 }]))
  assert.match(flat, /UID:.+/)
  assert.equal(flat.match(/UID:.+/)?.[0], shorter.replaceAll('\r\n ', '').match(/UID:.+/)?.[0])
  assert.throws(() => ics(team, 'unknown', events))
})
