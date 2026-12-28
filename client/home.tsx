import { useEffect, useState, type FormEvent } from 'react'
import { ArrowUpRight, CalendarCheck, CalendarPlus, ChevronRight, CircleCheck, CircleHelp, Clock3, Download, History, LockKeyhole, LogOut, Plus, RefreshCw, ShieldCheck } from 'lucide-react'
import type { Entry, Publication, Request, Span } from '../shared/types.ts'
import { activate, calendarAddress, login, message, saveCalendarAddress } from './api.ts'
import { doctor, firstName, stagedLegs, waitingFor } from './model.ts'
import { newTrade, requestTitle } from './trades.ts'
import { at, day, dateLabel, duration, dutyDay, shortZone, stamp, timeAt, zoned } from './time.ts'
import { waitingLabel } from './requests.tsx'
import { Avatar, Name, Notice, Route, useDesk } from './ui.tsx'

function CalendarEmail({value,disabled}: {value?:string; disabled:boolean}) {
  return <label>Google Calendar email
    <input name="email" type="email" required maxLength={254} autoComplete="email" autoCapitalize="none"
      spellCheck={false} defaultValue={value} disabled={disabled} aria-describedby="email-help"/>
  </label>
}

export function SignIn({ entry }: { entry: Entry }) {
  const [joining,setJoining] = useState(!entry.demo && location.hash==='#join')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  useEffect(()=>{
    if (entry.demo) return
    function changeForm() {
      setJoining(location.hash==='#join')
      setError('')
    }
    window.addEventListener('hashchange',changeForm)
    return ()=>window.removeEventListener('hashchange',changeForm)
  },[entry.demo])

  async function signIn(user: string, password: string, setup?: {code:string;email:string}) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (setup) {
        await activate({user,password,...setup})
        history.replaceState(null,'','/')
      } else await login(user,password)
      window.location.reload()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const user=String(fields.get('user')).trim()
    const password=String(fields.get('password'))
    if (!joining) return void signIn(user,password)
    const code=String(fields.get('code')).replace(/[\s-]/g,'').toUpperCase()
    if (!/^[0-9A-F]{16}$/.test(code)) return setError('Enter all 16 letters and numbers from your setup code.')
    if (password.trim().length<14) return setError('Choose a Callweek password with at least 14 characters.')
    void signIn(user,password,{code,email:String(fields.get('email')).trim()})
  }
  return <main className="entry">
    <section>
      <img className="app-icon" src="/callweek.svg" alt=""/>
      <h1>{joining?'Set up Callweek':'Callweek'}</h1>
      {entry.demo ? <>
        <p>Choose a doctor to explore the demo.</p>
        <div className="list">
          {entry.doctors.map(d=><button className="row" key={d.id} disabled={busy} onClick={()=>signIn(d.id,'')}>
            <span className="inline"><Avatar person={d}/><strong>{d.name}</strong></span><ChevronRight size={18}/>
          </button>)}
        </div>
        <small>All names and shifts are fictional. No live calendars are connected.</small>
      </> : <>
        <p>{joining?'Use the username and personal code your organizer sent you.':'Sign in to your call schedule.'}</p>
        <form key={joining?'join':'login'} method="post" onSubmit={submit}>
          <label>Username<input name="user" required autoComplete="username" autoCapitalize="none" spellCheck={false}/></label>
          {joining ? <>
            <label>Setup code<input name="code" required autoComplete="one-time-code" autoCapitalize="characters"
              spellCheck={false} placeholder="XXXX XXXX XXXX XXXX"/></label>
            <CalendarEmail disabled={busy}/>
            <small id="email-help">Your organizer will verify this address before sharing. It gives Callweek no access to your Google account.</small>
            <label>New Callweek password<input name="password" type="password" required minLength={14} maxLength={256}
              autoComplete="new-password" aria-describedby="password-help"/></label>
            <small id="password-help">Use 14–256 characters. Keep your Google password separate.</small>
          </> : <label>Password<input name="password" type="password" required autoComplete="current-password"/></label>}
          <button className="primary wide" type="submit" disabled={busy}>
            {joining ? busy?'Setting up…':'Set up account' : busy?'Signing in…':'Sign in'}
          </button>
        </form>
      </>}
      {error && <Notice>{error}</Notice>}
      {!entry.demo && <button type="button" className="link wide" disabled={busy}
        onClick={()=>{
          setJoining(!joining)
          setError('')
          location.hash=joining?'':'join'
        }}>
        {joining?'Already set up? Sign in':'Set up account'}
      </button>}
      {!entry.demo && <a href="/help" className="link wide"><CircleHelp size={16}/>How to use Callweek</a>}
    </section>
  </main>
}

