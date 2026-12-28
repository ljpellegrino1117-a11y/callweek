import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeftRight, Check, Plus, Trash2 } from 'lucide-react'
import type { Leg, Proposal, Team } from '../shared/types.ts'
import { firstName, participants, suggestedDay } from './model.ts'
import { at, clock, day, duration, dutyDay, fromLocal, weekStart } from './time.ts'
import { existingCoverage, inputLeg, parseInputs, parseLeg, requestTitle, returnLeg, type InputLeg } from './trades.ts'
import { Intervals, Notice, Plan, useDesk } from './ui.tsx'

function EditShift({ row, index, update, remove }: {
  row: InputLeg; index: number; update: (patch: Partial<InputLeg>) => void; remove?: () => void
}) {
  const { data: { team } } = useDesk()
  const date = /^\d{4}-/.test(row.start) ? day(row.start.slice(0, 10)) : null
  let scheduled = date
  if (date) {
    try { scheduled = dutyDay(fromLocal(row.start, team), team) } catch { scheduled = null }
  }
  const owner = scheduled && team.doctors.find(d => suggestedDay(team, d.id, scheduled).equals(scheduled))
  let elapsed: string | undefined
  try { elapsed = duration(parseLeg(team, row)) } catch {}

  function preset(kind: 'day' | 'week' | 'weekend') {
    if (!date) return
    const monday = weekStart(date)
    const start = kind === 'day' ? date : kind === 'week' ? monday : monday.add({ days: 4 })
    const end = kind === 'day' ? date.add({ days: 1 }) : monday.add({ days: 7 })
    update({
      start: start.toString() + 'T' + (kind === 'weekend' ? '19:00' : team.handoff),
      end: end.toString() + 'T' + team.handoff,
    })
  }
  return <fieldset className="shift-form">
    <legend className="sr">Shift {index + 1}</legend>
    <div className="spread">
      <strong>Shift {index + 1}</strong>
      <span className="inline">
        {elapsed && <strong className="duration">{elapsed}</strong>}
        {remove && <button type="button" className="icon danger" aria-label={'Remove shift ' + (index + 1)} onClick={remove}><Trash2 size={16} /></button>}
      </span>
    </div>
    <div className="fields">
      {(['from', 'to'] as const).map(k => <label key={k}>{k === 'from' ? 'Giving up call' : 'Taking call'}
        <select value={row[k]} onChange={e => update({ [k]: e.target.value })}>
          {team.doctors.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>)}
    </div>
    {(['start', 'end'] as const).map(k => <label className="date-field" key={k}>
      {k === 'start' ? 'Starts' : 'Ends'}
      <input required type="datetime-local" min="2000-01-01T00:00" max="2100-12-31T23:59" step={60}
        value={row[k]} onChange={e => update({ [k]: e.target.value })} />
    </label>)}
    <div className="presets">
      <button type="button" disabled={!date} onClick={() => preset('day')}>Call day</button>
      <button type="button" disabled={!date} onClick={() => preset('weekend')}>Fri 7 PM – Mon</button>
      <button type="button" disabled={!date} onClick={() => preset('week')}>Full week</button>
    </div>
    {owner && owner.id !== row.from && <p className="hint">Regular rotation at this time · {owner.name}</p>}
  </fieldset>
}

function addShift(team: Team, previous: InputLeg, actor: string): InputLeg {
  const after = day(previous.end.slice(0, 10)).add({ days: 1 })
  const next = suggestedDay(team, actor, after)
  const other = previous.from === actor ? previous.to : previous.from
  return inputLeg(team, { from: actor, to: other, start: at(next, team), end: at(next.add({ days: 1 }), team) })
}

export function Compose({ initial }: { initial: Proposal }) {
  const { data, change, busy } = useDesk()
  const { team, actor, requests } = data
  const [rows, setRows] = useState(() => initial.legs.map(leg => inputLeg(team, leg)))
  const [note, setNote] = useState(initial.note)
  const [urgent, setUrgent] = useState(initial.urgent ?? false)
  const [review, setReview] = useState<Leg[] | null>(null)
  const [error, setError] = useState('')
  const target = requests.find(r => r.id === initial.targetId)
  const original = requests.find(r => r.id === initial.returnFor)
  const canAddReturn = rows.length === 1 && !initial.returnFor && !target?.returnFor
  const cancel = initial.kind === 'cancel'
  const correction = initial.kind === 'correction'

  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const root = heading.current?.closest('dialog')
    if (root) {
      root.scrollTop = 0
      heading.current?.focus({ preventScroll: true })
    }
  }, [review])

  function validate(checkActor = true) {
    try {
      const legs = parseInputs(team, rows)
      if (checkActor && !participants(target?.legs ?? legs).has(actor)) {
        throw new Error('You can only submit a request that changes your own coverage.')
      }
      setError('')
      return legs
    } catch (e) {
      setError((e as Error).message)
      return null
    }
  }
  function append(returning: boolean) {
    const legs = validate(false)
    if (!legs) return
    if (returning) {
      const next = returnLeg(team, legs[0], data.now)
      if (!next) return setError('No return fits the calendar range. Choose dates using Add shift.')
      setRows([...rows, inputLeg(team, next)])
    } else setRows([...rows, addShift(team, rows.at(-1)!, actor)])
  }
  function preview(e: FormEvent) {
    e.preventDefault()
    setReview(validate())
  }

  if (review) {
    const proposal = { ...initial, legs: review, note: note.trim(), urgent }
    const { overlaps, adjacent } = existingCoverage(requests, proposal)
    const everyone = participants(target?.legs ?? [], review)
    everyone.delete(actor)
    return <div className="review">
      <h3 ref={heading} tabIndex={-1}>{urgent && 'Urgent · '}{requestTitle(proposal)}</h3>
      <p>{team.zone.replaceAll('_', ' ')}</p>
      {target && <>
        <h4>Currently agreed</h4>
        <Intervals legs={target.legs} />
      </>}
      {cancel ? <Notice>Once approved, all shifts above revert to the original rotation. Any posted hours for this agreement will be reversed.</Notice> :
        <>
          <h4>{correction ? 'Replacement shifts' : 'Proposed shifts'}</h4>
          <Intervals legs={review} />
          {overlaps.length ? <>
            <Notice>These hours overlap an approved change. Edit your request to exclude them, or start a correction from the existing agreement.</Notice>
            <Intervals legs={overlaps} />
          </> : <>
            {adjacent.length > 0 && <>
              <h4>Already scheduled separately</h4>
              <Intervals legs={adjacent} />
              <p className="hint">This coverage connects to the request. Its hours stay with the earlier agreement.</p>
            </>}
            <Plan proposal={proposal} />
          </>}
        </>}
      {note.trim() && <p className="note">{note.trim()}</p>}
      {review.some(l => l.start < data.now) && <Notice>This request includes past coverage. Agreement will be recorded at the actual approval time.</Notice>}
      <p>Submitting records your approval as {firstName(team, actor)}. The schedule stays unchanged until {Array.from(everyone).map(id => firstName(team, id)).join(' and ')} {everyone.size === 1 ? 'agrees' : 'agree'}.</p>
      <div className="actions">
        <button className="primary wide" disabled={busy || overlaps.length > 0} onClick={() => change({ type: 'propose', proposal })}>
          <Check size={18} />{busy ? 'Submitting…' : 'Submit request'}
        </button>
        <button className="link wide" disabled={busy} onClick={() => setReview(null)}>Keep editing</button>
      </div>
    </div>
  }
  return <form className="composer" onSubmit={preview}>
    <p className="hint">All times in {team.zone.replaceAll('_', ' ')}. A call day runs from {clock(team.handoff)} to {clock(team.handoff)} the next day.</p>
    {initial.draftId && <Notice>Starting roster draft. Check every date and time before submitting for fresh approval.</Notice>}
    {target && <>
      <h4>Currently agreed</h4>
      <Intervals legs={target.legs} />
      {correction && <p>Include every shift that should remain after this correction. Existing coverage and credits stay in place during review.</p>}
    </>}
    {original && <>
      <h4>Returning coverage for</h4>
      <Intervals legs={original.legs} />
    </>}
    {rows.map((row, i) => <EditShift key={i} row={row} index={i}
      update={patch => { setRows(rows.map((r, j) => j === i ? { ...r, ...patch } : r)); setError('') }}
      remove={rows.length > 1 ? () => { setRows(rows.filter((_, j) => j !== i)); setError('') } : undefined}
    />)}
    {!cancel && rows.length < 12 && <>
      <div className="append">
        <button type="button" className="link" onClick={() => append(false)}><Plus size={17} />Add shift</button>
        {canAddReturn &&
          <button type="button" className="link" onClick={() => append(true)}><ArrowLeftRight size={16} />Add return</button>}
      </div>
      {canAddReturn && <p className="hint">Leave the return open or add a date now. Every minute counts.</p>}
    </>}
    <label className="note-field">
      {cancel ? 'Reason for cancellation' : correction ? 'What changed?' : 'Source or note (optional)'}
      <textarea rows={3} maxLength={600} value={note} onChange={e => setNote(e.target.value)}
        placeholder="Visible to the team. Keep patient details out." />
    </label>
    <label className="toggle">
      Urgent
      <input type="checkbox" role="switch" checked={urgent} onChange={e => setUrgent(e.target.checked)} />
    </label>
    {urgent && <p className="hint">Urgent requests still need in-app approval. Contact the covering doctor directly.</p>}
    {error && <Notice>{error}</Notice>}
    <button className="primary wide" type="submit">Review request</button>
  </form>
}
