import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowLeftRight, ArrowUpRight, CalendarCheck, CalendarPlus, Check, ChevronRight,
  CircleCheck, CircleHelp, Clock3, Copy, Download, LockKeyhole, LogOut, Plus,
  RefreshCw, Share, ShieldCheck, Smartphone, SquarePlus,
} from 'lucide-react'
import type { Entry, Publication, Request, Span } from '../shared/types.ts'
import { activate, calendarAddress, calendarAddresses, changePassword, login, message, saveCalendarAddress } from './api.ts'
import { doctor, firstName, stagedLegs, waitingFor } from './model.ts'
import { newTrade, requestTitle } from './trades.ts'
import { at, dateLabel, day, duration, dutyDay, shortZone, stamp, timeAt, zoned } from './time.ts'
import { waitingLabel } from './requests.tsx'
import { unreadCount } from './useCalendar.ts'
import { Avatar, Name, Notice, Route, Sheet, useDesk } from './ui.tsx'

function CalendarEmail({ value, disabled }: { value?: string; disabled: boolean }) {
  return <label>Google Calendar email
    <input name="email" type="email" required maxLength={254} autoComplete="email" autoCapitalize="none"
      spellCheck={false} defaultValue={value} disabled={disabled} aria-describedby="email-help" />
  </label>
}

export function SignIn({ entry }: { entry: Entry }) {
  const [joining, setJoining] = useState(!entry.demo && location.hash === '#join')
  const [showHelp, setShowHelp] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (entry.demo) return
    function changeForm() {
      setJoining(location.hash === '#join')
      setError('')
    }
    window.addEventListener('hashchange', changeForm)
    return () => window.removeEventListener('hashchange', changeForm)
  }, [entry.demo])

  async function signIn(user: string, password: string, setup?: { code: string; email: string }) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (setup) {
        await activate({ user, password, ...setup })
        history.replaceState(null, '', '/')
      } else await login(user, password)
      window.location.reload()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const user = String(fields.get('user')).trim()
    const password = String(fields.get('password'))
    if (!joining) return void signIn(user, password)
    const code = String(fields.get('code')).replace(/[\s-]/g, '').toUpperCase()
    if (!/^[0-9A-F]{16}$/.test(code)) return setError('Enter all 16 letters and numbers from your setup code.')
    if (password.trim().length < 14) return setError('Choose a Callweek password with at least 14 characters.')
    void signIn(user, password, { code, email: String(fields.get('email')).trim() })
  }
  return <main className="entry">
    <section>
      <img className="app-icon" src="/callweek.svg" alt="" />
      <h1>{joining ? 'Set up Callweek' : 'Callweek'}</h1>
      {entry.demo ? <>
        <p>Choose a doctor to explore the demo.</p>
        <div className="list">
          {entry.doctors.map(d => <button className="row" key={d.id} disabled={busy} onClick={() => signIn(d.id, '')}>
            <span className="inline"><Avatar person={d} /><strong>{d.name}</strong></span><ChevronRight size={18} />
          </button>)}
        </div>
        <small>All names and shifts are fictional. No live calendars are connected.</small>
      </> : <>
        <p>{joining ? 'Use the username and personal code your organizer sent you.' : 'Sign in to your call schedule.'}</p>
        <form key={joining ? 'join' : 'login'} method="post" onSubmit={submit}>
          <label>Username<input name="user" required autoComplete="username" autoCapitalize="none" spellCheck={false} /></label>
          {joining ? <>
            <label>Setup code<input name="code" required autoComplete="one-time-code" autoCapitalize="characters"
              spellCheck={false} placeholder="XXXX XXXX XXXX XXXX" /></label>
            <CalendarEmail disabled={busy} />
            <small id="email-help">Your organizer will verify this address before sharing. It gives Callweek no access to your Google account.</small>
            <label>New Callweek password<input name="password" type="password" required minLength={14} maxLength={256}
              autoComplete="new-password" aria-describedby="password-help" /></label>
            <small id="password-help">Use 14–256 characters. Keep your Google password separate.</small>
          </> : <label>Password<input name="password" type="password" required autoComplete="current-password" /></label>}
          <button className="primary wide" type="submit" disabled={busy}>
            {joining ? busy ? 'Setting up…' : 'Set up account' : busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </>}
      {error && <Notice>{error}</Notice>}
      {!entry.demo && <button type="button" className="link wide" disabled={busy}
        onClick={() => {
          setJoining(!joining)
          setError('')
          location.hash = joining ? '' : 'join'
        }}>
        {joining ? 'Already set up? Sign in' : 'Set up account'}
      </button>}
      {!entry.demo && <button type="button" className="link wide" onClick={() => setShowHelp(true)}>
        <CircleHelp size={16} />How to use Callweek
      </button>}
    </section>
    {showHelp && <Sheet title="How to use Callweek" close={() => setShowHelp(false)}>
      <HowToUse />
    </Sheet>}
  </main>
}

