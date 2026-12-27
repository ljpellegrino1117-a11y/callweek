import { randomUUID } from 'node:crypto'
import { Temporal } from '@js-temporal/polyfill'
import type { AgreementImport } from './input.ts'
import type { Action, Audit, Balance, Ledger, Leg, Proposal, Request, Span, Team } from '../shared/types.ts'

export class RuleError extends Error {}

function check(valid: unknown, reason: string): asserts valid {
  if (!valid) throw new RuleError(reason)
}

export function emptyLedger(): Ledger {
  return { requests: [], credits: [], history: [] }
}

function weeklyShift(team: Team, at: number) {
  const anchor = Temporal.PlainDate.from(team.anchor)
  const date = Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(team.zone).toPlainDate()
  const handoff = (week: number) => anchor.add({ weeks: week })
    .toZonedDateTime({ timeZone: team.zone, plainTime: team.handoff }).epochMilliseconds
  let week = Math.floor(anchor.until(date).days / 7)
  if (at < handoff(week)) week--
  const count = team.doctors.length
  return { doctor: team.doctors[(week % count + count) % count].id, end: handoff(week + 1) }
}

function overlaps(a: Leg, b: Leg): boolean {
  return a.start < b.end && b.start < a.end
}

export function schedule(team: Team, ledger: Ledger, start: number, end: number): Span[] {
  if (team.firstHandoff !== undefined) start = Math.max(start, team.firstHandoff)
  if (start >= end) return []
  const changes = ledger.requests
    .filter(r => r.status === 'approved')
    .flatMap(r => r.legs
      .filter(leg => leg.start < end && start < leg.end)
      .map(leg => ({ doctor: leg.to, requestId: r.id, start: Math.max(start, leg.start), end: Math.min(end, leg.end) })))
    .sort((a, b) => a.start - b.start)
  const spans: Span[] = []
  let cursor = start
  function regularUntil(limit: number) {
    while (cursor < limit) {
      const shift = weeklyShift(team, cursor)
      const next = Math.min(limit, shift.end)
      spans.push({ doctor: shift.doctor, start: cursor, end: next })
      cursor = next
    }
  }
  for (const change of changes) {
    regularUntil(change.start)
    spans.push(change)
    cursor = change.end
  }
  regularUntil(end)
  return spans
}

export function balances(ledger: Ledger): Balance[] {
  const pairs: Balance[] = []
  for (const { from, to, minutes } of ledger.credits) {
    const pair = pairs.find(p =>
      (p.debtor === from && p.creditor === to) || (p.debtor === to && p.creditor === from))
    if (!pair) {
      pairs.push({ debtor: from, creditor: to, minutes })
    } else {
      pair.minutes += pair.debtor === from ? minutes : -minutes
    }
  }
  return pairs.filter(p => p.minutes !== 0).map(p => p.minutes > 0 ? p
    : { debtor: p.creditor, creditor: p.debtor, minutes: -p.minutes })
}

function record(ledger: Ledger, requestId: string, actor: string | null, at: number, event: Audit['event'], detail: string) {
  ledger.history.push({ id: randomUUID(), requestId, actor, at, event, detail })
}

export function accrue(ledger: Ledger, now: number): void {
  const credited = new Set(ledger.credits.map(c => c.requestId + ':' + c.leg))
  for (const request of ledger.requests) {
    if (request.status !== 'approved') continue
    request.legs.forEach(({ from, to, start, end }, leg) => {
      if (end > now || credited.has(request.id + ':' + leg)) return
      const minutes = (end - start) / 60_000
      ledger.credits.push({ id: randomUUID(), requestId: request.id, leg, from, to, minutes, due: end, posted: now })
      record(ledger, request.id, null, now, 'credited', 'Automatic credit of ' + minutes + ' minutes for period ' + (leg + 1))
    })
  }
}