export function Header() {
  const { data, open } = useDesk()
  const { team, actor, requests } = data
  const pending = requests.filter(r=>waitingFor(r).includes(actor))
  return <header>
    <div className="brand">
      <img src="/callweek.svg" alt="" className="app-icon"/>
      <div>
        <strong>{team.name}</strong>
        <small>Callweek{data.demo && ' · Demo'}</small>
      </div>
    </div>
    <nav aria-label="Team calendar">
      <button className="link" aria-label="New request" title="New request" onClick={()=>open({page:'compose',initial:newTrade(data)})}>
        <Plus/><span>New request</span>
      </button>
      <button className="link" aria-label="Hours" title="Hours" onClick={()=>open({page:'hours'})}>
        <Clock3/><span>Hours</span>
      </button>
      <button className="link" aria-label={'History'+(pending.length?', '+pending.length+' waiting for you':'')} title="History" onClick={()=>open({page:'history'})}>
        <History/><span>History</span>{pending.length>0 && <b className="badge">{pending.length}</b>}
      </button>
      <button className="icon" aria-label="Account" title="Account" onClick={()=>open({page:'account'})}>
        <Avatar person={doctor(team,actor)}/>
      </button>
    </nav>
  </header>
}

function Featured({ item: r }: { item: Request }) {
  const { data: { team, actor }, open } = useDesk()
  const name = (id: string)=>firstName(team,id)
  return <button className="featured" onClick={()=>open({page:'request',id:r.id})}>
    <span className="spread">
      <strong>{r.urgent && <span className="danger">Urgent · </span>}{requestTitle(r)}</strong>
      <ChevronRight size={17}/>
    </span>
    {r.legs.slice(0,2).map((leg,i)=><span className="feature-leg" key={i}>
      <span className="spread">
        <Route from={leg.from} to={leg.to}/>
        <strong>{duration(leg)}</strong>
      </span>
      <small>{dateLabel(zoned(leg.start,team).toPlainDate(),false)} at {timeAt(leg.start,team)}</small>
    </span>)}
    {r.legs.length>2 && <small>+{r.legs.length-2} more</small>}
    <span className="feature-action"><Clock3 size={14}/>{waitingLabel(r,actor,name)}</span>
  </button>
}

function DraftChanges({month}: {month:string}) {
  const { data, view } = useDesk()
  const {team, startingDrafts=[]} = data
  const first=day(month+'-01')
  const start=at(first,team)
  const end=at(first.add({months:1}),team)
  const changes=stagedLegs(data,{start,end})
  const title=first.toLocaleString('en-US',{month:'long'})
  return <>
    <div className="spread">
      <h2>{title} drafts</h2>
      <a className="link" href="/review">Review all {startingDrafts.length}<ChevronRight size={14}/></a>
    </div>
    {changes.length ? <div className="list draft-list">
      {changes.slice(0,4).map(({id,leg},i)=><button key={id+i} className="row" onClick={()=>view(dutyDay(Math.max(start,leg.start),team),true)}>
        <span>
          <Route from={leg.from} to={leg.to}/>
          <small>{dateLabel(zoned(leg.start,team).toPlainDate(),false)} at {timeAt(leg.start,team)}</small>
        </span>
        <strong>{duration(leg)}</strong>
      </button>)}
    </div> : <p>No drafts for this month.</p>}
    {changes.length>4 && <a className="link" href="/review">See remaining shifts</a>}
    {changes.length>0 && <p className="hint">Striped shifts are awaiting review. They do not change coverage or hours.</p>}
  </>
}