export function Header() {
  const { data, open } = useDesk()
  const { team, actor, requests, googleChanges } = data
  const unread = unreadCount(requests, actor, googleChanges)
  return <header className="window-header">
    <div className="brand">
      <img src="/callweek.svg" alt="" className="app-icon" />
      <div>
        <strong>{team.name}</strong>
        <small>Callweek{data.demo && ' · Demo'}</small>
      </div>
    </div>
    <nav aria-label="Team calendar">
      <button className="toolbar-cta" aria-label="New swap" title="New swap" onClick={() => open({ page: 'compose', initial: newTrade(data) })}>
        <Plus size={18} /><span>New swap</span>
      </button>
      <button className="link" aria-label={'Trades' + (unread ? ', ' + unread + ' waiting for you' : '')} title="Trades" onClick={() => open({ page: 'history' })}>
        <ArrowLeftRight size={18} /><span>Trades</span>{unread > 0 && <b className="badge">{unread}</b>}
      </button>
      <button className="link" aria-label="Hours" title="Hours" onClick={() => open({ page: 'hours' })}>
        <Clock3 size={18} /><span>Hours</span>
      </button>
      <button className="icon" aria-label="Account" title="Account" onClick={() => open({ page: 'account' })}>
        <Avatar person={doctor(team, actor)} />
      </button>
    </nav>
  </header>
}

export function OnCallBar({ runs }: { runs: Span[] }) {
  const { data: { now, team, reviewAvailable }, view } = useDesk()
  const index = runs.findIndex(r => r.start <= now && now < r.end)
  const current = runs[index]
  const handoff = index >= 0 ? runs[index + 1] : undefined
  if (!current) {
    return <div className="oncall-bar empty-oncall">
      <span className="muted">Current coverage unavailable</span>
    </div>
  }
  const person = doctor(team, current.doctor)
  const nextLabel = handoff
    ? `Next: ${firstName(team, handoff.doctor)} · ${dateLabel(zoned(handoff.start, team).toPlainDate(), false)} ${timeAt(handoff.start, team)}`
    : reviewAvailable ? 'Draft rotation · verify before use' : 'On call now'
  return <button className="oncall-bar" onClick={() => view(dutyDay(now, team), true)}>
    <Avatar person={person} />
    <span className="oncall-copy">
      <span className="oncall-primary">
        <i className="live-dot" aria-hidden="true" />
        <strong>{person.name}</strong>
        <span className="oncall-tag">On call</span>
      </span>
      <small>{nextLabel}</small>
    </span>
    <ChevronRight size={17} className="muted" aria-hidden="true" />
  </button>
}

