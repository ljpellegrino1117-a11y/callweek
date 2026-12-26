import assert from 'node:assert/strict'
import test from 'node:test'
import type { Ledger, Leg, Proposal, Request, Team } from '../shared/types.ts'
import { RuleError, accrue, apply, balances, emptyLedger, schedule } from '../server/domain.ts'

const team: Team = {
  name: 'Beacon',
  zone: 'America/New_York',
  anchor: '2031-01-06',
  handoff: '07:00',
  doctors: [
    { id: 'a', name: 'Alex', color: 'blue' },
    { id: 'b', name: 'Bryn', color: 'violet' },
    { id: 'c', name: 'Casey', color: 'teal' },
  ],
}

const at = Date.parse
const minute = 60_000
const hour = 60 * minute
const day = 24 * hour
const week = 7 * day
const start = at('2031-01-06T12:00Z')
const now = start - day
const first: Leg = { from: 'a', to: 'b', start: start + week - 60 * hour, end: start + week }
const back: Leg = { from: 'b', to: 'a', start: start + 2 * week - 60 * hour, end: start + 2 * week }

function propose(ledger: Ledger, actor: string, legs: Leg[], fields: Partial<Proposal> = {}, time = now) {
  const proposal: Proposal = { kind: 'trade', legs, note: '', ...fields }
  apply(team, ledger, actor, { type: 'propose', proposal }, time)
  return ledger.requests.at(-1)!
}

function approve(ledger: Ledger, request: Request, actor: string, time = now + minute) {
  apply(team, ledger, actor, { type: 'approve', id: request.id }, time)
}

function trade(ledger: Ledger, legs: Leg[] = [first]) {
  const request = propose(ledger, 'a', legs)
  approve(ledger, request, 'b')
  return request
}

test('rotation repeats in both directions and Monday before handoff belongs to the outgoing doctor', () => {
  const result = schedule(team, emptyLedger(), start - week - minute, start + week + minute)
  assert.deepEqual(result, [
    { doctor: 'b', start: start - week - minute, end: start - week },
    { doctor: 'c', start: start - week, end: start },
    { doctor: 'a', start, end: start + week },
    { doctor: 'b', start: start + week, end: start + week + minute },
  ])
})

test('handoff is in the team zone, including 167- and 169-hour weeks', () => {
  for (const [left, right, hours] of [
    ['2031-03-03T12:00Z', '2031-03-10T11:00Z', 167],
    ['2031-10-27T11:00Z', '2031-11-03T12:00Z', 169],
  ] as const) {
    const ledger = emptyLedger()
    const [span, next] = schedule(team, ledger, at(left), at(right) + minute)
    assert.equal(span.end, at(right))
    assert.equal(next.start, at(right))
    assert.notEqual(next.doctor, span.doctor)
    const other = span.doctor === 'a' ? 'b' : 'a'
    const transfer = { start: at(left), end: at(right), from: span.doctor, to: other }
    const request = propose(ledger, span.doctor, [transfer])
    approve(ledger, request, other)
    accrue(ledger, transfer.end)
    assert.equal(ledger.credits[0].minutes, hours * 60)
  }
})

test('another group uses its own order and handoff across a year boundary', () => {
  const alternate = { ...team, doctors: team.doctors.slice(0, 2), zone: 'Asia/Kolkata', handoff: '08:15' }
  const local = at('2030-12-30T02:45Z')
  assert.deepEqual(schedule(alternate, emptyLedger(), local - minute, local + minute), [
    { doctor: 'a', start: local - minute, end: local },
    { doctor: 'b', start: local, end: local + minute },
  ])
})

