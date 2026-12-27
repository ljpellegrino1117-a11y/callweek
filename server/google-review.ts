import type { GoogleChange, Interval } from '../shared/google.ts'
import type { GoogleReview, Ledger, Leg, Proposal, Team } from '../shared/types.ts'
import { schedule } from './domain.ts'

function without<T extends Interval>(source?: T, cut?: Interval): T[] {
  if (!source) return []
  if (!cut || source.end<=cut.start || source.start>=cut.end) return [source]
  const parts: T[]=[]
  if (source.start<cut.start) parts.push({...source,end:cut.start})
  if (cut.end<source.end) parts.push({...source,start:cut.end})
  return parts
}

export function googleReview({before,after,doctor}: GoogleChange, team: Team, ledger: Ledger): NonNullable<GoogleReview['review']> {
  const conflicts=new Set<string>()
  const stop=(message:string)=>({message,conflicts:[...conflicts],options:[]})
  if ([before,after].some(p=>p && (p.start%60000 || p.end%60000 || p.start<Date.UTC(2000,0) || p.end>Date.UTC(2101,0)))) {
    return stop('Use New request to pick dates and times to the minute.')
  }
  if ([before,after].some(p=>p && team.firstHandoff!==undefined && p.start<team.firstHandoff)) {
    return stop('This edit starts before the first handoff. Check the dates in Google Calendar.')
  }
  const spans=(p:Interval)=>schedule(team,ledger,p.start,p.end)
  const current=before ? spans(before) : []
  const reassigned=current.filter(s=>s.doctor!==doctor)
  if (reassigned.length) {
    for (const span of reassigned) if (span.requestId) conflicts.add(span.requestId)
    return stop('The schedule changed. Check who covers those hours now.')
  }
  const removed=current.flatMap(s=>without(s,after))
  const added=without(after,before).flatMap(spans).filter(s=>s.doctor!==doctor)
  const changed=[...removed,...added]
  for (const span of changed) if (span.requestId) conflicts.add(span.requestId)
  if (!changed.length) return stop('You already cover these hours.')
  if (conflicts.size>1) return stop('This edit affects more than one trade. Open each one to request changes.')
  const target=ledger.requests.find(r=>conflicts.has(r.id))
  if (target && !target.legs.some(l=>l.from===doctor || l.to===doctor)) {
    return stop('Ask a doctor in this trade to change it first.')
  }
  const pending=target && ledger.requests.find(r=>r.targetId===target.id && r.status==='pending')
  if (pending) {
    conflicts.add(pending.id)
    return stop('This trade already has a pending change. Check it first.')
  }

  // Corrections replace one whole agreement. Preserve every part outside the edit.
  let kept=target?.legs ?? []
  for (const span of changed) kept=kept.flatMap(l=>without(l,span))
  const covers: (string|undefined)[]=removed.length ? team.doctors.map(d=>d.id).filter(id=>id!==doctor) : [undefined]
  const options=covers.map(cover=>{
    const legs: Leg[]=[...kept]
    for (const span of changed) {
      const from=target?.legs.find(l=>l.start<=span.start && span.end<=l.end)?.from ?? span.doctor
      const to=span.doctor===doctor ? cover! : doctor
      if (from!==to) legs.push({from,to,start:span.start,end:span.end})
    }
    legs.sort((a,b)=>a.start-b.start)
    const proposal: Proposal={
      kind:!target?'trade':legs.length?'correction':'cancel', targetId:target?.id, legs,
      note:'From a Google Calendar change.'
    }
    return {cover,proposal}
  })
  if (options.some(o=>o.proposal.legs.length>12)) return stop('Use New request to split this change into smaller trades.')
  return {options,conflicts:[]}
}
