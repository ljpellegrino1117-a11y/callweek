import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeftRight, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, Clock3, Plus, RefreshCw, User } from 'lucide-react'
import { day, monthOf } from './time.ts'
import { newTrade } from './trades.ts'
import { Notice, Sheet, Workspace, type Screen, type Tab } from './ui.tsx'
import { Calendar, DayReview, MonthPicker } from './calendar.tsx'
import { Compose } from './compose.tsx'
import { GoogleNotice, History, Hours, RequestDetail } from './requests.tsx'
import { GoogleChanges } from './google.tsx'
import { Account, Calendars, ChangePassword, Footer, Header, HowToUse, InstallGuide, Notifications, OnCallBar, Rail, SignIn, TeamSetup } from './home.tsx'
import { pullRefreshTriggered, unreadCount, useCalendar } from './useCalendar.ts'
import './style.css'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const titles: Record<Screen['page'], string> = {
  history: 'Trades',
  request: 'Trade details',
  compose: 'New swap',
  day: 'Call day',
  month: 'Choose month',
  hours: 'Hours',
  account: 'Account',
  calendars: 'Google & Apple Calendars',
  notifications: 'Notifications',
  team: 'Team setup',
  google: 'Google changes',
  install: 'Add to Home Screen',
  password: 'Change password',
  help: 'How to use Callweek',
}

const mobileTabs: Partial<Record<Screen['page'], Tab>> = {
  history: 'trades',
  hours: 'hours',
  account: 'account',
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const onChange = () => setMatches(list.matches)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [query])
  return matches
}

const isStandaloneDisplay = () =>
  window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)

function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [isStandalone, setIsStandalone] = useState(isStandaloneDisplay)

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setPromptEvent(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setPromptEvent(null)
      setIsStandalone(true)
    }
    const media = window.matchMedia('(display-mode: standalone)')
    const onDisplay = () => setIsStandalone(isStandaloneDisplay())
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    media.addEventListener('change', onDisplay)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
      media.removeEventListener('change', onDisplay)
    }
  }, [])

  const promptInstall = useCallback(async () => {
    if (!promptEvent) return false
    await promptEvent.prompt()
    const choice = await promptEvent.userChoice
    if (choice.outcome === 'accepted') {
      setPromptEvent(null)
      setIsStandalone(true)
      return true
    }
    return false
  }, [promptEvent])

  return { isStandalone, canPromptInstall: !!promptEvent, promptInstall }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return
  const register = () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

