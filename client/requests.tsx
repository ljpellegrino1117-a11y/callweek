import { useEffect, useState } from 'react'
import { ArrowLeftRight, Check, ChevronRight, Clock3, History as HistoryIcon, Share2 } from 'lucide-react'
import type { Audit, Balance, Credit, Leg, Proposal, Request } from '../shared/types.ts'
import { doctor, firstName, participants, planned, waitingFor } from './model.ts'
import { agreement, repayment, requestTitle } from './trades.ts'
import { hours, periodLabel, stamp, when } from './time.ts'
import { requestSharePayload } from './useCalendar.ts'
import { Intervals, Notice, Owed, Plan, Route, useDesk } from './ui.tsx'

const status: Record<Request['status'], string> = {
  pending: 'Pending', approved: 'Approved', declined: 'Declined', withdrawn: 'Withdrawn',
  stale: 'Conflict', superseded: 'Replaced',
}
const audit: Record<Audit['event'], string> = {
  imported: 'Imported',
  proposed: 'Submitted', approved: 'Accepted', declined: 'Declined', withdrawn: 'Withdrew',
  applied: 'Applied', stale: 'Conflict', credited: 'Hours credited', reversed: 'Hours reversed', superseded: 'Replaced',
}

export function waitingLabel(r: Request, actor: string, name: (id: string) => string) {
  return 'Waiting for ' + waitingFor(r).map(id => id === actor ? 'you' : name(id)).join(', ')
}

function ShareAction({ item: r, prominent = false }: { item: Request; prominent?: boolean }) {
  const { data: { team, actor } } = useDesk()
  const [feedback, setFeedback] = useState<'idle' | 'copied' | 'error'>('idle')
  const payload = requestSharePayload(r, team, actor, location.origin)

  useEffect(() => {
    if (feedback === 'idle') return
    const timer = window.setTimeout(() => setFeedback('idle'), 3500)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function share() {
    setFeedback('idle')
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: payload.title, text: payload.text, url: payload.url })
        return
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(payload.text + ' ' + payload.url)
      setFeedback('copied')
    } catch {
      setFeedback('error')
    }
  }

  return <div className={'share-box' + (prominent ? ' prominent' : '')}>
    {prominent && <p>Send the link so everyone involved can review and accept in one tap.</p>}
    <button type="button" className={(prominent ? 'primary' : 'secondary') + ' wide'} onClick={share}>
      {feedback === 'copied' ? <><Check size={17} />Copied link to share</> : <><Share2 size={17} />{payload.label}</>}
    </button>
    {feedback === 'copied' && <p role="status" className="share-status">Copied link to share</p>}
    {feedback === 'error' && <p role="alert" className="hint">Copy this link to share: {payload.url}</p>}
  </div>
}

export function RequestRow({ item: r, label }: { item: Request; label?: string }) {
  const { data: { team, actor, requests }, open } = useDesk()
  const legs = r.legs.length ? r.legs : requests.find(x => x.id === r.targetId)?.legs ?? []
  const leg = legs[0]
  return <button className="row request-row" onClick={() => open({ page: 'request', id: r.id })}>
    <span>
      <span className="line">
        {r.urgent && <strong className="danger">Urgent · </strong>}
        <strong>{label ?? requestTitle(r)}</strong>
        <span className={'status ' + r.status}>{status[r.status]}</span>
      </span>
      {leg && <>
        <span className="line"><Route from={leg.from} to={leg.to} />{legs.length > 1 && ' +' + (legs.length - 1) + ' more'}</span>
        <small>{periodLabel(leg, team)}</small>
      </>}
      {r.status === 'pending' && <small className="pending-label">{waitingLabel(r, actor, id => firstName(team, id))}</small>}
    </span>
    <ChevronRight size={17} />
  </button>
}