test('a linked two-period swap takes effect together after a unique vote from each participant', () => {
  const ledger = emptyLedger()
  const request = propose(ledger, 'a', [first, back], { note: 'Two weekends' })
  assert.equal(request.status, 'pending')
  assert.deepEqual(request.votes, [{ actor: 'a', at: now, decision: 'approve' }])
  assert.deepEqual(schedule(team, ledger, first.start, first.end), [
    { doctor: 'a', start: first.start, end: first.end },
  ])
  for (const actor of ['a', 'c', 'outsider']) {
    assert.throws(() => approve(ledger, request, actor), RuleError)
  }
  approve(ledger, request, 'b')
  assert.equal(request.closedAt, now + minute)
  assert.equal(request.status, 'approved')
  assert.deepEqual(schedule(team, ledger, first.start - minute, back.end + minute), [
    { doctor: 'a', start: first.start - minute, end: first.start },
    { doctor: 'b', start: first.start, end: first.end, requestId: request.id },
    { doctor: 'b', start: first.end, end: back.start },
    { doctor: 'a', start: back.start, end: back.end, requestId: request.id },
    { doctor: 'c', start: back.end, end: back.end + minute },
  ])
  assert.deepEqual(ledger.history.map(e => [e.actor, e.at, e.event]), [
    ['a', now, 'proposed'], ['b', now + minute, 'approved'], ['b', now + minute, 'applied'],
  ])
  assert.throws(() => approve(ledger, request, 'b'), RuleError)
  assert.equal(request.votes.length, 2)
  accrue(ledger, first.end - minute)
  assert.deepEqual(balances(ledger), [])
  accrue(ledger, first.end)
  assert.deepEqual(balances(ledger), [{ debtor: 'a', creditor: 'b', minutes: 3600 }])
  const later = back.end + day
  accrue(ledger, later)
  accrue(ledger, later + minute)
  assert.equal(ledger.credits.length, 2)
  assert.equal(ledger.credits[1].due, back.end)
  assert.equal(ledger.credits[1].posted, later)
  assert.deepEqual(balances(ledger), [])
})

test('urgent proposal remains pending across handoff, decline and withdrawal preserve the roster', () => {
  const ledger = emptyLedger()
  const request = propose(ledger, 'b', [first], { urgent: true })
  accrue(ledger, first.end)
  assert.equal(request.status, 'pending')
  assert.equal(ledger.credits.length, 0)
  apply(team, ledger, 'a', { type: 'decline', id: request.id }, first.end)
  assert.equal(request.status, 'declined')
  assert.throws(() => approve(ledger, request, 'a', first.end), RuleError)
  const retry = propose(ledger, 'b', [first], {}, first.end)
  assert.throws(() => apply(team, ledger, 'a', { type: 'withdraw', id: retry.id }, first.end), RuleError)
  apply(team, ledger, 'b', { type: 'withdraw', id: retry.id }, first.end)
  assert.equal(retry.status, 'withdrawn')
  assert.equal(schedule(team, ledger, first.start, first.end)[0].doctor, 'a')
  assert.equal(ledger.credits.length, 0)
})

test('multi-party swap remains atomic when the last approval is overtaken by a competing change', () => {
  const ledger = emptyLedger()
  const split = propose(ledger, 'a', [first, { ...back, to: 'c' }])
  approve(ledger, split, 'c')
  assert.equal(split.status, 'pending')
  assert.equal(schedule(team, ledger, back.start, back.end)[0].doctor, 'b')
  const other = trade(ledger, [{ ...first, start: first.start + hour }])
  assert.equal(other.status, 'approved')
  assert.equal(split.status, 'stale')
  assert.throws(() => approve(ledger, split, 'b'), RuleError)
  assert.equal(schedule(team, ledger, back.start, back.end)[0].doctor, 'b')
  assert.equal(ledger.history.filter(e => e.requestId === split.id && e.event === 'stale').length, 1)
})

