import assert from 'node:assert/strict'
import test from 'node:test'
import { Temporal } from '@js-temporal/polyfill'
import type { Leg, Request, Team } from '../shared/types.ts'
import { calendarWeeks, callDay, continuous, planned, stagedLegs, waitingFor } from '../client/model.ts'
import { at, duration, fromLocal, local, weekStart } from '../client/time.ts'
import {
  agendaGroups,
  buildFeedUrls,
  findCreatedRequest,
  formatCode,
  formatDoctorList,
  formatHandoffRange,
  pullRefreshTriggered,
  requestSharePayload,
  swipeMonthDelta,
  unreadCount,
  urlBase64ToUint8Array,
} from '../client/useCalendar.ts'

const team: Team = {
  name: 'Lakeside', zone: 'America/New_York', handoff: '07:00', anchor: '2031-01-06',
  doctors: [{ id: 'a', name: 'Alex', color: 'teal' }, { id: 'b', name: 'Jordan', color: 'indigo' }],
}
const date = Temporal.PlainDate.from
const slot = (a: string, b: string): Leg => ({ start: fromLocal(a, team), end: fromLocal(b, team), from: 'a', to: 'b' })
const trade = slot('2031-01-10T19:00', '2031-01-13T07:00')
const request: Request = {
  kind: 'trade', legs: [trade], id: 'r1', createdAt: 0, author: 'a', affected: ['a', 'b'],
  votes: [{ actor: 'a', at: 0, decision: 'approve' }], status: 'pending', note: '',
}

test('shift days end at the handoff and do not paint the outgoing Monday', () => {
  const span = { doctor: 'b', start: trade.start, end: trade.end }
  const weeks = calendarWeeks('2031-01', team, [span], [], [])
  const week = weeks.find(w => w.days[0].day === 6)!
  assert.equal(week.days[0].dayOfWeek, 1)
  assert.deepEqual(week.bands.map(b => [b.startColumn, b.endColumn]), [[5,7]])
  assert.equal(weeks.find(w => w.days[0].day === 13)?.bands.length, 0)
})

test('a one-day trade from 8 AM to 8 AM occupies only the middle day and one lane',()=>{
  const leg=slot('2031-01-09T08:00','2031-01-10T08:00')
  const spans=[
    {doctor:'a',start:fromLocal('2031-01-06T07:00',team),end:leg.start},
    {doctor:'b',start:leg.start,end:leg.end},
    {doctor:'a',start:leg.end,end:trade.end}
  ]
  const week=calendarWeeks('2031-01',team,spans,[],[]).find(w=>w.days[0].day===6)!
  assert.deepEqual(week.bands.map(b=>[b.span.doctor,b.startColumn,b.endColumn,b.lane]),[
    ['a',1,3,0],['b',4,4,0],['a',5,7,0]
  ])
  assert.deepEqual(week.dayLabels.slice(2,5),['Alex','Jordan from 8 AM','Alex from 8 AM'])
  assert.equal(duration(week.bands[1].span),'24h')
  assert.deepEqual(callDay(date('2031-01-09'),team,spans),{start:leg.start,end:leg.end})
  assert.equal(callDay(date('2031-01-08'),team,spans).end,leg.start)
  assert.equal(callDay(date('2031-01-10'),team,spans).start,leg.end)
  const review={reviewAvailable:true,startingDrafts:[{id:'old',title:'Old',legs:[leg]}]}
  const offers=calendarWeeks('2031-01',team,spans,[{...request,legs:[leg]}],['a'],review).flatMap(w=>w.bands)
  assert.deepEqual(offers.map(b=>[b.kind,b.startColumn,b.endColumn]),[['coverage',4,4],['proposed',4,4],['draft',4,4]])
})

test('morning carryover stops at the month edge but a short morning shift and a noon split still show',()=>{
  const bands=(start:string,end:string)=>calendarWeeks('2031-02',team,[{
    doctor:'a',start:fromLocal(start,team),end:fromLocal(end,team)
  }],[],[]).flatMap(w=>w.bands)
  assert.equal(bands('2031-01-31T08:00','2031-02-01T11:59').length,0)
  assert.equal(bands('2031-01-31T08:00','2031-02-01T12:00')[0].extra,'until 12 PM')
  assert.equal(bands('2031-02-01T07:00','2031-02-01T08:00')[0].extra,'until 8 AM')
})