function Featured({ item: r }: { item: Request }) {
  const { data: { team, actor }, open } = useDesk()
  const name = (id: string) => firstName(team, id)
  return <button className="featured" onClick={() => open({ page: 'request', id: r.id })}>
    <span className="spread">
      <strong>{r.urgent && <span className="danger">Urgent · </span>}{requestTitle(r)}</strong>
      <ChevronRight size={17} />
    </span>
    {r.legs.slice(0, 2).map((leg, i) => <span className="feature-leg" key={i}>
      <span className="spread">
        <Route from={leg.from} to={leg.to} />
        <strong>{duration(leg)}</strong>
      </span>
      <small>{dateLabel(zoned(leg.start, team).toPlainDate(), false)} at {timeAt(leg.start, team)}</small>
    </span>)}
    {r.legs.length > 2 && <small>+{r.legs.length - 2} more</small>}
    <span className="feature-action"><Clock3 size={14} />{waitingLabel(r, actor, name)}</span>
  </button>
}

function DraftChanges({ month }: { month: string }) {
  const { data, view } = useDesk()
  const { team, startingDrafts = [] } = data
  const first = day(month + '-01')
  const start = at(first, team)
  const end = at(first.add({ months: 1 }), team)
  const changes = stagedLegs(data, { start, end })
  const title = first.toLocaleString('en-US', { month: 'long' })
  return <>
    <div className="spread">
      <h2>{title} drafts</h2>
      <a className="link" href="/review">Review all {startingDrafts.length}<ChevronRight size={14} /></a>
    </div>
    {changes.length ? <div className="list draft-list">
      {changes.slice(0, 4).map(({ id, leg }, i) => <button key={id + i} className="row" onClick={() => view(dutyDay(Math.max(start, leg.start), team), true)}>
        <span>
          <Route from={leg.from} to={leg.to} />
          <small>{dateLabel(zoned(leg.start, team).toPlainDate(), false)} at {timeAt(leg.start, team)}</small>
        </span>
        <strong>{duration(leg)}</strong>
      </button>)}
    </div> : <p>No drafts for this month.</p>}
    {changes.length > 4 && <a className="link" href="/review">See remaining shifts</a>}
    {changes.length > 0 && <p className="hint">Striped shifts are awaiting review. They do not change coverage or hours.</p>}
  </>
}

export function Rail({ runs, month }: { runs: Span[]; month: string }) {
  const { data: { now, team, actor, requests, reviewAvailable, startingDrafts, googleChanges }, open, view } = useDesk()
  const hasDrafts = reviewAvailable && !!startingDrafts?.length
  const index = runs.findIndex(r => r.start <= now && now < r.end)
  const current = runs[index]
  const handoff = index >= 0 ? runs[index + 1] : undefined
  const mine = runs.find(r => r.doctor === actor && r.start > now)
  const pending = requests.filter(r => r.status === 'pending').sort((a, b) =>
    Number(!!b.urgent) - Number(!!a.urgent) ||
    Number(waitingFor(b).includes(actor)) - Number(waitingFor(a).includes(actor)) ||
    b.createdAt - a.createdAt)
  const label = (ms: number) => dateLabel(zoned(ms, team).toPlainDate(), false) + ' · ' + timeAt(ms, team) + ' ' + shortZone(team, ms)
  return <aside className="rail">
    <section className="call-overview">
      <h2>{reviewAvailable ? 'Today’s rotation · verify before use' : 'On call now'}</h2>
      {current ? <button className="now" onClick={() => view(dutyDay(now, team), true)}>
        <Avatar person={doctor(team, current.doctor)} />
        <strong>{doctor(team, current.doctor).name}</strong>
        <ChevronRight size={18} />
      </button> : <p>Current coverage unavailable</p>}
      <div className="upcoming">
        {handoff && <button onClick={() => view(dutyDay(handoff.start, team), true)}>
          <span className="spread"><span>Next handoff</span><Name id={handoff.doctor} /></span>
          <small>{label(handoff.start)}</small>
        </button>}
        {mine && mine !== handoff && <button onClick={() => view(dutyDay(mine.start, team), true)}>
          <span className="spread"><span>{reviewAvailable ? 'Your next rotation' : 'Your next shift'}</span><ChevronRight size={15} /></span>
          <small>{label(mine.start)}</small>
        </button>}
        {!reviewAvailable && mine === handoff && mine && <span className="hint">You’re up next.</span>}
      </div>
    </section>
    <section className="requests">
      {hasDrafts && !pending.length ? <DraftChanges month={month} /> : <>
        <div className="spread">
          <h2>Trades</h2>
          <button className="link" onClick={() => open({ page: 'history', pending: true })}>{pending.length} pending<ChevronRight size={14} /></button>
        </div>
        {pending.length ? <Featured item={pending[0]} /> :
          <p className="all-clear"><CircleCheck size={17} /> {reviewAvailable || googleChanges?.some(c => c.review) ? 'No pending trades' : 'All caught up'}</p>}
      </>}
    </section>
  </aside>
}