test('split weeks can settle independently, with separate debts by doctor pair', () => {
  const ledger = emptyLedger()
  const split = propose(ledger, 'a', [first, {
    start, end: first.start, from: 'a', to: 'c',
  }])
  approve(ledger, split, 'c')
  approve(ledger, split, 'b')
  assert.equal(split.status, 'approved')
  accrue(ledger, first.start)
  assert.deepEqual(balances(ledger), [{ debtor: 'a', creditor: 'c', minutes: 6480 }])
  accrue(ledger, first.end)
  assert.deepEqual(balances(ledger).sort((a,b) => a.creditor.localeCompare(b.creditor)), [
    { debtor: 'a', creditor: 'b', minutes: 3600 },
    { debtor: 'a', creditor: 'c', minutes: 6480 },
  ])
})

test('two agreements that touch preserve separate deadlines and credit each minute only once', () => {
  const ledger = emptyLedger()
  const sunday = { ...first, start: first.end - day }
  const preceding = { ...first, start: first.end - 5 * day, end: sunday.start }
  const one = trade(ledger, [sunday])
  const two = trade(ledger, [preceding])
  const blocks = schedule(team, ledger, preceding.start, sunday.end)
  assert.deepEqual(schedule(team, ledger, sunday.start + hour, sunday.start + hour), [])
  assert.equal(blocks.length, 2)
  assert.deepEqual(blocks.map(s => s.requestId), [two.id, one.id])
  assert.equal(blocks[0].end, blocks[1].start)
  assert.equal(blocks[0].doctor, blocks[1].doctor)
  accrue(ledger, sunday.start)
  assert.equal(balances(ledger)[0].minutes, 96 * 60)
  accrue(ledger, sunday.end)
  assert.equal(balances(ledger)[0].minutes, 120 * 60)
  assert.throws(() => propose(ledger, 'b', [{ ...sunday, from: 'b', to: 'c' }]), RuleError)
  assert.throws(() => propose(ledger, 'a', [sunday]), RuleError)
})

test('a late start correction keeps the original credit until mutual approval and adjusts it once', () => {
  const ledger = emptyLedger()
  const original = trade(ledger, [first, back])
  accrue(ledger, back.end)
  const fixed = [first, { ...back, start: back.start + 30 * minute }]
  const proposal = { kind: 'correction' as const, targetId: original.id }
  const denied = propose(ledger, 'a', fixed, proposal, back.end + minute)
  apply(team, ledger, 'b', { type: 'decline', id: denied.id }, back.end + 2 * minute)
  assert.deepEqual(balances(ledger), [])
  const correction = propose(ledger, 'b', fixed, proposal, back.end + 3 * minute)
  assert.deepEqual(balances(ledger), [])
  assert.equal(original.status, 'approved')
  const priorCredits = structuredClone(ledger.credits)
  approve(ledger, correction, 'a', back.end + 4 * minute)
  assert.equal(original.status, 'superseded')
  assert.equal(original.replacedBy, correction.id)
  assert.equal(original.legs[1].start, back.start)
  assert.equal(correction.status, 'approved')
  assert.equal(schedule(team, ledger, back.start, back.start + minute)[0].doctor, 'b')
  assert.deepEqual(ledger.credits.slice(0, 2), priorCredits)
  assert.ok(ledger.credits.some(c => c.reversalOf === priorCredits[1].id && c.minutes === -3600))
  const amended = structuredClone(ledger)
  accrue(ledger, back.end + day)
  assert.deepEqual(ledger, amended)
  assert.deepEqual(balances(ledger), [{ debtor: 'a', creditor: 'b', minutes: 30 }])
})

test('redirects require the original and replacement doctors, block conflicts, and invalidate competing amendments', () => {
  const ledger = emptyLedger()
  const original = trade(ledger)
  trade(ledger, [back])
  const targetId = original.id
  const changes = { kind: 'correction' as const, targetId }
  const cancel = propose(ledger, 'b', [], { kind: 'cancel', targetId })
  assert.throws(() => propose(ledger, 'a', [back], changes), RuleError)
  const amended = propose(ledger, 'a', [{ ...first, to: 'c' }], changes)
  approve(ledger, amended, 'c')
  assert.equal(amended.status, 'pending')
  assert.equal(schedule(team, ledger, first.start, first.end)[0].doctor, 'b')
  approve(ledger, amended, 'b')
  assert.equal(cancel.status, 'stale')
  assert.equal(schedule(team, ledger, first.start, first.end)[0].doctor, 'c')
  accrue(ledger, first.end)
  assert.deepEqual(balances(ledger), [{ debtor: 'a', creditor: 'c', minutes: 3600 }])
})