test('proposals use their own lane and disappear from pending display on decline', () => {
  const cover = { doctor:'a', start:at(date('2031-01-06'), team), end:trade.end }
  const bands = (r: Request) => calendarWeeks('2031-01',team,[cover],[r],[]).flatMap(w => w.bands)
  assert.deepEqual(bands(request).map(b => [b.span.doctor, b.kind, b.lane]), [['a','coverage',0],['b','proposed',1]])
  assert.equal(bands({...request, status:'declined'}).length,1)
  assert.deepEqual(waitingFor(request), ['b'])
  assert.deepEqual(waitingFor({...request, status:'declined'}), [])
})

test('draft overlays stay separate from submitted requests and solid coverage',()=>{
  const cover = {doctor:'a',start:at(date('2031-01-06'),team),end:trade.end}
  const review = {reviewAvailable:true,startingDrafts:[{id:'draft-one',title:'Weekend',legs:[trade]}]}
  const bands = (active:boolean,hidden:string[]=[])=>calendarWeeks('2031-01',team,[cover],[request],hidden,
    {...review,reviewAvailable:active}).flatMap(w=>w.bands)
  assert.deepEqual(bands(true).map(b=>[b.kind,b.span.doctor,b.lane,b.startColumn,b.endColumn]),[
    ['coverage','a',0,1,7],['proposed','b',1,5,7],['draft','b',2,5,7],
  ])
  assert.equal(bands(true)[2].extra,'7 PM')
  assert.deepEqual(bands(false).map(b=>b.kind),['coverage','proposed'])
  assert.deepEqual(bands(true,['b']).map(b=>b.kind),['coverage'])
  assert.equal(stagedLegs(review,{start:trade.end,end:trade.end+3600000}).length,0)
  assert.deepEqual(continuous([cover]),[cover])
})

test('connected draft days share one strip and keep their own names and times in detail',()=>{
  const split = fromLocal('2031-01-12T07:00',team)
  const early = {...trade,end:split}
  const late = {...trade,start:split}
  const review = {reviewAvailable:true,startingDrafts:[
    {id:'one',title:'First',legs:[early]},{id:'two',title:'Second',legs:[late]},
  ]}
  const bands = calendarWeeks('2031-01',team,[],[],[],review).flatMap(w=>w.bands)
  assert.equal(bands.length,1)
  assert.deepEqual(bands[0].span,{doctor:'b',start:trade.start,end:trade.end})
  assert.deepEqual(stagedLegs(review,late),[{id:'two',title:'Second',leg:late}])
  assert.deepEqual(stagedLegs(review,early),[{id:'one',title:'First',leg:early}])
})

test('split Sunday night and a continuous shift across two agreements', () => {
  const end = at(date('2031-01-13'),team)
  const first = { doctor:'a', start:trade.start,end:end-86400000,requestId:'r1' }
  const second = { doctor:'a', start:first.end,end,requestId:'r2' }
  assert.deepEqual(continuous([first,second]).map(x=>[x.start,x.end]),[[first.start,end]])
  assert.equal(first.end,second.start)
  assert.equal(continuous([first,{...second,start:second.start+60000}]).length,2)
  const night = slot('2031-01-13T02:00','2031-01-13T07:00')
  const sunday = calendarWeeks('2031-01',team,[{doctor:'b',start:night.start,end:night.end}],[],[]).flatMap(w=>w.bands)
  assert.equal(sunday.length,1)
  assert.equal(sunday[0].startColumn,7)
})

test('use elapsed minutes through clock changes and reject vague clock readings', () => {
  const spring = slot('2031-03-03T07:00','2031-03-10T07:00')
  const fall = slot('2031-10-27T07:00','2031-11-03T07:00')
  assert.equal(duration(spring),'167h')
  assert.equal(duration(fall),'169h')
  assert.throws(()=>fromLocal('2031-03-09T02:30',team))
  assert.throws(()=>fromLocal('2031-11-02T01:30',team))
  assert.equal(local(spring.start,team),'2031-03-03T07:00')
  assert.equal(weekStart(date('2031-01-05')).toString(),'2030-12-30')
})