export function GoogleNotice({ history = false }: { history?: boolean }) {
  const { data: { googleChanges = [] }, open } = useDesk()
  const mine = googleChanges.filter(c => c.review)
  if (!googleChanges.length || (!history && !mine.length)) return null
  return <button className={history ? 'secondary wide' : 'draft-link wide'}
    onClick={() => open({ page: 'google', id: !history && mine.length === 1 ? mine[0].id : undefined })}>
    {history ? 'Google changes' : mine.length === 1 ? 'Review your Google change' : 'Review your Google changes'}
    {mine.length > 0 && <strong>({mine.length})</strong>}<ChevronRight size={15} />
  </button>
}

export function History({ pending }: { pending?: boolean }) {
  const { data: { requests, team } } = useDesk()
  const [filter, setFilter] = useState(pending ? 'Pending' : 'All')
  const [query, setQuery] = useState('')
  const visible = requests.filter(r => filter === 'All' || status[r.status] === filter)
    .filter(r => {
      const target = requests.find(x => x.id === r.targetId)
      const terms = [requestTitle(r), r.note, ...r.affected.map(id => doctor(team, id).name),
        ...(r.legs.length ? r.legs : target?.legs ?? []).map(leg => periodLabel(leg, team))]
      return terms.join(' ').toLowerCase().includes(query.trim().toLowerCase())
    }).sort((a, b) => b.createdAt - a.createdAt)
  return <div className="stack-view">
    <GoogleNotice history />
    <div className="tabs" role="group" aria-label="Request status">
      {['All', 'Pending', 'Approved'].map(key => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{key}</button>)}
    </div>
    <input type="search" aria-label="Search trades" value={query} onChange={e => setQuery(e.target.value)} placeholder="Doctor, date or note" />
    {visible.length ? <div className="list">{visible.map(r => <RequestRow key={r.id} item={r} />)}</div> :
      <p className="empty">{query.trim() ? 'No matching requests.' : filter === 'Pending' ? 'No pending trades right now.' : 'No trades yet. Tap + to propose a shift swap.'}</p>}
  </div>
}

function CreditLine({ credit: c, link = false }: { credit: Credit; link?: boolean }) {
  const { data: { team }, open } = useDesk()
  return <div className="interval">
    <div className="spread"><Route from={c.from} to={c.to} /><strong>{hours(c.minutes)}</strong></div>
    <small>{c.reversalOf ? 'Reversal' : 'Automatic credit'} · {stamp(c.posted, team)}</small>
    <small>Coverage ended {when(c.due, team)}</small>
    {link && <button className="link" onClick={() => open({ page: 'request', id: c.requestId })}>View agreement</button>}
  </div>
}

function Timeline({ item: r }: { item: Request }) {
  const { data: { team, history, credits } } = useDesk()
  const entries = history.filter(h => h.requestId === r.id)
  const postings = credits.filter(c => c.requestId === r.id)
  return <>
    {postings.length > 0 && <>
      <h4>Posted hours</h4>
      <div className="intervals">{postings.map(c => <CreditLine key={c.id} credit={c} />)}</div>
    </>}
    <h4><HistoryIcon size={16} />Activity</h4>
    <ol className="timeline">
      {entries.map(h => <li key={h.id}>
        <strong>{audit[h.event]}</strong> · {h.actor ? doctor(team, h.actor).name : 'Automatic'}
        <small>{stamp(h.at, team)}</small>
        {h.detail && <small>{h.detail}</small>}
      </li>)}
    </ol>
  </>
}

function ReturnAction({ item: r, balance: b, sources }: { item: Request; balance: Balance; sources: Leg[] }) {
  const { data: { actor, team, now }, open } = useDesk()
  const next = repayment(team, sources, b, now)
  return <div className="interval">
    <Owed balance={b} />
    {next && (actor === b.debtor || actor === b.creditor) &&
      <button className="link" onClick={() => open({ page: 'compose', initial: { kind: 'trade', returnFor: r.id, legs: [next], note: '' } })}>
        <ArrowLeftRight size={16} />Propose return
      </button>}
  </div>
}