export function Rail({ runs, month }: { runs: Span[]; month:string }) {
  const { data: { now, team, actor, requests, reviewAvailable, startingDrafts, googleChanges }, open, view } = useDesk()
  const hasDrafts = reviewAvailable && !!startingDrafts?.length
  const index = runs.findIndex(r=>r.start<=now && now<r.end)
  const current = runs[index]
  const handoff = index>=0 ? runs[index+1] : undefined
  const mine = runs.find(r=>r.doctor===actor && r.start>now)
  const pending = requests.filter(r=>r.status==='pending').sort((a,b)=>
    Number(!!b.urgent)-Number(!!a.urgent) ||
    Number(waitingFor(b).includes(actor))-Number(waitingFor(a).includes(actor)) ||
    b.createdAt-a.createdAt)
  const label = (ms: number) => dateLabel(zoned(ms,team).toPlainDate(),false)+' · '+timeAt(ms,team)+' '+shortZone(team,ms)
  return <aside className="rail">
    <section className="call-overview">
      <h2>{reviewAvailable?'Today’s rotation · verify before use':'On call now'}</h2>
      {current ? <button className="now" onClick={()=>view(dutyDay(now,team),true)}>
        <Avatar person={doctor(team,current.doctor)}/>
        <strong>{doctor(team,current.doctor).name}</strong>
        <ChevronRight size={18}/>
      </button> : <p>Current coverage unavailable</p>}
      <div className="upcoming">
        {handoff && <button onClick={()=>view(dutyDay(handoff.start,team),true)}>
          <span className="spread"><span>Next handoff</span><Name id={handoff.doctor}/></span>
          <small>{label(handoff.start)}</small>
        </button>}
        {mine && mine!==handoff && <button onClick={()=>view(dutyDay(mine.start,team),true)}>
          <span className="spread"><span>{reviewAvailable?'Your next rotation':'Your next shift'}</span><ChevronRight size={15}/></span>
          <small>{label(mine.start)}</small>
        </button>}
        {!reviewAvailable && mine===handoff && mine && <span className="hint">You’re up next.</span>}
      </div>
    </section>
    <section className="requests">
      {hasDrafts && !pending.length ? <DraftChanges month={month}/> : <>
      <div className="spread">
        <h2>Requests</h2>
        <button className="link" onClick={()=>open({page:'history',pending:true})}>{pending.length} pending<ChevronRight size={14}/></button>
      </div>
      {pending.length ? <Featured item={pending[0]}/> :
        <p className="all-clear"><CircleCheck size={17}/> {reviewAvailable || googleChanges?.some(c=>c.review)?'No pending requests':'All caught up'}</p>}
      </>}
    </section>
  </aside>
}

const publicationStatus = {
  disabled:'Google Calendar is off', queued:'Waiting to sync', current:'Synced with Google', error:'Google sync delayed',
}

function calendarStatus(pub:Publication) {
  return pub.status==='disabled' && pub.message ? 'Google Calendar setup' : publicationStatus[pub.status]
}

export function Footer({ refresh }: { refresh: ()=>void }) {
  const { data: { now, team, publication, demo }, open } = useDesk()
  return <footer>
    <button className={'link '+(publication.status==='error'?'danger':'')} onClick={()=>open({page:'calendars'})}>
      {demo?<LockKeyhole size={14}/>:<CalendarCheck size={15}/>}
      {demo?'Demo · Fictional schedule':calendarStatus(publication)}
    </button>
    <button className="link" onClick={refresh} title={stamp(now,team)}>
      <RefreshCw size={13}/>As of {timeAt(now,team)} {shortZone(team,now)}
    </button>
  </footer>
}

export function SyncLabel() {
  return useDesk().data.syncConfirmation==='waiting' ? 'Calendar sync · Waiting for team' : 'Turn on calendar sync'
}

export function Account({ signOut }: { signOut: ()=>void }) {
  const { data: { team, actor, demo, reviewAvailable, syncConfirmation }, busy, open } = useDesk()
  const me = doctor(team,actor)
  return <>
    <div className="inline">
      <Avatar person={me}/>
      <div><strong>{me.name}</strong><small>{team.name}</small></div>
    </div>
    <div className="list">
      <button className="row" onClick={()=>open({page:'calendars'})}><span className="inline"><CalendarPlus/>Calendars</span><ChevronRight/></button>
      {!demo && <a className="row" href="/help"><span className="inline"><CircleHelp/>How to use Callweek</span><ChevronRight/></a>}
      {(reviewAvailable || syncConfirmation) && <a className="row" href="/review">
        <span className="inline"><ShieldCheck/>{reviewAvailable?'Review starting roster':<SyncLabel/>}</span><ChevronRight/>
      </a>}
      {!demo && <a className="row" href="/account"><span className="inline"><LockKeyhole/>Change password</span><ChevronRight/></a>}
      {!reviewAvailable && <a className="row" href="/api/export" download><span className="inline"><Download/>Export schedule and history</span></a>}
    </div>
    <button disabled={busy} className="secondary wide" onClick={signOut}><LogOut size={17}/>{demo?'Sign out and switch doctor':'Sign out'}</button>
  </>
}

