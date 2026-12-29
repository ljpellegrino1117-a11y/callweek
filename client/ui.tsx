import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowRight, ChevronLeft, CircleAlert, X } from 'lucide-react'
import type { Balance, Command, Doctor, Leg, Proposal, Snapshot } from '../shared/types.ts'
import { doctor, firstName, initials, planned } from './model.ts'
import { projected } from './trades.ts'
import { duration, dutyDay, hours, when, type Day } from './time.ts'

export type Tab = 'calendar' | 'trades' | 'hours' | 'account'

export type Screen =
  | { page: 'history'; pending?: boolean }
  | { page: 'google'; id?: string }
  | { page: 'request'; id: string; justCreated?: boolean }
  | { page: 'compose'; initial: Proposal }
  | { page: 'day'; date: Day }
  | { page: 'month' | 'hours' | 'account' | 'calendars' | 'notifications' | 'team' | 'install' | 'password' | 'help' }

type Desk = {
  data: Snapshot
  busy: boolean
  isStandalone: boolean
  canPromptInstall: boolean
  promptInstall: () => Promise<boolean>
  open: (screen: Screen) => void
  view: (date: Day, detail?: boolean) => void
  change: (action: Command) => void
  refresh: () => void
}

export const Workspace = createContext<Desk | null>(null)
export function useDesk() {
  const desk = useContext(Workspace)
  if (!desk) throw new Error('Missing calendar')
  return desk
}

export function Avatar({ person }: { person: Doctor }) {
  return <span className={'avatar ' + person.color} aria-hidden="true">{initials(person)}</span>
}

export function Name({ id, full }: { id: string; full?: boolean }) {
  const { data: { team } } = useDesk()
  const person = doctor(team, id)
  return <span className="person">
    <i className={'dot ' + person.color} aria-hidden="true" />{full ? person.name : firstName(team, id)}
  </span>
}

export function Route({ from, to, full }: { from: string; to: string; full?: boolean }) {
  return <span className="route">
    <Name id={from} full={full} />
    <ArrowRight size={15} className="muted" aria-hidden="true" /><span className="sr">gives call to</span>
    <Name id={to} full={full} />
  </span>
}

export function Owed({ balance: b }: { balance: Balance }) {
  return <div className="owes"><Name id={b.debtor} /> owes <Name id={b.creditor} /><strong>{hours(b.minutes)}</strong></div>
}

export function Plan({ proposal }: { proposal: Proposal }) {
  const { data: { requests } } = useDesk()
  const legs = projected(requests, proposal)
  const kept = legs.slice(0, legs.length - proposal.legs.length)
  const totals = planned(legs)
  return <>
    {kept.length > 0 && <>
      <h4>Other approved shifts in this exchange</h4>
      <Intervals legs={kept} />
    </>}
    <div className="plan">
      {totals.length ? <><small>If all shifts are completed</small>
        {totals.map(b => <Owed key={b.debtor + ' ' + b.creditor} balance={b} />)}
      </> : <strong>Even exchange · 0h difference</strong>}
    </div>
  </>
}

export function Intervals({ legs, jump = false }: { legs: Leg[]; jump?: boolean }) {
  const { data: { team }, view } = useDesk()
  return <div className="intervals">
    {legs.map((leg, i) => <div className="interval" key={i}>
      <div className="spread"><Route from={leg.from} to={leg.to} full /><strong>{duration(leg)}</strong></div>
      <div className="range">
        <span>{when(leg.start, team)}</span>
        <span>to {when(leg.end, team)}</span>
      </div>
      {jump && <button className="link" onClick={() => view(dutyDay(leg.start, team), true)}>Show on calendar</button>}
    </div>)}
  </div>
}

export function Notice({ children }: { children: ReactNode }) {
  return <div role="alert" className="notice">
    <CircleAlert size={17} aria-hidden="true" /><div>{children}</div>
  </div>
}

type SheetProps = { title: string; back?: () => void; close: () => void; busy?: boolean; children: ReactNode }
export function Sheet({ title, back, close, busy = false, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const label = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    label.current?.focus()
    return () => el.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby="sheet-title"
    onClick={e => { if (e.target === dialog.current && !busy) close() }}
    onCancel={e => {
      e.preventDefault()
      if (!busy) (back || close)()
    }}>
    <div className="sheet-frame">
      <div className="sheet-head">
        <div className="sheet-grab" aria-hidden="true"><span /></div>
        <div className="sheet-head-row">
          {back ? <button className="icon" aria-label="Back" disabled={busy} onClick={back}><ChevronLeft size={20} /></button> : <span />}
          <h2 id="sheet-title" ref={label} tabIndex={-1}>{title}</h2>
          <button className="icon close" aria-label="Close" disabled={busy} onClick={close}><X size={18} /></button>
        </div>
      </div>
      <div className="sheet-body">{children}</div>
    </div>
  </dialog>
}