test('mutual cancellation restores the original assignment and reverses already posted credit', () => {
  const ledger = emptyLedger()
  const original = trade(ledger)
  accrue(ledger, first.end)
  const cancel = propose(ledger, 'b', [], { kind: 'cancel', targetId: original.id }, first.end + day)
  assert.equal(balances(ledger)[0].minutes, 3600)
  approve(ledger, cancel, 'a', first.end + day + minute)
  assert.deepEqual(balances(ledger), [])
  assert.equal(schedule(team, ledger, first.start, first.end)[0].doctor, 'a')
  assert.equal(original.status, 'superseded')
  assert.throws(() => propose(ledger, 'b', [], { kind: 'cancel', targetId: cancel.id }), RuleError)
})

test('later linked returns must serve the right pair and cannot be orphaned', () => {
  const ledger = emptyLedger()
  const original = trade(ledger)
  const link = { returnFor: original.id }
  const shorter = { ...back, start: back.start + 12 * hour }
  assert.throws(() => propose(ledger, 'b', [{ ...shorter, to: 'c' }], link), RuleError)
  const repayment = propose(ledger, 'a', [shorter], link)
  approve(ledger, repayment, 'b')
  assert.throws(() => propose(ledger, 'b', [], { kind: 'cancel', targetId: original.id }), RuleError)
  assert.throws(() => propose(ledger, 'b', [{ ...first, to: 'c' }], { kind: 'correction', targetId: original.id }), RuleError)
  accrue(ledger, back.end)
  assert.deepEqual(balances(ledger), [{ debtor: 'a', creditor: 'b', minutes: 720 }])
  const extra = { ...back, end: shorter.start, start: back.start - 12 * hour }
  const rest = propose(ledger, 'a', [extra], link, back.end)
  approve(ledger, rest, 'b', back.end + minute)
  assert.deepEqual(balances(ledger), [{ debtor: 'b', creditor: 'a', minutes: 720 }])
  const more = { ...back, start: extra.start - hour, end: extra.start }
  assert.throws(() => propose(ledger, 'a', [more], link), RuleError)
  const undo = propose(ledger, 'a', [], { kind: 'cancel', targetId: rest.id }, back.end + hour)
  approve(ledger, undo, 'b', back.end + 2 * hour)
  assert.deepEqual(balances(ledger), [{ debtor: 'a', creditor: 'b', minutes: 720 }])
})

test('excess return coverage reverses the debt within the same agreement', () => {
  const ledger = emptyLedger()
  const shorter = { ...first, start: first.start + 12 * hour }
  const original = trade(ledger, [shorter])
  const link = { returnFor: original.id }
  const over = propose(ledger, 'b', [back], link)
  approve(ledger, over, 'a')
  accrue(ledger, back.end)
  const excess = [{ debtor: 'b', creditor: 'a', minutes: 720 }]
  assert.deepEqual(balances(ledger), excess)

  const start = first.end + 2 * week
  const rest = { ...first, start, end: start + 12 * hour }
  const duplicate = { ...first, start: rest.end, end: rest.end + 12 * hour }
  assert.throws(() => propose(ledger, 'a', [rest], { returnFor: over.id }, back.end), RuleError)
  assert.throws(() => propose(ledger, 'a', [{ ...rest, to: 'c' }], link, back.end), RuleError)
  const waiting = propose(ledger, 'b', [duplicate], link, back.end)
  const repayment = propose(ledger, 'a', [rest], link, back.end)
  approve(ledger, repayment, 'b', back.end + minute)
  assert.equal(waiting.status, 'stale')
  assert.throws(() => propose(ledger, 'a', [duplicate], link, back.end + minute), RuleError)
  assert.deepEqual(balances(ledger), excess)
  accrue(ledger, rest.end)
  assert.deepEqual(balances(ledger), [])

  const shifted = { ...shorter, start: shorter.start - minute, end: shorter.end - minute }
  const revision = propose(ledger, 'a', [shifted], { kind: 'correction', targetId: original.id }, rest.end)
  approve(ledger, revision, 'b', rest.end + minute)
  assert.deepEqual(balances(ledger), [])
  assert.throws(() => propose(ledger, 'a', [duplicate], { returnFor: revision.id }, rest.end + minute), RuleError)
  const undo = propose(ledger, 'b', [], { kind: 'cancel', targetId: repayment.id }, rest.end + 2 * minute)
  approve(ledger, undo, 'a', rest.end + 3 * minute)
  assert.deepEqual(balances(ledger), excess)
  assert.equal(propose(ledger, 'a', [duplicate], { returnFor: revision.id }, rest.end + 4 * minute).status, 'pending')
})