const publicationStatus = {
  disabled: 'Google Calendar is off', queued: 'Waiting to sync', current: 'Synced with Google', error: 'Google sync delayed',
}

export function calendarStatus(pub: Publication) {
  return pub.status === 'disabled' && pub.message ? 'Google Calendar setup' : publicationStatus[pub.status]
}

export function Footer({ refresh }: { refresh: () => void }) {
  const { data: { now, team, publication, demo }, open } = useDesk()
  return <footer className="desktop-footer">
    <button className={'link ' + (publication.status === 'error' ? 'danger' : '')} onClick={() => open({ page: 'calendars' })}>
      {demo ? <LockKeyhole size={14} /> : <CalendarCheck size={15} />}
      {demo ? 'Demo · Fictional schedule' : calendarStatus(publication)}
    </button>
    <button className="link" onClick={refresh} title={stamp(now, team)}>
      <RefreshCw size={13} />As of {timeAt(now, team)} {shortZone(team, now)}
    </button>
  </footer>
}

export function Account({ signOut, showSyncFoot = false }: { signOut: () => void; showSyncFoot?: boolean }) {
  const { data: { team, actor, demo, reviewAvailable, publication, now }, busy, isStandalone, open, refresh } = useDesk()
  const me = doctor(team, actor)
  return <div className="stack-view">
    <div className="profile-row">
      <Avatar person={me} />
      <div>
        <strong>{me.name}</strong>
        <small>{team.name}{demo && ' · Demo'}</small>
      </div>
    </div>
    <div className="list">
      <button className="row" onClick={() => open({ page: 'calendars' })}>
        <span className="inline">
          <CalendarPlus size={18} />
          <span className="row-copy">
            <span>Google Calendar</span>
            <small className={publication.status === 'error' ? 'danger' : ''}>{demo ? 'Demo mode · offline' : calendarStatus(publication)}</small>
          </span>
        </span>
        <ChevronRight size={17} />
      </button>
      {!isStandalone && <button className="row" onClick={() => open({ page: 'install' })}>
        <span className="inline"><Smartphone size={18} />Add to Home Screen</span>
        <ChevronRight size={17} />
      </button>}
      <button className="row" onClick={() => open({ page: 'help' })}>
        <span className="inline"><CircleHelp size={18} />How to use Callweek</span>
        <ChevronRight size={17} />
      </button>
      {reviewAvailable && <a className="row" href="/review">
        <span className="inline"><ShieldCheck size={18} />Review starting roster</span>
        <ChevronRight size={17} />
      </a>}
      {!demo && <button className="row" onClick={() => open({ page: 'password' })}>
        <span className="inline"><LockKeyhole size={18} />Change password</span>
        <ChevronRight size={17} />
      </button>}
      {!reviewAvailable && <a className="row" href="/api/export" download>
        <span className="inline"><Download size={18} />Export schedule and history</span>
      </a>}
    </div>
    <button disabled={busy} className="secondary danger wide" onClick={signOut}>
      <LogOut size={17} />{demo ? 'Sign out and switch doctor' : 'Sign out'}
    </button>
    {showSyncFoot && <div className="account-sync-foot">
      <button className="link" onClick={refresh} title={stamp(now, team)}>
        <RefreshCw size={13} />Updated {timeAt(now, team)} {shortZone(team, now)}
      </button>
    </div>}
  </div>
}