function CalendarAddress({actor}:{actor:string}) {
  const [email,setEmail]=useState<string>()
  const [error,setError]=useState('')
  const [status,setStatus]=useState<'idle'|'saving'|'saved'>('idle')
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    let ignore=false
    calendarAddress(actor).then(result=>{
      if (!ignore) setEmail(result.email ?? '')
    }).catch(e=>{ if (!ignore) setError(message(e)) })
    return ()=>{ ignore=true }
  },[actor,attempt])

  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (status==='saving') return
    const next=String(new FormData(e.currentTarget).get('email')).trim()
    setStatus('saving')
    setError('')
    try {
      await saveCalendarAddress(actor,next)
      setStatus('saved')
    } catch (e) {
      setStatus('idle')
      setError(message(e))
    }
  }
  if (email===undefined) return error
    ? <Notice>{error} <button className="link" onClick={()=>{setError('');setAttempt(i=>i+1)}}>Retry</button></Notice>
    : <p role="status">Loading your calendar address…</p>
  return <form className="calendar-address" method="post" onSubmit={save}
    onInput={()=>{setStatus('idle');setError('')}}>
    <CalendarEmail value={email} disabled={status==='saving'}/>
    <small id="email-help">Use the email you use for Google Calendar. Your organizer will check it before sharing. Callweek can’t see your personal events.</small>
    {error && <Notice>{error}</Notice>}
    {status==='saved' && <p role="status" className="success"><CircleCheck size={17}/>Address saved for review.</p>}
    <button type="submit" className="secondary wide" disabled={status==='saving'}>{status==='saving'?'Saving…':'Save address'}</button>
  </form>
}

export function Calendars() {
  const { data: { team, actor, demo, publication: pub, reviewAvailable, syncConfirmation } } = useDesk()
  const shared = !pub.sharedDoctors || pub.sharedDoctors.includes(actor)
  const address=!demo && (pub.mode==='off' || !shared) && <CalendarAddress key={actor} actor={actor}/>
  if (reviewAvailable || syncConfirmation) return <>
    <h3>{reviewAvailable?'Starting roster under review':'Google Calendar'}</h3>
    {pub.message && <p className={pub.status==='error'?'danger':''}>{pub.message}</p>}
    {reviewAvailable && <p>Calendar downloads are available once the team confirms the starting roster.</p>}
    {address}
    <a className="link wide" href="/help#google">How to connect Google Calendar</a>
    <a className="secondary wide" href="/review">{reviewAvailable?'Review starting roster':<SyncLabel/>}<ChevronRight size={17}/></a>
  </>
  return <>
    <h3>Google Calendar</h3>
    <p className={pub.status==='error'?'danger':''}>
      {pub.mode==='demo'?'Demo calendars are offline.':calendarStatus(pub)}
      {pub.lastSync!==null && <small>Last sync · {stamp(pub.lastSync,team)}</small>}
    </p>
    {pub.mode==='google' && !shared && <p>
      {pub.addressSavedDoctors?.includes(actor)
        ? 'Your email is saved. Your organizer still needs to share Google Calendar access with you before you can add these calendars.'
        : 'Save your Google Calendar email below so your organizer can share Google Calendar access with you.'}
    </p>}
    {address}
    {pub.message && <p>{pub.message}</p>}
    {pub.calendars.length>0 && shared && <>
      <p>On a computer, click your name to add your shifts to Google Calendar. Sign in with the email you gave your team.</p>
      <div className="list">
        {pub.calendars.filter(c=>c.url.startsWith('https://')).sort((a,b)=>Number(b.doctor===actor)-Number(a.doctor===actor)).map(c=>
          <a className="row" key={c.doctor} href={c.url} target="_blank" rel="noreferrer">
            <Name id={c.doctor} full/><span className="inline">{c.doctor===actor && 'My shifts'}<ArrowUpRight size={17}/></span>
          </a>)}
      </div>
    </>}
    {!demo && <a className="link wide" href="/help#google">How to connect Google Calendar</a>}
    <h4>Download a copy</h4>
    <p>Each .ics file is a one-time copy. It won’t receive future changes.</p>
    <div className="list">
      {team.doctors.map(d=><a className="row" key={d.id} href={'/api/calendar/'+encodeURIComponent(d.id)+'.ics'} download>
        <Name id={d.id} full/><span className="inline">.ics<Download size={16}/></span>
      </a>)}
    </div>
  </>
}