function supersede(ledger: Ledger, target: Request, replacement: Request, actor: string, now: number) {
  target.status = 'superseded'
  target.replacedBy = replacement.id
  record(ledger, target.id, actor, now, 'superseded', replacement.kind === 'cancel' ? 'Canceled by agreement' : 'Corrected by agreement')
  const prior = ledger.credits.filter(c => c.requestId === target.id && !c.reversalOf)
  for (const credit of prior) {
    ledger.credits.push({ ...credit, id: randomUUID(), posted: now, minutes: -credit.minutes, reversalOf: credit.id })
    record(ledger, target.id, null, now, 'reversed', 'Reversed ' + credit.minutes + ' minutes for period ' + (credit.leg + 1))
  }
}

function current(ledger: Ledger, id: string, follow = false): Request {
  let request = ledger.requests.find(r => r.id === id)
  while (follow && request?.replacedBy) {
    const next = request.replacedBy
    request = ledger.requests.find(r => r.id === next)
  }
  check(request?.status === 'approved' && request.kind !== 'cancel', 'That agreement is no longer current.')
  return request
}

function linkedReturns(ledger: Ledger, source: Request): Request[] {
  return ledger.requests.filter(r => r.status === 'approved' && r.legs.length
    && r.returnFor && current(ledger, r.returnFor, true).id === source.id)
}

function samePair(leg: Leg, other: Leg): boolean {
  return (leg.from === other.to && leg.to === other.from)
    || (leg.from === other.from && leg.to === other.to)
}

function validateLinks(ledger: Ledger, proposal: Proposal, target?: Request) {
  if (target) {
    check(!proposal.returnFor || proposal.returnFor === target.returnFor, 'A correction must keep the original return link.')
    for (const linked of linkedReturns(ledger, target)) {
      check(linked.legs.every(a => proposal.legs.some(b => samePair(a, b))), 'Change or cancel the linked return first.')
    }
  }
  const returnFor = target?.returnFor ?? proposal.returnFor
  if (returnFor === undefined) return
  const source = current(ledger, returnFor, !!target)
  check(!source.returnFor, 'Link the return to the original agreement.')
  const other = linkedReturns(ledger, source).filter(r => r !== target)
  const planned = [source, ...other].flatMap(r => r.legs)
  for (const leg of proposal.legs) {
    check(source.legs.some(b => samePair(leg, b)), 'Return coverage must involve a pair from the original agreement.')
    if (target?.legs.some(b => b.to === leg.to && b.from === leg.from)) continue
    let open = 0
    for (const b of planned) {
      if (!samePair(leg, b)) continue
      open += (leg.from === b.to ? 1 : -1) * (b.end - b.start)
    }
    check(open > 0, 'No return coverage is owed in this direction.')
  }
}

function validate(team: Team, ledger: Ledger, proposal: Proposal, actor: string | null) {
  const { kind, legs, targetId } = proposal
  check((kind === 'trade') === (targetId === undefined), 'Select the agreement to change.')
  const target = targetId === undefined ? undefined : current(ledger, targetId)
  const affected = new Set(target?.legs.flatMap(leg => [leg.from, leg.to]))
  if (target) check(actor && affected.has(actor), 'Only the doctors in that agreement can request a change.')
  check(kind === 'cancel' ? legs.length === 0 : legs.length > 0, 'Choose coverage dates for this request.')
  const active = ledger.requests.filter(r => r.status === 'approved' && r !== target)
  for (const [i, leg] of legs.entries()) {
    const { start, end, from, to } = leg
    check(Number.isSafeInteger(start) && Number.isSafeInteger(end)
      && start > 0 && end <= Date.UTC(10000, 0) && end > start
      && start % 60_000 === 0 && end % 60_000 === 0, 'Choose valid start and end times to the minute.')
    check(team.firstHandoff === undefined || start >= team.firstHandoff, 'Choose a shift at or after the first handoff.')
    check(from !== to && team.doctors.some(d => d.id === to), 'Choose a different doctor on this team.')
    const shift = weeklyShift(team, start)
    check(shift.doctor === from && end <= shift.end, 'The original doctor must hold the entire period. Split it at the handoff.')
    check(!legs.slice(0, i).some(b => overlaps(b, leg)), 'The requested periods overlap.')
    check(!active.some(r => r.legs.some(b => overlaps(b, leg))), 'This overlaps an approved change. Correct that agreement first.')
    affected.add(from)
    affected.add(to)
  }
  if (actor !== null) check(affected.has(actor), 'You can only request changes involving your own coverage.')
  validateLinks(ledger, proposal, target)
  return { target, affected: [...affected] }
}