function App() {
  const { entry, data, runs, month, spans, stack, busy, error, syncError, success,
    setSelected, refresh, navigate, change, signOut } = useCalendar()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const { isStandalone, canPromptInstall, promptInstall } = useInstallPrompt()
  const [tab, setTab] = useState<Tab>('calendar')
  const [tradesPending, setTradesPending] = useState(false)
  const pullStart = useRef<{ x: number; y: number } | null>(null)
  const [pullDy, setPullDy] = useState(0)
  const [pullReady, setPullReady] = useState(false)
  const [pullRefreshing, setPullRefreshing] = useState(false)

  useEffect(() => {
    if (!pullRefreshing) return
    const timer = window.setTimeout(() => setPullRefreshing(false), 650)
    return () => window.clearTimeout(timer)
  }, [pullRefreshing])

  function onMobileTouchStart(e: TouchEvent<HTMLElement>) {
    if (!isMobile || e.touches.length !== 1 || window.scrollY > 0 || document.querySelector('dialog[open]')) {
      pullStart.current = null
      return
    }
    const touch = e.touches[0]
    pullStart.current = { x: touch.clientX, y: touch.clientY }
  }

  function onMobileTouchMove(e: TouchEvent<HTMLElement>) {
    const start = pullStart.current
    if (!start || e.touches.length !== 1) return
    if (window.scrollY > 0 || document.querySelector('dialog[open]')) {
      pullStart.current = null
      setPullDy(0)
      setPullReady(false)
      return
    }
    const touch = e.touches[0]
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (dy <= 0 || (Math.abs(dx) > 16 && dy <= Math.abs(dx) * 1.5)) {
      if (Math.abs(dx) > 16 || dy < -8) pullStart.current = null
      setPullDy(0)
      setPullReady(false)
      return
    }
    if (dy > Math.abs(dx) * 1.5) {
      setPullDy(Math.min(72, Math.round(dy * 0.55)))
      setPullReady(pullRefreshTriggered(dy, dx))
    }
  }

  function onMobileTouchEnd(e: TouchEvent<HTMLElement>) {
    const start = pullStart.current
    pullStart.current = null
    if (start && e.changedTouches.length === 1 && window.scrollY <= 0 && !document.querySelector('dialog[open]')) {
      const touch = e.changedTouches[0]
      if (pullRefreshTriggered(touch.clientY - start.y, touch.clientX - start.x)) {
        setPullRefreshing(true)
        refresh()
      }
    }
    setPullDy(0)
    setPullReady(false)
  }

  const pullHeight = pullRefreshing ? 44 : pullDy

  useEffect(() => {
    if (!isMobile || stack.length !== 1) return
    const only = stack[0]
    const nextTab = mobileTabs[only.page]
    if (!nextTab) return
    if (only.page === 'history') setTradesPending(Boolean(only.pending))
    setTab(nextTab)
    navigate([])
  }, [isMobile, stack, navigate])

  const feedback = <>
    {syncError && <Notice>{syncError} {data && 'Displayed coverage may be out of date.'} <button className="link" onClick={refresh}>Retry</button></Notice>}
    {error && <Notice>{error}</Notice>}
    {success && <p role="status" className="success">{success}</p>}
  </>

  if (entry) return <SignIn entry={entry} />
  if (!data) return <div className="entry"><section>
    <img className="app-icon" src="/callweek.svg" alt="" />
    <h1>Callweek</h1>{syncError ? feedback : <p role="status">Opening calendar…</p>}
  </section></div>

  const screen = stack.at(-1)
  const unread = unreadCount(data.requests, data.actor, data.googleChanges)
  const first = day(month + '-01')

  function openScreen(next: Screen) {
    const nextTab = isMobile ? mobileTabs[next.page] : undefined
    if (nextTab) {
      if (next.page === 'history') setTradesPending(Boolean(next.pending))
      setTab(nextTab)
      navigate([])
      return
    }
    navigate([...stack, next])
  }

  function page(item: Screen) {
    switch (item.page) {
      case 'history': return <History pending={item.pending} />
      case 'google': return <GoogleChanges id={item.id} />
      case 'request': return <RequestDetail id={item.id} justCreated={item.justCreated} />
      case 'compose': return <Compose initial={item.initial} />
      case 'day': return <DayReview date={item.date} spans={spans} />
      case 'month': return <MonthPicker month={month} />
      case 'hours': return <Hours />
      case 'account': return <Account signOut={signOut} />
      case 'calendars': return <Calendars />
      case 'notifications': return <Notifications />
      case 'team': return <TeamSetup />
      case 'install': return <InstallGuide />
      case 'password': return <ChangePassword />
      case 'help': return <HowToUse onOpenCalendars={() => openScreen({ page: 'calendars' })} />
    }
  }

  const openCompose = () => openScreen({ page: 'compose', initial: newTrade(data) })

  return <Workspace.Provider value={{
    data, busy, isStandalone, canPromptInstall, promptInstall, change, refresh,
    open: openScreen,
    view: (date, detail) => {
      setSelected(monthOf(date))
      if (isMobile && !detail) setTab('calendar')
      navigate(detail ? [{ page: 'day', date }] : [])
    },
  }}>
    {isMobile ? <div className="mobile-shell">
      <header className="mobile-bar">
        {tab === 'calendar' ? <>
          <h1 aria-live="polite">
            <button className="month-trigger" onClick={() => openScreen({ page: 'month' })} title="Choose month">
              {first.toLocaleString('en-US', { month: 'long' })} <span>{first.year}</span>
              <ChevronDown aria-hidden="true" size={16} />
            </button>
          </h1>
          <div className="mobile-bar-actions">
            <button className="today-pill" onClick={() => setSelected(undefined)}>Today</button>
            <button className="fab-plus" aria-label="New swap" title="New swap" onClick={openCompose}>
              <span className="fab-circle" aria-hidden="true"><Plus size={19} /></span>
            </button>
          </div>
        </> : <>
          <h1 className="tab-title">{tab === 'trades' ? 'Trades' : tab === 'hours' ? 'Hours' : 'Account'}</h1>
          {tab === 'trades' && <div className="mobile-bar-actions">
            <button className="fab-plus" aria-label="New swap" title="New swap" onClick={openCompose}>
              <span className="fab-circle" aria-hidden="true"><Plus size={19} /></span>
            </button>
          </div>}
        </>}
      </header>

      <main className="mobile-main"
        onTouchStart={onMobileTouchStart}
        onTouchMove={onMobileTouchMove}
        onTouchEnd={onMobileTouchEnd}
        onTouchCancel={() => { pullStart.current = null; setPullDy(0); setPullReady(false) }}>
        <div className={'pull-indicator' + (pullHeight > 0 ? ' visible' : '') + (pullReady ? ' ready' : '') + (pullRefreshing ? ' refreshing' : '')}
          style={{ height: pullHeight + 'px' }}
          aria-live="polite">
          {pullHeight > 0 && <>
            <RefreshCw size={15} className={pullRefreshing ? 'spin' : ''} aria-hidden="true" />
            <span>{pullRefreshing ? 'Refreshing…' : pullReady ? 'Release to refresh' : 'Pull to refresh'}</span>
          </>}
        </div>
        {!screen && <div className="mobile-feedback">{feedback}</div>}
        {tab === 'calendar' && <>
          <OnCallBar runs={runs} />
          <GoogleNotice />
          {data.reviewAvailable && <a href="/review" className="draft-link">
            <ClipboardCheck size={16} /><strong>Draft ·</strong>Review starting roster before use<ChevronRight size={14} />
          </a>}
          <Calendar month={month} spans={spans} move={setSelected} hideHeader />
        </>}
        {tab === 'trades' && <div className="tab-body">
          <History key={tradesPending ? 'pending' : 'all'} pending={tradesPending} />
        </div>}
        {tab === 'hours' && <div className="tab-body"><Hours /></div>}
        {tab === 'account' && <div className="tab-body"><Account signOut={signOut} showSyncFoot /></div>}
      </main>

      <nav className="tab-bar" aria-label="Primary navigation">
        <button aria-current={tab === 'calendar' ? 'page' : undefined} onClick={() => { setTab('calendar'); navigate([]) }}>
          <CalendarDays size={22} />
          <span>Calendar</span>
        </button>
        <button aria-current={tab === 'trades' ? 'page' : undefined}
          aria-label={'Trades' + (unread ? ', ' + unread + ' waiting for you' : '')}
          onClick={() => { setTradesPending(false); setTab('trades'); navigate([]) }}>
          <span className="tab-icon-wrap">
            <ArrowLeftRight size={22} />
            {unread > 0 && <b className="badge">{unread}</b>}
          </span>
          <span>Trades</span>
        </button>
        <button aria-current={tab === 'hours' ? 'page' : undefined} onClick={() => { setTab('hours'); navigate([]) }}>
          <Clock3 size={22} />
          <span>Hours</span>
        </button>
        <button aria-current={tab === 'account' ? 'page' : undefined} onClick={() => { setTab('account'); navigate([]) }}>
          <User size={22} />
          <span>Account</span>
        </button>
      </nav>
    </div> : <div className="shell">
      <main className="window">
        <Header />
        <GoogleNotice />
        {data.reviewAvailable && <a href="/review" className="draft-link">
          <ClipboardCheck size={16} /><strong>Draft ·</strong>Review starting roster before use<ChevronRight size={14} />
        </a>}
        {!screen && feedback}
        <div className="columns">
          <Calendar month={month} spans={spans} move={setSelected} />
          <Rail runs={runs} month={month} />
        </div>
      </main>
      <Footer refresh={refresh} />
    </div>}

    {screen && <Sheet key={stack.length + '-' + screen.page} title={titles[screen.page]}
      busy={busy}
      close={() => navigate([])}
      back={stack.length > 1 ? () => navigate(stack.slice(0, -1)) : undefined}>
      <div className="feedback">{feedback}</div>
      {page(screen)}
    </Sheet>}
  </Workspace.Provider>
}

registerServiceWorker()
createRoot(document.getElementById('root')!).render(<App />)