function CalendarAddress({ actor }: { actor: string }) {
  const [email, setEmail] = useState<string>()
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let ignore = false
    calendarAddress(actor).then(result => {
      if (!ignore) setEmail(result.email ?? '')
    }).catch(e => { if (!ignore) setError(message(e)) })
    return () => { ignore = true }
  }, [actor, attempt])

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (status === 'saving') return
    const next = String(new FormData(e.currentTarget).get('email')).trim()
    setStatus('saving')
    setError('')
    try {
      await saveCalendarAddress(actor, next)
      setStatus('saved')
    } catch (e) {
      setStatus('idle')
      setError(message(e))
    }
  }
  if (email === undefined) return error
    ? <Notice>{error} <button className="link" onClick={() => { setError(''); setAttempt(i => i + 1) }}>Retry</button></Notice>
    : <p role="status">Loading your calendar address…</p>
  return <form className="calendar-address" method="post" onSubmit={save}
    onInput={() => { setStatus('idle'); setError('') }}>
    <CalendarEmail value={email} disabled={status === 'saving'} />
    <small id="email-help">Use the email you use for Google Calendar. Your organizer will check it before sharing. Callweek can’t see your personal events.</small>
    {error && <Notice>{error}</Notice>}
    {status === 'saved' && <p role="status" className="success"><CircleCheck size={17} />Address saved for review.</p>}
    <button type="submit" className="secondary wide" disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : 'Save address'}</button>
  </form>
}

function TeamGoogleSync({ addresses }: { addresses: Record<string, string | null> }) {
  const { data: { team, publication: pub } } = useDesk()
  const [copiedId, setCopiedId] = useState<string | null>(null)

  useEffect(() => {
    if (!copiedId) return
    const timer = window.setTimeout(() => setCopiedId(null), 2500)
    return () => window.clearTimeout(timer)
  }, [copiedId])

  async function copyEmail(id: string, address: string) {
    try {
      await navigator.clipboard.writeText(address)
      setCopiedId(id)
    } catch {}
  }

  return <>
    <h4>Team Google Sync</h4>
    <p className="hint">Share each colleague’s Google Calendar with their address below. Connected doctors sync automatically.</p>
    <div className="list">
      {team.doctors.map(d => {
        const connected = !!pub.sharedDoctors?.includes(d.id)
        const address = addresses[d.id]
        return <div className="team-sync-row" key={d.id}>
          <div className="team-sync-info">
            <span className="line">
              <Name id={d.id} full />
              <span className={'status ' + (connected ? 'approved' : address ? 'pending' : '')}>
                {connected ? 'Connected' : address ? 'Ready to share' : 'Not signed up yet'}
              </span>
            </span>
            {address && <small className="sync-email">{address}</small>}
          </div>
          {!connected && address && <button type="button" className="copy-pill"
            aria-label={'Copy email for ' + d.name}
            onClick={() => copyEmail(d.id, address)}>
            {copiedId === d.id ? <><Check size={14} />Copied</> : <><Copy size={14} />Copy</>}
          </button>}
        </div>
      })}
    </div>
  </>
}

