import type { Balance, Leg, Proposal, Request, Snapshot, Team } from '../shared/types.ts'
import { intersects, planned, suggestedDay } from './model.ts'
import { at, canBrowse, dutyDay, fromLocal, local, minutes, weekStart, type Day } from './time.ts'

export function newTrade(data: Snapshot, date?: Day, shift?: Leg): Proposal {
  const { team, actor, now } = data
  if (shift) return { kind:'trade', legs:[shift], note:'' }
  const from = actor
  const to = team.doctors.find(d=>d.id!==from)!.id
  const start = suggestedDay(team,from,date ?? dutyDay(now,team).add({days:1}))
  return { kind:'trade', legs:[{from,to,start:at(start,team),end:at(start.add({days:1}),team)}], note:'' }
}

// Preserve the local start. Any minutes beyond this doctor's handoff stay owed.
export function returnLeg(team: Team, leg: Leg, now: number, owed = minutes(leg)): Leg | undefined {
  const after = Math.max(now,leg.end)
  const original = dutyDay(leg.start,team)
  const monday = weekStart(dutyDay(after,team))
  const first = suggestedDay(team,leg.to,monday.add({days:original.dayOfWeek-1}))
  const clock = local(leg.start,team).slice(11)
  for (let date=first; canBrowse(date.toString().slice(0,7)); date=date.add({weeks:team.doctors.length})) {
    const startsOn = clock<team.handoff ? date.add({days:1}) : date
    const handoff = at(weekStart(date).add({weeks:1}),team)
    try {
      const start = fromLocal(startsOn.toString()+'T'+clock,team)
      if (start<after) continue
      const end = Math.min(start+owed*60000,handoff)
      const localEnd = local(end,team)
      if (!canBrowse(localEnd.slice(0,7))) return
      fromLocal(localEnd,team)
      return {from:leg.to,to:leg.from,start,end}
    } catch { /* Skip rotations with a skipped or repeated local time. */ }
  }
}

export type InputLeg = { from: string; to: string; start: string; end: string }
export const inputLeg = (team: Team, leg: Leg): InputLeg =>
  ({from:leg.from,to:leg.to,start:local(leg.start,team),end:local(leg.end,team)})

export function parseLeg(team: Team, input: InputLeg): Leg {
  if (input.from===input.to) throw new Error('Choose two different doctors.')
  if (!input.start || !input.end) throw new Error('Enter both dates and times.')
  if (![input.start,input.end].every(s=>/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) && canBrowse(s.slice(0,7)))) throw new Error('Choose dates between 2000 and 2100.')
  let start, end
  try {
    start = fromLocal(input.start,team)
    end = fromLocal(input.end,team)
  } catch {
    throw new Error('Choose valid local times. Avoid skipped or repeated times when clocks change.')
  }
  if (end<=start) throw new Error('The end must be after the start.')
  const monday = weekStart(dutyDay(start,team))
  if (at(monday.add({weeks:1}),team)<end) throw new Error('Split coverage at the Monday handoff using Add shift.')
  if (!suggestedDay(team,input.from,monday).equals(monday)) throw new Error('Choose the doctor originally scheduled for this week.')
  return {from:input.from,to:input.to,start,end}
}

export function parseInputs(team: Team, rows: InputLeg[]): Leg[] {
  const legs: Leg[] = []
  for (const [index,row] of rows.entries()) {
    try {
      const leg = parseLeg(team,row)
      if (legs.some(other=>intersects(other,leg))) throw new Error('These hours overlap another shift in this request.')
      legs.push(leg)
    } catch (e) {
      throw new Error('Shift '+(index+1)+' · '+(e as Error).message)
    }
  }
  return legs
}

// A correction replaces an entire version. Returns linked to earlier approved
// versions still belong to the same exchange, even after multiple corrections.
export function agreement(requests: Request[], current: Request) {
  const versions = new Set<string>()
  let source: Request | undefined = current
  while (source && !versions.has(source.id)) {
    versions.add(source.id)
    const id: string | undefined = source.targetId
    source = id ? requests.find(r=>r.id===id) : undefined
  }
  const linked = requests.filter(r=>r.returnFor && versions.has(r.returnFor))
  const legs = current.legs.concat(linked.filter(r=>r.status==='approved').flatMap(r=>r.legs))
  const review = requests.filter(r=>r.targetId===current.id && r.status==='pending')
  return { linked, legs, remaining:planned(legs), review }
}

export function repayment(team: Team, sources: Leg[], balance: Balance, now: number) {
  const source = sources.find(l=>l.from===balance.debtor && l.to===balance.creditor)
  if (!source) return
  return returnLeg(team,source,Math.max(now,...sources.map(l=>l.end)),balance.minutes)
}

// Show a proposal's net effect together with existing approved parts of its
// exchange. A replacement must remove the old version before summing.
export function projected(requests: Request[], proposal: Proposal) {
  const prior = requests.find(r=>r.id===proposal.targetId)
  const root = proposal.returnFor ?? prior?.returnFor
  let current = root ? requests.find(r=>r.id===root) : prior
  while (current?.replacedBy && current.status==='superseded') {
    const replacement: string = current.replacedBy
    current = requests.find(r=>r.id===replacement)
  }
  if (!current) return proposal.legs
  const { linked } = agreement(requests,current)
  const kept = [current,...linked].filter(r=>r.status==='approved' && r.id!==prior?.id)
  return [...kept.flatMap(r=>r.legs),...proposal.legs]
}

export function existingCoverage(requests: Request[], proposal: Proposal) {
  const overlaps: Leg[] = []
  const adjacent: Leg[] = []
  for (const r of requests) {
    if (r.status!=='approved' || r.id===proposal.targetId) continue
    for (const leg of r.legs) {
      if (proposal.legs.some(part=>intersects(part,leg))) overlaps.push(leg)
      else if (proposal.legs.some(part=>part.to===leg.to && part.from===leg.from &&
        (part.end===leg.start || part.start===leg.end))) adjacent.push(leg)
    }
  }
  return {overlaps,adjacent}
}

export function requestTitle(r: Proposal) {
  if (r.kind==='correction') return 'Correction'
  if (r.kind==='cancel') return 'Cancellation'
  if (r.returnFor) return 'Return coverage'
  return r.legs.length===1 ? 'Coverage request' : 'Shift exchange'
}
