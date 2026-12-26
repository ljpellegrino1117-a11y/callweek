import assert from 'node:assert/strict'
import test from 'node:test'
import { Temporal } from '@js-temporal/polyfill'
import type { Leg, Request, Team } from '../shared/types.ts'
import { calendarWeeks, continuous, planned, stagedLegs, waitingFor } from '../client/model.ts'
import { at, duration, fromLocal, local, weekStart } from '../client/time.ts'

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