test('retain unequal pairs and subhour differences in reviews', () => {
  const back = {...trade,from:'b',to:'a',start:trade.start+1800000}
  assert.deepEqual(planned([trade,back]), [{debtor:'a',creditor:'b',minutes:30}])
  assert.deepEqual(planned([trade,{...back,start:trade.start}]),[])
  assert.deepEqual(planned([back,trade,{...trade,from:'c'}]),[
    {debtor:'a', creditor:'b',minutes:30},
    {debtor:'c',creditor:'b',minutes:3600},
  ])
})

test('daily accessible labels describe only that duty day’s partial handoffs',()=>{
  const cover = {doctor:'a',start:at(date('2031-01-06'),team),end:trade.start}
  const next = {doctor:'b',start:trade.end,end:at(date('2031-01-20'),team)}
  const weeks = calendarWeeks('2031-01',team,[cover,next],[request],[])
  const week = weeks.find(w=>w.days[0].day===6)!
  assert.equal(week.dayLabels[3],'Alex')
  assert.equal(week.dayLabels[4],'Alex until 7 PM, Proposed Jordan from 7 PM')
  assert.equal(week.dayLabels[5],'Proposed Jordan')
  assert.equal(week.dayLabels[6],'Proposed Jordan')
  assert.equal(weeks.find(w=>w.days[0].day===13)?.dayLabels[0],'Jordan')
})

test('horizontal month swipe respects threshold and ignores vertical scrolls', () => {
  assert.equal(swipeMonthDelta(-60, 10), 1)
  assert.equal(swipeMonthDelta(60, -10), -1)
  assert.equal(swipeMonthDelta(-47, 0), 0)
  assert.equal(swipeMonthDelta(47, 0), 0)
  assert.equal(swipeMonthDelta(-60, 50), 0)
  assert.equal(swipeMonthDelta(60, -60), 0)
  assert.equal(swipeMonthDelta(0, 120), 0)
})

test('newly created request lookup diffs against prior IDs and prioritizes the actor', () => {
  const older: Request = { ...request, id: 'r-old', createdAt: 100 }
  const peer: Request = { ...request, id: 'r-peer', author: 'b', createdAt: 300 }
  const mine: Request = { ...request, id: 'r-mine', author: 'a', createdAt: 200 }
  assert.equal(findCreatedRequest(new Set(['r-old']), [older], 'a'), undefined)
  assert.equal(findCreatedRequest(new Set(['r-old']), [older, peer, mine], 'a')?.id, 'r-mine')
  assert.equal(findCreatedRequest(new Set(['r-old']), [older, peer], 'a')?.id, 'r-peer')
})

test('share payload formats doctors, deep link, urgent prefix and cancellations cleanly', () => {
  const threeTeam: Team = {
    ...team,
    doctors: [
      ...team.doctors,
      { id: 'c', name: 'Casey', color: 'orange' },
      { id: 'd', name: 'Devon', color: 'rose' },
    ],
  }
  const share = requestSharePayload(request, threeTeam, 'a', 'https://callweek.example')
  assert.equal(share.label, 'Share with Jordan')
  assert.equal(share.url, 'https://callweek.example/?request=r1')
  assert.match(share.title, /^Coverage request — Lakeside$/)
  assert.match(share.text, /Alex -> Jordan/)

  const urgentMulti: Request = {
    ...request, id: 'r 2', urgent: true, affected: ['a', 'b', 'c', 'd'],
  }
  const multiShare = requestSharePayload(urgentMulti, threeTeam, 'a', 'https://callweek.example')
  assert.equal(multiShare.label, 'Share with Jordan, Casey & Devon')
  assert.equal(multiShare.url, 'https://callweek.example/?request=r%202')
  assert.match(multiShare.title, /^Urgent · /)

  const cancelReq: Request = { ...request, kind: 'cancel', legs: [] }
  assert.match(requestSharePayload(cancelReq, threeTeam, 'a', 'https://callweek.example').text, /cancel agreed call shifts/)
  assert.equal(formatDoctorList(['Jordan', 'Casey']), 'Jordan & Casey')
})

test('unread badge counts pending trades waiting on the actor plus unreviewed Google changes', () => {
  const approved: Request = { ...request, id: 'r2', status: 'approved' }
  assert.equal(unreadCount([request, approved], 'b', [{ review: { options: [] } }, {}]), 2)
  assert.equal(unreadCount([request, approved], 'a', [{ review: undefined }]), 0)
})