export function importAgreements(ledger: Ledger, {setup, organizer, notes}: AgreementImport, now: number) {
  check(setup.team.doctors.some(d=>d.id===organizer), 'Choose an organizer on this team.')
  check(setup.review.length && Object.keys(notes).length===setup.review.length &&
    setup.review.every(item=>Object.hasOwn(notes,item.id)), 'Include a source note for each agreement.')
  for (const {id:draftId, draft} of setup.review) {
    const {affected} = validate(setup.team,ledger,draft,null)
    const id = randomUUID()
    ledger.requests.push({
      ...draft, draftId, note:notes[draftId], id, imported:true, author:organizer, affected,
      createdAt:now, closedAt:now, status:'approved', votes:[]
    })
    record(ledger,id,organizer,now,'imported','Agreed before Callweek. No votes were cast in the app.')
  }
  accrue(ledger,now)
}

function revalidate(team: Team, ledger: Ledger, request: Request, now: number) {
  try {
    return validate(team, ledger, request, request.author)
  } catch (error) {
    if (!(error instanceof RuleError)) throw error
    request.status = 'stale'
    request.closedAt = now
    record(ledger, request.id, null, now, 'stale', error.message)
  }
}

export function apply(team: Team, ledger: Ledger, actor: string, action: Action, now: number): void {
  check(team.doctors.some(d => d.id === actor), 'Doctor is not on this team.')
  if (action.type === 'propose') {
    const { target, affected } = validate(team, ledger, action.proposal, actor)
    const request: Request = {
      ...structuredClone(action.proposal), id: randomUUID(), author: actor, createdAt: now,
      status: 'pending', affected, votes: [{ actor, decision: 'approve', at: now }],
    }
    if (target?.returnFor) request.returnFor = target.returnFor
    ledger.requests.push(request)
    record(ledger, request.id, actor, now, 'proposed', 'Submitted and approved by the requester')
    return
  }
  const request = ledger.requests.find(r => r.id === action.id)
  check(request?.status === 'pending', 'This request is no longer pending.')
  if (action.type === 'withdraw') {
    check(request.author === actor, 'Only the requester can withdraw this request.')
    request.status = 'withdrawn'
    request.closedAt = now
    record(ledger, request.id, actor, now, 'withdrawn', 'Request withdrawn')
    return
  }
  check(request.affected.includes(actor), 'Only the affected doctors can respond.')
  check(!request.votes.some(v => v.actor === actor), 'Your response is already recorded.')
  const validated = revalidate(team, ledger, request, now)
  if (!validated) return
  request.votes.push({ actor, decision: action.type, at: now })
  if (action.type === 'decline') {
    request.status = 'declined'
    request.closedAt = now
    record(ledger, request.id, actor, now, 'declined', 'Request declined')
    return
  }
  record(ledger, request.id, actor, now, 'approved', 'Approved this version')
  if (request.votes.length !== request.affected.length) return
  if (validated.target) {
    accrue(ledger, now)
    supersede(ledger, validated.target, request, actor, now)
  }
  request.status = 'approved'
  request.closedAt = now
  record(ledger, request.id, actor, now, 'applied', 'All approvals received')
  accrue(ledger, now)
  for (const pending of ledger.requests) {
    if (pending.status === 'pending') revalidate(team, ledger, pending, now)
  }
}
