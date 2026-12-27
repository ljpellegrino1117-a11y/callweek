import { createRoot } from 'react-dom/client'
import { ChevronRight, ClipboardCheck } from 'lucide-react'
import { monthOf } from './time.ts'
import { Notice, Sheet, Workspace, type Screen } from './ui.tsx'
import { Calendar, DayReview, MonthPicker } from './calendar.tsx'
import { Compose } from './compose.tsx'
import { History, Hours, RequestDetail, GoogleNotice } from './requests.tsx'
import { GoogleChanges } from './google.tsx'
import { Account, Calendars, Footer, Header, Rail, SignIn, SyncLabel } from './home.tsx'
import { useCalendar } from './useCalendar.ts'
import './style.css'

const titles = {
  history:'History', request:'Request details', compose:'New request', day:'Call day',
  month:'Go to month', hours:'Hours', account:'Account', calendars:'Calendars',
  google:'Google changes',
}

function App() {
  const { entry, data, runs, month, spans, stack, busy, error, syncError, success,
    setSelected, refresh, navigate, change, signOut } = useCalendar()
  const feedback = <>
    {syncError && <Notice>{syncError} {data && 'Displayed coverage may be out of date.'} <button className="link" onClick={refresh}>Retry</button></Notice>}
    {error && <Notice>{error}</Notice>}
    {success && <p role="status" className="success">{success}</p>}
  </>
  if (entry) return <SignIn entry={entry}/>
  if (!data) return <div className="entry"><section>
    <img className="app-icon" src="/callweek.svg" alt=""/>
    <h1>Callweek</h1>{syncError?feedback:<p role="status">Opening calendar…</p>}
  </section></div>

  const screen = stack.at(-1)
  function page(item: Screen) {
    switch (item.page) {
      case 'history': return <History pending={item.pending}/>
      case 'google': return <GoogleChanges id={item.id}/>
      case 'request': return <RequestDetail id={item.id}/>
      case 'compose': return <Compose initial={item.initial}/>
      case 'day': return <DayReview date={item.date} spans={spans}/>
      case 'month': return <MonthPicker month={month}/>
      case 'hours': return <Hours/>
      case 'account': return <Account signOut={signOut}/>
      case 'calendars': return <Calendars/>
    }
  }
  return <Workspace.Provider value={{
    data,busy,change,open:next=>navigate([...stack,next]),
    view:(date,detail)=>{setSelected(monthOf(date));navigate(detail?[{page:'day',date}]:[])},
  }}>
    <div className="shell">
      <main className="window">
        <Header/>
        <GoogleNotice/>
        {data.reviewAvailable && <a href="/review" className="draft-link">
          <ClipboardCheck size={16}/><strong>Draft ·</strong>Review starting roster before use<ChevronRight size={14}/>
        </a>}
        {data.syncConfirmation && <a href="/review" className="draft-link">
          <ClipboardCheck size={16}/><strong><SyncLabel/></strong><ChevronRight size={14}/>
        </a>}
        {!screen && feedback}
        <div className="columns">
          <Calendar month={month} spans={spans} move={setSelected}/>
          <Rail runs={runs} month={month}/>
        </div>
      </main>
      <Footer refresh={refresh}/>
    </div>
    {screen && <Sheet key={stack.length+'-'+screen.page} title={titles[screen.page]}
      close={()=>navigate([])} back={stack.length>1 ? ()=>navigate(stack.slice(0,-1)) : undefined}>
      <div className="feedback">{feedback}</div>
      {page(screen)}
    </Sheet>}
  </Workspace.Provider>
}

createRoot(document.getElementById('root')!).render(<App/>)