export function Calendars() {
  const { data: { team, actor, demo, publication: pub, reviewAvailable }, open } = useDesk()
  const [teamAddresses, setTeamAddresses] = useState<Record<string, string | null> | null>(null)
  const [teamAddressesError, setTeamAddressesError] = useState('')
  const [teamAddressesAttempt, setTeamAddressesAttempt] = useState(0)
  const shared = !pub.sharedDoctors || pub.sharedDoctors.includes(actor)
  const address = !demo && (pub.mode === 'off' || !shared) && <CalendarAddress key={actor} actor={actor} />

  useEffect(() => {
    if (demo) return
    let ignore = false
    calendarAddresses(actor).then(result => {
      if (!ignore) {
        setTeamAddressesError('')
        setTeamAddresses(result)
      }
    }).catch(e => {
      if (!ignore) setTeamAddressesError(message(e))
    })
    return () => { ignore = true }
  }, [actor, demo, teamAddressesAttempt])

  const teamSync = teamAddresses
    ? <TeamGoogleSync addresses={teamAddresses} />
    : teamAddressesError
      ? <Notice>{teamAddressesError} <button type="button" className="link" onClick={() => {
          setTeamAddressesError('')
          setTeamAddressesAttempt(i => i + 1)
        }}>Retry</button></Notice>
      : null

  if (reviewAvailable) return <>
    <h3>Starting roster under review</h3>
    {pub.message && <p className={pub.status === 'error' ? 'danger' : ''}>{pub.message}</p>}
    <p>Calendar downloads are available once the team confirms the starting roster.</p>
    {address}
    {teamSync}
    <button type="button" className="link wide" onClick={() => open({ page: 'help' })}>How to connect Google Calendar</button>
    <a className="secondary wide" href="/review">Review starting roster<ChevronRight size={17} /></a>
  </>
  return <>
    <h3>Google Calendar</h3>
    <p className={pub.status === 'error' ? 'danger' : ''}>
      {pub.mode === 'demo' ? 'Demo calendars are offline.' : calendarStatus(pub)}
      {pub.lastSync !== null && <small>Last sync · {stamp(pub.lastSync, team)}</small>}
    </p>
    {pub.mode === 'google' && !shared && <p>
      {pub.addressSavedDoctors?.includes(actor)
        ? 'Your email is saved. Your organizer will share Google Calendar access with you once they check your address.'
        : 'Save your Google Calendar email below so your organizer can share Google Calendar access with you.'}
    </p>}
    {address}
    {pub.message && <p>{pub.message}</p>}
    {pub.calendars.length > 0 && shared && <>
      <p>Tap your name to open your shifts in Google Calendar. Sign in with the email you gave your team.</p>
      <div className="list">
        {pub.calendars.filter(c => c.url.startsWith('https://')).sort((a, b) => Number(b.doctor === actor) - Number(a.doctor === actor)).map(c =>
          <a className="row" key={c.doctor} href={c.url} target="_blank" rel="noreferrer">
            <Name id={c.doctor} full /><span className="inline">{c.doctor === actor && 'My shifts'}<ArrowUpRight size={17} /></span>
          </a>)}
      </div>
    </>}
    {teamSync}
    {!demo && <button type="button" className="link wide" onClick={() => open({ page: 'help' })}>How to connect Google Calendar</button>}
    <h4>Download a copy</h4>
    <p>Each .ics file is a one-time copy. It won’t receive future changes.</p>
    <div className="list">
      {team.doctors.map(d => <a className="row" key={d.id} href={'/api/calendar/' + encodeURIComponent(d.id) + '.ics'} download>
        <Name id={d.id} full /><span className="inline">.ics<Download size={16} /></span>
      </a>)}
    </div>
  </>
}

export function InstallGuide() {
  const { canPromptInstall, promptInstall } = useDesk()
  const [installed, setInstalled] = useState(false)
  const [installing, setInstalling] = useState(false)

  async function install() {
    setInstalling(true)
    try {
      const ok = await promptInstall()
      if (ok) setInstalled(true)
    } finally {
      setInstalling(false)
    }
  }

  return <>
    <h3>Add Callweek to your phone</h3>
    <p>Open Callweek from your home screen in one tap, full-screen like a native calendar app.</p>
    {installed && <p role="status" className="success"><CircleCheck size={17} />Callweek was added to your home screen.</p>}
    {canPromptInstall && !installed && <button className="primary wide" disabled={installing} onClick={install}>
      <Smartphone size={18} />{installing ? 'Installing…' : 'Install Callweek'}
    </button>}
    <h4>On iPhone (Safari)</h4>
    <ol className="install-steps">
      <li>
        <span className="step-icon" aria-hidden="true"><Share size={18} /></span>
        <div>
          <strong>Tap the Share button</strong>
          <small>In Safari’s bottom bar (the square with an arrow pointing up).</small>
        </div>
      </li>
      <li>
        <span className="step-icon" aria-hidden="true"><SquarePlus size={18} /></span>
        <div>
          <strong>Tap Add to Home Screen</strong>
          <small>Scroll down the share sheet until you see it.</small>
        </div>
      </li>
      <li>
        <span className="step-icon" aria-hidden="true"><Check size={18} /></span>
        <div>
          <strong>Tap Add</strong>
          <small>Callweek appears on your home screen right away.</small>
        </div>
      </li>
    </ol>
    {!canPromptInstall && <p className="hint">On Android Chrome, tap the browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>}
  </>
}