function AgreementDetails({ item: r }: { item: Request }) {
  const { data: { requests, actor }, open } = useDesk()
  const { remaining, linked, review, legs } = agreement(requests, r)
  const propose = (kind: 'cancel' | 'correction') => {
    const initial: Proposal = { kind, targetId: r.id, note: '', legs: kind === 'cancel' ? [] : r.legs }
    open({ page: 'compose', initial })
  }
  return <>
    {review.length > 0 && <>
      <h4>Under review</h4>
      <p>Agreed shifts and posted hours stay in place until everyone affected approves.</p>
      <div className="list">{review.map(change => <RequestRow key={change.id} item={change} />)}</div>
    </>}
    {linked.length > 0 && <>
      <h4>Linked returns</h4>
      <div className="list">{linked.map(change => <RequestRow key={change.id} item={change} />)}</div>
    </>}
    {!r.returnFor && <>
      <h4>{remaining.length ? 'Return date needed' : 'All hours scheduled'}</h4>
      {remaining.length > 0 ? <>
        <p className="hint">After all approved shifts and returns</p>
        <div className="intervals">{remaining.map(b => <ReturnAction key={b.debtor + ' ' + b.creditor} item={r} balance={b} sources={legs} />)}</div>
      </> : <p className="hint">No difference once all shifts finish.</p>}
    </>}
    {participants(r.legs).has(actor) && review.length === 0 &&
      <div className="actions">
        <button className="secondary wide" onClick={() => propose('correction')}>Flag hours or correct shifts</button>
        <button className="link danger wide" onClick={() => propose('cancel')}>Request cancellation</button>
      </div>}
  </>
}

function Decisions({ item: r }: { item: Request }) {
  const { data: { actor, team, publication }, busy, change } = useDesk()
  const [confirm, setConfirm] = useState<'decline' | 'withdraw' | null>(null)
  const canApprove = waitingFor(r).includes(actor)
  return <>
    <div className="waiting">
      <strong><Clock3 size={16} />{waitingLabel(r, actor, id => firstName(team, id))}</strong>
      <p>{r.kind === 'trade'
        ? 'Original doctors remain assigned until everyone affected accepts all shifts.'
        : 'Coverage and credited hours stay unchanged during review.'}</p>
      {r.urgent && publication.mode === 'google' && <small>
        {publication.lastSync ? 'Last Google sync · ' + stamp(publication.lastSync, team) : 'First Google sync pending.'}
      </small>}
    </div>
    {confirm ? <div className="actions">
      <p>This closes the entire request and keeps the current schedule.</p>
      <button className="secondary danger wide" disabled={busy} onClick={() => change({ type: confirm, id: r.id })}>
        {confirm === 'decline' ? 'Confirm decline' : 'Confirm withdrawal'}
      </button>
      <button className="link wide" disabled={busy} onClick={() => setConfirm(null)}>Go back</button>
    </div> : <div className="actions">
      {canApprove && <>
        <button className="primary wide" disabled={busy} onClick={() => change({ type: 'approve', id: r.id })}>
          <Check size={18} />Accept as {firstName(team, actor)}
        </button>
        <button className="link danger wide" disabled={busy} onClick={() => setConfirm('decline')}>Decline</button>
      </>}
      {r.author === actor && <button className="link danger wide" disabled={busy} onClick={() => setConfirm('withdraw')}>Withdraw request</button>}
    </div>}
  </>
}