test('agenda grouping merges continuous runs, includes pending proposals, and respects doctor filters', () => {
  const week1Start = at(date('2031-01-06'), team)
  const mid = fromLocal('2031-01-09T07:00', team)
  const week2Start = at(date('2031-01-13'), team)
  const week3Start = at(date('2031-01-20'), team)
  const spans = [
    { doctor: 'a', start: week1Start, end: mid },
    { doctor: 'a', start: mid, end: week2Start },
    { doctor: 'b', start: week2Start, end: week3Start },
  ]
  const groups = agendaGroups('2031-01', team, spans, [request], [])
  assert.equal(groups.length, 2)
  assert.equal(groups[0].key, '2031-01-06')
  assert.equal(groups[0].items.length, 2)
  assert.equal(groups[0].items[0].kind, 'coverage')
  assert.equal(groups[0].items[0].doctor, 'a')
  assert.equal(duration(groups[0].items[0]), '168h')
  assert.equal(formatHandoffRange(groups[0].items[0].start, groups[0].items[0].end, team), 'Mon, Jan 6 · 7\u00a0AM – Mon, Jan 13 · 7\u00a0AM')
  assert.equal(groups[0].items[1].kind, 'proposed')
  assert.equal(groups[0].items[1].doctor, 'b')
  assert.equal(duration(groups[0].items[1]), '60h')
  assert.equal(groups[1].key, '2031-01-13')
  assert.equal(groups[1].items.length, 1)
  assert.equal(groups[1].items[0].doctor, 'b')

  // Filtering out doctor b hides both confirmed shifts for b and pending proposals to b
  const onlyA = agendaGroups('2031-01', team, spans, [request], ['b'])
  assert.equal(onlyA.length, 1)
  assert.equal(onlyA[0].items.length, 1)
  assert.equal(onlyA[0].items[0].doctor, 'a')

  // Pending cancellation appears in agenda when its target legs intersect the month
  const approvedTrade: Request = { ...request, id: 'r-approved', status: 'approved' }
  const pendingCancel: Request = {
    ...request, id: 'r-cancel', kind: 'cancel', legs: [], targetId: 'r-approved', status: 'pending',
  }
  const withCancel = agendaGroups('2031-01', team, spans, [approvedTrade, pendingCancel], [])
  assert.equal(withCancel[0].items.some(item => item.kind === 'proposed' && item.request.id === 'r-cancel'), true)
})

test('webcal URL builder creates encoded webcal and https/http feed URLs', () => {
  assert.deepEqual(
    buildFeedUrls('callweek.example', 'https:', 'tok_123', 'all'),
    {
      webcal: 'webcal://callweek.example/api/feed/tok_123/all.ics',
      https: 'https://callweek.example/api/feed/tok_123/all.ics',
    },
  )
  assert.deepEqual(
    buildFeedUrls('localhost:3000', 'http:', 'a/b+c', 'alex'),
    {
      webcal: 'webcal://localhost:3000/api/feed/a%2Fb%2Bc/alex.ics',
      https: 'http://localhost:3000/api/feed/a%2Fb%2Bc/alex.ics',
    },
  )
})

test('pull-to-refresh triggers only for deliberate downward pulls past threshold', () => {
  assert.equal(pullRefreshTriggered(64, 0), true)
  assert.equal(pullRefreshTriggered(80, -30), true)
  assert.equal(pullRefreshTriggered(63, 0), false)
  assert.equal(pullRefreshTriggered(-80, 0), false)
  assert.equal(pullRefreshTriggered(64, 43), false)
  assert.equal(pullRefreshTriggered(70, 50), false)
})

test('base64url VAPID key decoder handles url-safe alphabet and missing padding', () => {
  // Bytes [0xfb, 0xff, 0xbf, 0x00, 0x10] -> standard base64 "+/+/" + "ABA=" -> base64url "-_-_ABA"
  const bytes = urlBase64ToUint8Array('-_-_ABA')
  assert.deepEqual([...bytes], [0xfb, 0xff, 0xbf, 0x00, 0x10])
  assert.equal(bytes.buffer instanceof ArrayBuffer, true)
})

test('code formatter normalizes and groups 16-character codes into 4-character blocks', () => {
  assert.equal(formatCode('a1b2c3d4e5f60708'), 'A1B2 C3D4 E5F6 0708')
  assert.equal(formatCode('a1b2-c3d4 e5f6-0708'), 'A1B2 C3D4 E5F6 0708')
  assert.equal(formatCode('  ABCD  '), 'ABCD')
})
