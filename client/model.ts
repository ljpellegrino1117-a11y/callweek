import type { Balance, Doctor, Leg, Request, Snapshot, Span, Team } from '../shared/types.ts'
import { barPeriod } from '../shared/calendar.ts'
import { at, day, minutes, timeAt, weekStart, type Day, type Period } from './time.ts'

export const doctor = (team: Team, id: string) => team.doctors.find(d => d.id===id)!
export function initials({name}: Doctor) {
  const words = name.trim().split(/\s+/)
  return (words[0][0]+(words.length>1?words.at(-1)![0]:'')).toUpperCase()
}
export function firstName(team: Team, id: string) {
  const d = doctor(team,id)
  const name = d.name.split(' ')[0]
  return team.doctors.filter(other=>other.name.split(' ')[0]===name).length>1 ? d.name : name
}

export function participants(legs: Leg[], replacements: Leg[] = []) {
  return new Set([...legs,...replacements].flatMap(leg=>[leg.from,leg.to]))
}

export function waitingFor(r: Request) {
  return r.status==='pending' ? r.affected.filter(id=>!r.votes.some(v=>v.actor===id && v.decision==='approve')) : []
}

export function planned(legs: Leg[]): Balance[] {
  const pairs: Balance[] = []
  for (const {from,to,start,end} of legs) {
    const [a,b] = [from,to].sort()
    let pair = pairs.find(p=>p.debtor===a && p.creditor===b)
    if (!pair) {
      pair = {debtor:a,creditor:b,minutes:0}
      pairs.push(pair)
    }
    pair.minutes += (a===from?1:-1) * minutes({start,end})
  }
  return pairs.filter(p=>p.minutes).map(p=>p.minutes>0?p:{debtor:p.creditor,creditor:p.debtor,minutes:-p.minutes})
}

export const intersects = (a: Period, b: Period) => a.start < b.end && a.end > b.start

export function continuous(spans: Span[]) {
  const runs: Span[] = []
  for (const {doctor,start,end} of spans) {
    const prev = runs.at(-1)
    if (prev?.doctor === doctor && prev.end === start) prev.end=end
    else runs.push({doctor,start,end})
  }
  return runs
}

export function callDay(date: Day, team: Team, spans: Span[]) {
  const runs = continuous(spans)
  function boundary(day: Day) {
    const usual = at(day,team)
    const carry = runs.find(s=>s.start<usual && usual<s.end)
    return carry && barPeriod(carry,team).end===usual ? carry.end : usual
  }
  return {start:boundary(date), end:boundary(date.add({days:1}))}
}

type Review = Pick<Snapshot,'reviewAvailable' | 'startingDrafts'>

export function stagedLegs(review: Review, period?: Period) {
  if (!review.reviewAvailable) return []
  return (review.startingDrafts??[]).flatMap(({id,title,legs})=>
    legs.filter(leg=>!period || intersects(period,leg)).map(leg=>({id,title,leg}))
  ).sort((a,b)=>a.leg.start-b.leg.start)
}

export type Band = {
  span: Span
  kind: 'coverage' | 'proposed' | 'draft'
  startColumn: number
  endColumn: number
  lane: number
  extra: string
}

export function calendarWeeks(month: string, team: Team, spans: Span[], requests: Request[], hidden: string[], review: Review = {}) {
  const first = day(month+'-01')
  const origin = weekStart(first)
  const count = Math.ceil((first.daysInMonth + first.dayOfWeek - 1)/7)
  const days = Array.from({length:count*7+1},(_,i) => origin.add({days:i}))
  const slots = days.map(date => at(date,team))
  const periods: Pick<Band,'span'|'kind'>[] = continuous(spans).map(span=>({span,kind:'coverage'}))
  const asSpan = (leg: Leg)=>({start:leg.start,end:leg.end,doctor:leg.to})
  for (const r of requests) {
    if (r.status==='pending') {
      for (const leg of r.legs) periods.push({span:asSpan(leg),kind:'proposed'})
    }
  }
  const staged = stagedLegs(review).map(({leg})=>asSpan(leg))
  for (const span of continuous(staged)) periods.push({span,kind:'draft'})
  const all = periods.filter(p => !hidden.includes(p.span.doctor))
    .map(p=>({...p,bar:barPeriod(p.span,team)}))
  return Array.from({length:count},(_,row)=>{
    const base = row*7
    const week = days.slice(base,base+7)
    const bands: Band[]=[]
    const lanes: number[]=[]
    const visible = week.map((date,col)=>({
      date, start: slots[base+col], end:slots[base+col+1], col:col+1,
    })).filter(d => d.date.month===first.month)
    for (const {span,kind,bar} of all) {
      const parts = visible.filter(s => intersects(s,bar))
      const left=parts[0],right=parts.at(-1)
      if (!left || !right) continue
      let lane=lanes.findIndex(end=>end<left.col)
      if(lane<0)lane=lanes.length
      lanes[lane]=right.col
      const extra = span.start>left.start ? timeAt(span.start,team) :
        span.end<right.end ? 'until '+timeAt(span.end,team) : ''
      bands.push({span, kind, startColumn:left.col, endColumn:right.col, lane, extra})
    }
    const dayLabels = week.map((_,col)=>bands
      .filter(b=>b.startColumn<=col+1 && b.endColumn>=col+1)
      .map(({span,kind})=>{
        const label = kind==='draft'?'Unsubmitted draft for ':kind==='proposed'?'Proposed ':review.reviewAvailable?'Starting rotation ':''
        const from = span.start>slots[base+col] ? ' from '+timeAt(span.start,team) : ''
        const until = span.end<slots[base+col+1] ? ' until '+timeAt(span.end,team) : ''
        return label+doctor(team,span.doctor).name+from+until
      }).join(', '))
    return { days:week, bands, lanes:lanes.length, dayLabels }
  })
}

export function suggestedDay(team: Team, owner: string, after: Day) {
  const anchor = day(team.anchor)
  const monday = weekStart(after)
  const weeks = anchor.until(monday,{largestUnit:'week'}).weeks
  const n = team.doctors.length
  const delta = (team.doctors.findIndex(d=>d.id===owner) - weeks % n + n) % n
  return after.add({weeks:delta})
}