test('an amended original retains approved returns and closes outdated repayment requests', () => {
  const ledger = emptyLedger()
  const original = trade(ledger)
  const link = { returnFor: original.id }
  const shorter = { ...back, start: back.start + 12 * hour }
  approve(ledger, propose(ledger, 'b', [shorter], link), 'a')
  const rest = { ...back, end: shorter.start }
  const waiting = propose(ledger, 'a', [rest], link)
  const corrected = propose(ledger, 'b', [{ ...first, start: first.start + 12 * hour }], {
    kind: 'correction', targetId: original.id,
  })
  approve(ledger, corrected, 'a')
  assert.equal(waiting.status, 'stale')
  assert.throws(() => propose(ledger, 'b', [rest], { returnFor: corrected.id }), RuleError)
  assert.throws(() => propose(ledger, 'b', [], { kind: 'cancel', targetId: corrected.id }), RuleError)
  accrue(ledger, back.end)
  assert.deepEqual(balances(ledger), [])
})

test('multiple pairs can return different amounts in one agreement with a single vote each', () => {
  const ledger = emptyLedger()
  const other = { ...first, start, end: first.start, to: 'c' }
  const original = propose(ledger, 'a', [first, other])
  approve(ledger, original, 'b')
  approve(ledger, original, 'c')
  const third = { ...back, start: back.end, end: back.end + day, from: 'c' }
  const returns = propose(ledger, 'c', [back, third], { returnFor: original.id })
  approve(ledger, returns, 'b')
  assert.equal(returns.status, 'pending')
  approve(ledger, returns, 'a')
  accrue(ledger, third.end)
  assert.deepEqual(balances(ledger), [{ debtor: 'a', creditor: 'c', minutes: 84 * 60 }])
})

test('ineligible participation and malformed transfers are rejected without mutating the ledger', () => {
  const ledger = emptyLedger()
  for (const actor of ['c', 'other']) assert.throws(() => propose(ledger, actor, [first]), RuleError)
  for (const legs of [
    [], [{ ...first, to: 'x' }], [{ ...first, to: 'a' }],
    [{ ...first, from: 'c' }], [{ ...first, start: first.start + 1 }],
    [{ ...first, start: NaN }], [{ ...first, end: Infinity }],
    [{ ...first, end: first.start }], [{ ...first, end: first.start - minute }],
    [{ ...first, end: first.end + minute }], [first, { ...first, start: first.start + minute }],
  ]) assert.throws(() => propose(ledger, 'a', legs), RuleError)
  for (const invalid of [
    { kind: 'correction' }, { kind: 'cancel' }, { targetId: 'missing' }, { returnFor: 'missing' },
  ] as Partial<Proposal>[]) assert.throws(() => propose(ledger, 'a', [first], invalid), RuleError)
  assert.deepEqual(ledger, emptyLedger())
})