export function RequestDetail({ id, justCreated = false }: { id: string; justCreated?: boolean }) {
  const { data: { team, requests, credits, googleChanges }, open } = useDesk()
  const r = requests.find(item => item.id === id)
  if (!r) return <Notice>Request unavailable. Refresh and try again.</Notice>
  const prior = requests.find(item => item.id === r.targetId)
  const linked = requests.find(item => item.id === r.returnFor)
  const replacement = requests.find(item => item.id === r.replacedBy)
  const source = googleChanges?.find(c => c.resolution?.requestId === id)
  const posted = credits.filter(c => c.requestId === prior?.id)
  return <>
    <div className="spread">
      <h3>{r.urgent && <span className="danger">Urgent · </span>}{requestTitle(r)}</h3>
      <span className={'status ' + r.status}>{status[r.status]}</span>
    </div>
    <p>{r.imported ? 'Imported' : 'Submitted'} by {doctor(team, r.author).name}<small>{stamp(r.createdAt, team)}</small></p>
    {r.status === 'pending' && <ShareAction item={r} prominent={justCreated} />}
    {source ? <button className="link" onClick={() => open({ page: 'google', id: source.id })}>
      See Google change<ChevronRight size={15} />
    </button> : r.note && <p className="note">{r.note}</p>}
    {r.draftId && !r.imported && <p className="hint">From the starting roster review</p>}
    {r.status === 'stale' && <Notice>The schedule changed. Check current coverage before starting a new request.</Notice>}
    {prior && <>
      <h4>{r.status === 'pending' ? 'Currently agreed' : 'Previous version'}</h4>
      <Intervals legs={prior.legs} jump />
      {r.status === 'pending' && posted.length > 0 && <>
        <h4>Current credits · under review</h4>
        <div className="intervals">{posted.map(c => <CreditLine key={c.id} credit={c} />)}</div>
      </>}
      <div className="list"><RequestRow item={prior} label="Original agreement" /></div>
    </>}
    {linked && <div className="list"><RequestRow item={linked} label="Return for" /></div>}
    {r.kind === 'cancel' ?
      <p>{r.status === 'approved' ? 'All previous shifts were canceled.' : 'This would cancel every shift in the agreement and reverse any posted hours.'}</p> :
      <>
        <h4>{r.kind === 'correction' ? 'Replacement shifts' : 'Coverage'} · {team.zone.replaceAll('_', ' ')}</h4>
        <Intervals legs={r.legs} jump />
        {r.status === 'pending' && <Plan proposal={r} />}
      </>}
    {r.status === 'pending' && <Decisions item={r} />}
    {r.status === 'approved' && r.kind !== 'cancel' && <AgreementDetails item={r} />}
    {replacement && <div className="list"><RequestRow item={replacement} label="Replaced by" /></div>}
    <Timeline item={r} />
  </>
}

export function Hours() {
  const { data: { requests, credits, balances } } = useDesk()
  const approved = requests.filter(r => r.status === 'approved' && r.kind !== 'cancel')
  const reviews = requests.filter(r => r.status === 'pending' && r.targetId)
  const scheduled = approved.filter(r => !r.returnFor).map(r => ({ item: r, ...agreement(requests, r) }))
  const expected = planned(approved.flatMap(r => r.legs))
  return <div className="stack-view">
    <h3>Hours owed</h3>
    <p>Each approved shift earns credit automatically at its end, minute for minute.</p>
    <div className="plan">{balances.length ?
      balances.map(b => <Owed key={b.debtor + ' ' + b.creditor} balance={b} />) :
      <strong>No outstanding credits</strong>}</div>
    {reviews.length > 0 && <>
      <h4>Under review</h4>
      <div className="list">{reviews.map(r => <RequestRow key={r.id} item={r} />)}</div>
    </>}
    <h4>After all approved shifts</h4>
    <div className="plan">{expected.length ?
      expected.map(b => <Owed key={b.debtor + ' ' + b.creditor} balance={b} />) :
      <strong>No planned difference</strong>}</div>
    {scheduled.length > 0 && <>
      <h4>Agreements</h4>
      <div className="list">{scheduled.map(({ item, remaining, linked, legs }) => {
        const ids = new Set([item.id, ...linked.filter(l => l.status === 'approved').map(l => l.id)])
        const complete = credits.filter(c => ids.has(c.requestId) && !c.reversalOf).length === legs.length
        return <RequestRow key={item.id} item={item} label={remaining.length ? 'Return date needed' : complete ? 'Settled' : 'Scheduled'} />
      })}</div>
    </>}
    <h4>Credit history</h4>
    {credits.length ? <div className="intervals">
      {credits.toReversed().map(c => <CreditLine key={c.id} credit={c} link />)}
    </div> : <p>No hours have posted yet.</p>}
  </div>
}
