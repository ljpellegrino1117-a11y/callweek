import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { GoogleReview } from '../shared/types.ts'
import { firstName, participants } from './model.ts'
import { RequestRow } from './requests.tsx'
import { periodLabel, stamp, when } from './time.ts'
import { Intervals, Name, Notice, Plan, useDesk } from './ui.tsx'

function reviewLabel(edit: GoogleReview) {
  if (edit.resolution) return edit.resolution.requestId ? 'Request sent' : 'Schedule kept'
  return edit.review ? 'Review request' : 'Waiting for review'
}

export function GoogleChanges({ id }: { id?: string }) {
  const { data: { googleChanges = [], team, version }, open } = useDesk()
  if (id) {
    const edit = googleChanges.find(c => c.id === id)
    return edit ? <GoogleDetail key={version} edit={edit} /> : <Notice>This Google change is unavailable.</Notice>
  }
  const ordered = googleChanges.toSorted((a, b) => Number(!a.review) - Number(!b.review))
  return <>
    <p>Each doctor reviews edits from their own call calendar. Callweek keeps the current shifts until everyone involved agrees.</p>
    <div className="list">
      {ordered.map(c => <button key={c.id} className="row request-row" onClick={() => open({ page: 'google', id: c.id })}>
        <span>
          <Name id={c.doctor} /><span className={'status ' + (c.review ? 'pending' : '')}>{reviewLabel(c)}</span>
          <small>{!c.before ? 'Added' : c.after ? 'Changed' : 'Removed'} · {periodLabel(c.after ?? c.before!, team)}</small>
        </span>
        <ChevronRight size={17} />
      </button>)}
    </div>
  </>
}

function GoogleDetail({ edit }: { edit: GoogleReview }) {
  const { data: { team, actor, version, requests }, busy, change } = useDesk()
  const { before, after, review, resolution, id } = edit
  const [cover, setCover] = useState('')
  const [dismiss, setDismiss] = useState(false)
  const proposal = review?.options.find(o => o.cover === (cover || undefined))?.proposal
  const prior = requests.find(r => r.id === proposal?.targetId)
  const linked = requests.filter(r => r.id === resolution?.requestId || review?.conflicts.includes(r.id))
  const others = Array.from(participants(prior?.legs ?? [], proposal?.legs)).filter(id => id !== actor)
  return <>
    <div>
      <h3><Name id={edit.doctor} /> · Google Calendar</h3>
      <small>Seen {stamp(edit.detectedAt, team)} · {team.zone.replaceAll('_', ' ')}</small>
    </div>
    <div className="intervals">
      {[before, after].map((period, i) => <div className="interval" key={i}>
        <strong>{i ? 'Google edit' : 'Before'}</strong>
        {period ? <div className="range">
          <span>{when(period.start, team)}</span><span>to {when(period.end, team)}</span>
        </div> : <p>{i ? 'Shift removed' : 'No previous shift'}</p>}
      </div>)}
    </div>
    {!before && review && <p>This edit is saved. You can remove the extra “On call” entry from Google to avoid a second copy.</p>}
    {resolution ? <p>{firstName(team, resolution.actor)} {resolution.requestId ? 'sent a request' : 'kept the schedule'} · {stamp(resolution.at, team)}</p>
      : !review && <p>Waiting for {firstName(team, edit.doctor)} to review this change.</p>}
    {review?.message && <p>{review.message}</p>}
    {linked.length > 0 && <div className="list">{linked.map(r => <RequestRow key={r.id} item={r} />)}</div>}
    {review && (dismiss ? <div className="actions">
      <p>Keep all shifts and hours as they are? This closes the Google change.</p>
      <button className="secondary wide" disabled={busy} onClick={() => change({ type: 'dismissGoogle', id })}>Yes, keep schedule</button>
      <button className="link wide" disabled={busy} onClick={() => setDismiss(false)}>Go back</button>
    </div> : <>
      {review.options[0]?.cover && <label>Who will cover the hours you give up?
        <select value={cover} onChange={e => setCover(e.target.value)}>
          <option value="">Choose a doctor</option>
          {review.options.map(o => <option key={o.cover} value={o.cover}>{firstName(team, o.cover!)}</option>)}
        </select>
      </label>}
      {proposal && <>
        {prior && <><h4>Current agreement</h4><Intervals legs={prior.legs} /></>}
        {proposal.kind === 'cancel' ? <Notice>This cancels the agreement and reverses its credits if approved.</Notice> :
          <><h4>{prior ? 'Replacement agreement' : 'Proposed changes'}</h4>
            <Intervals legs={proposal.legs} /><Plan proposal={proposal} /></>}
        <p>Sending counts as your approval. Your shifts stay the same until {others.map(d => firstName(team, d)).join(' and ')} {others.length === 1 ? 'agrees' : 'agree'}.</p>
        <button className="primary wide" disabled={busy} onClick={() => change({ type: 'requestGoogle', id, version, cover: cover || undefined })}>
          Submit request
        </button>
      </>}
      <button className="link wide" disabled={busy} onClick={() => setDismiss(true)}>Keep current schedule</button>
    </>)}
  </>
}