export function ChangePassword() {
  const { data: { team, actor } } = useDesk()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const me = doctor(team, actor)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const fields = new FormData(e.currentTarget)
    const current = String(fields.get('current'))
    const next = String(fields.get('next'))
    const repeat = String(fields.get('repeat'))
    if (next.trim().length < 14) return setError('Use at least 14 characters for your new password.')
    if (next !== repeat) return setError('New passwords do not match.')
    setBusy(true)
    setError('')
    try {
      await changePassword(actor, current, next)
      window.location.replace(location.pathname)
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return <form className="password-form" method="post" onSubmit={submit} onInput={() => setError('')}>
    <p>Signed in as <strong>{me.name}</strong> ({actor}).</p>
    <label>Current password
      <input name="current" type="password" required maxLength={256} autoComplete="current-password" disabled={busy} />
    </label>
    <label>New password
      <input name="next" type="password" required minLength={14} maxLength={256} autoComplete="new-password" disabled={busy} />
    </label>
    <label>Repeat new password
      <input name="repeat" type="password" required minLength={14} maxLength={256} autoComplete="new-password" disabled={busy} />
    </label>
    <p className="hint">Use at least 14 characters. Changing your password signs you out on every device.</p>
    {error && <Notice>{error}</Notice>}
    <button type="submit" className="primary wide" disabled={busy}>
      <LockKeyhole size={17} />{busy ? 'Updating password…' : 'Change password'}
    </button>
  </form>
}

export function HowToUse({ onOpenCalendars }: { onOpenCalendars?: () => void }) {
  return <div className="help-guide">
    <p>A shift that ends the next morning shows on the day it starts. Tap any date to see exact handoff times.</p>
    <div className="list">
      <details className="help-item" open>
        <summary>Google Calendar sync</summary>
        <p>Open <strong>Account → Google Calendar</strong> to check your email. Once your organizer shares access, tap <strong>My shifts</strong> to add your Callweek calendar in Google. Approved trades update automatically, and your personal events stay private.</p>
        {onOpenCalendars && <button type="button" className="link" onClick={onOpenCalendars}>Open Google Calendar<ChevronRight size={15} /></button>}
      </details>
      <details className="help-item">
        <summary>Trade a shift</summary>
        <p>Tap <strong>+</strong>, pick who is giving up call and who is taking call, and set the dates. Tap <strong>Add return</strong> to include a payback shift. Tap <strong>Review request</strong>, then <strong>Submit request</strong> — and share the link right away so your colleague can accept in one tap.</p>
      </details>
      <details className="help-item">
        <summary>Accept or fix a trade</summary>
        <p>Open <strong>Trades</strong> to accept or decline pending requests. On an approved trade, tap <strong>Flag hours or correct shifts</strong> to propose a change.</p>
      </details>
      <details className="help-item">
        <summary>Edit a shift in Google Calendar</summary>
        <p>Move or remove a shift on your own Callweek calendar in Google, or add an event named <strong>On call</strong> (no guests or repeats). Give it a minute, then open <strong>Trades → Google changes</strong> to review and submit it for approval.</p>
      </details>
      <details className="help-item">
        <summary>Install on your phone</summary>
        <p>Open <strong>Account → Add to Home Screen</strong> for one-tap install on Android or quick Safari steps on iPhone.</p>
      </details>
      <details className="help-item">
        <summary>Check hours</summary>
        <p>Open <strong>Hours</strong> to see who owes whom. Approved shifts earn credit automatically minute for minute once each shift ends.</p>
      </details>
    </div>
  </div>
}
