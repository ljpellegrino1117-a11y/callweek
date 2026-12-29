import { useMemo, useRef, useState, type TouchEvent } from 'react'
import { ArrowLeftRight, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, PencilLine, Plus } from 'lucide-react'
import type { Span } from '../shared/types.ts'
import { barPeriod } from '../shared/calendar.ts'
import { calendarWeeks, callDay, doctor, firstName, initials, intersects, stagedLegs, type Band } from './model.ts'
import { at, canBrowse, clock, dateLabel, day, duration, monthOf, moveMonth, shortZone, timeAt, when, zoned, type Day } from './time.ts'
import { newTrade } from './trades.ts'
import { agendaGroups, formatHandoffRange, swipeMonthDelta } from './useCalendar.ts'
import { Intervals, Name, Route, useDesk } from './ui.tsx'

function Strip({ band }: { band: Band }) {
  const { data: { team } } = useDesk()
  const { span, startColumn, endColumn, kind, lane, extra } = band
  const d = doctor(team, span.doctor)
  return <div aria-hidden="true" className={'strip ' + d.color + ' ' + kind}
    style={{ gridColumn: startColumn + ' / ' + (endColumn + 1), gridRow: lane + 2 }}>
    <span className="strip-label">
      {kind === 'coverage' && <i className="strip-dot" />}
      {kind === 'proposed' && <ArrowLeftRight size={12} />}
      {kind === 'draft' && <><span className="draft-label">Draft · </span><PencilLine size={11} /></>}
      <span className="strip-name">{firstName(team, d.id)}</span>
      <span className="strip-short">{initials(d)}</span>
      {extra && <span className="strip-time"> · {extra}</span>}
    </span>
  </div>
}

type MonthProps = { month: string; spans?: Span[]; move: (month?: string) => void; hideHeader?: boolean }
export function Calendar({ month, spans, move, hideHeader = false }: MonthProps) {
  const { data: { team, now, requests, reviewAvailable, startingDrafts }, open } = useDesk()
  const [hidden, setHidden] = useState<string[]>([])
  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month')
  const grid = useRef<HTMLDivElement>(null)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const first = day(month + '-01')
  const firstDate = team.firstHandoff === undefined ? undefined : zoned(team.firstHandoff, team).toPlainDate().toString()
  const today = zoned(now, team).toPlainDate()
  const weeks = useMemo(() => calendarWeeks(month, team, spans ?? [], requests, hidden, { reviewAvailable, startingDrafts }),
    [team, month, spans, requests, hidden, reviewAvailable, startingDrafts])
  const groups = useMemo(() => agendaGroups(month, team, spans ?? [], requests, hidden),
    [team, month, spans, requests, hidden])
  const previous = moveMonth(month, -1)
  const next = moveMonth(month, 1)
  const shift = (id: string) => {
    setHidden(current => current.includes(id) ? current.filter(i => i !== id)
      : current.length === team.doctors.length - 1 ? [] : [...current, id])
  }

  function onTouchStart(e: TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) {
      touchStart.current = null
      return
    }
    const touch = e.touches[0]
    touchStart.current = { x: touch.clientX, y: touch.clientY }
  }

  function onTouchEnd(e: TouchEvent<HTMLDivElement>) {
    const start = touchStart.current
    touchStart.current = null
    if (!start || e.changedTouches.length !== 1) return
    const touch = e.changedTouches[0]
    const delta = swipeMonthDelta(touch.clientX - start.x, touch.clientY - start.y)
    if (!delta) return
    const target = moveMonth(month, delta)
    if (canBrowse(target)) move(target)
  }

  const modeToggle = <div className="tabs view-toggle" role="group" aria-label="Calendar view">
    <button aria-pressed={viewMode === 'month'} onClick={() => setViewMode('month')}>Month</button>
    <button aria-pressed={viewMode === 'agenda'} onClick={() => setViewMode('agenda')}>Agenda</button>
  </div>

  return <section className="calendar" aria-label={reviewAvailable ? 'Draft call schedule. Verify before use.' : 'Call schedule'}>
    {!hideHeader ? <div className="month-bar">
      <h1 aria-live="polite">
        <button onClick={() => open({ page: 'month' })} title="Choose a month">
          {first.toLocaleString('en-US', { month: 'long' })} <span>{first.year}</span>
          <ChevronDown aria-hidden="true" size={16} />
        </button>
      </h1>
      <div className="month-bar-controls">
        {modeToggle}
        <div className="steppers">
          <button className="icon" disabled={!canBrowse(previous)} onClick={() => move(previous)} aria-label="Previous month"><ChevronLeft size={19} /></button>
          <button onClick={() => move()}>Today</button>
          <button className="icon" disabled={!canBrowse(next)} onClick={() => move(next)} aria-label="Next month"><ChevronRight size={19} /></button>
        </div>
      </div>
    </div> : <div className="calendar-mode-bar">{modeToggle}</div>}
    {viewMode === 'month' ? <>
      <div className="weekdays" aria-hidden="true">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(name => <span key={name}>{name}</span>)}
      </div>
      <div ref={grid} aria-busy={!spans} className={'grid' + (spans ? '' : ' loading')}
        onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={() => { touchStart.current = null }}>
        {weeks.map(({ days, bands, lanes, dayLabels }) => <div key={days[0].toString()} className="week"
          style={{ gridTemplateRows: 'var(--day-height) repeat(' + Math.max(1, lanes) + ',var(--lane-height))' }}>
          {days.map((date, col) => {
            const iso = date.toString()
            const active = date.month === first.month && (!firstDate || iso >= firstDate)
            const current = date.equals(today)
            const info = dayLabels[col]
            return <button className="day" key={iso} disabled={!active || !spans}
              aria-label={dateLabel(date) + (info ? ', ' + info : '')}
              aria-current={current ? 'date' : undefined} data-date={iso} style={{ gridColumn: col + 1 }}
              onClick={() => open({ page: 'day', date })}
              onKeyDown={e => {
                const delta = new Map([['ArrowLeft', -1], ['ArrowRight', 1], ['ArrowUp', -7], ['ArrowDown', 7]]).get(e.key)
                if (!delta) return
                e.preventDefault()
                const target = date.add({ days: delta }).toString()
                grid.current?.querySelector<HTMLButtonElement>('[data-date="' + target + '"]')?.focus()
              }}>
              <span>{date.day}</span>
            </button>
          })}
          {spans && bands.map((band, i) => <Strip key={i} band={band} />)}
        </div>)}
      </div>
    </> : <div className="agenda" aria-busy={!spans}>
      {!spans ? <p role="status" className="agenda-empty">Loading schedule…</p>
        : !groups.length ? <p className="agenda-empty">
          {hidden.length ? 'No shifts match the selected doctors.' : 'No shifts scheduled in this month.'}
        </p>
        : groups.map(group => <div className="agenda-week" key={group.key}>
          <h2 className="agenda-week-title">{group.label}</h2>
          <div className="list">
            {group.items.map((item, i) => item.kind === 'coverage'
              ? <button key={'c-' + item.doctor + '-' + item.start + '-' + i} className="row agenda-row"
                onClick={() => open({ page: 'day', date: item.date })}>
                <span className="agenda-copy">
                  <span className="agenda-head"><Name id={item.doctor} full /></span>
                  <small className="agenda-range">{formatHandoffRange(item.start, item.end, team)}</small>
                </span>
                <span className="agenda-meta">
                  <span className="agenda-duration">{duration(item)}</span>
                  <ChevronRight size={17} className="muted" aria-hidden="true" />
                </span>
              </button>
              : <button key={'p-' + item.request.id + '-' + item.start + '-' + i} className="row agenda-row proposed"
                onClick={() => open({ page: 'request', id: item.request.id })}>
                <span className="agenda-copy">
                  <span className="agenda-head">
                    {item.from ? <Route from={item.from} to={item.doctor} /> : <Name id={item.doctor} full />}
                    <span className={'agenda-proposal-badge' + (item.request.urgent ? ' urgent' : '')}>
                      <ArrowLeftRight size={12} aria-hidden="true" />
                      {item.request.urgent ? 'Urgent · Pending' : item.request.kind === 'cancel' ? 'Cancel · Pending' : 'Pending'}
                    </span>
                  </span>
                  <small className="agenda-range">{formatHandoffRange(item.start, item.end, team)}</small>
                </span>
                <span className="agenda-meta">
                  <span className="agenda-duration">{duration(item)}</span>
                  <ChevronRight size={17} className="muted" aria-hidden="true" />
                </span>
              </button>)}
          </div>
        </div>)}
    </div>}
    <div className="legend" role="group" aria-label="Visible doctors">
      {team.doctors.map(d => <button key={d.id} aria-pressed={!hidden.includes(d.id)} onClick={() => shift(d.id)}>
        <Name id={d.id} />
      </button>)}
      {hidden.length > 0 && <button className="link" onClick={() => setHidden([])}>Show all</button>}
      <span className="legend-key"><i />Proposed</span>
      {reviewAvailable && <span className="legend-key"><i className="draft-key" />Draft</span>}
    </div>
    <div className="calendar-foot">
      {team.firstHandoff !== undefined && firstDate && first.toString() < firstDate
        ? <p>The schedule starts {when(team.firstHandoff, team)}.</p>
        : <p>Call days usually start at {clock(team.handoff)} ({team.zone.replaceAll('_', ' ')}). Tap a date for exact times.</p>}
      <button className="link" onClick={() => open({ page: 'calendars' })}><CalendarPlus size={16} />Calendars</button>
    </div>
  </section>
}

export function MonthPicker({ month }: { month: string }) {
  const { view } = useDesk()
  const [year, setYear] = useState(day(month + '-01').year)
  return <>
    <div className="spread year-picker">
      <button className="icon" aria-label="Previous year" disabled={year <= 2000} onClick={() => setYear(year - 1)}><ChevronLeft /></button>
      <select value={year} aria-label="Year" onChange={e => setYear(Number(e.target.value))}>
        {Array.from({ length: 101 }, (_, i) => <option key={i}>{2000 + i}</option>)}
      </select>
      <button className="icon" aria-label="Next year" disabled={year >= 2100} onClick={() => setYear(year + 1)}><ChevronRight /></button>
    </div>
    <div className="months">
      {Array.from({ length: 12 }, (_, i) => {
        const date = day(year + '-01-01').add({ months: i })
        return <button className={monthOf(date) === month ? 'primary' : 'secondary'} key={i} onClick={() => view(date)}>
          {date.toLocaleString('en-US', { month: 'short' })}
        </button>
      })}
    </div>
  </>
}

export function DayReview({ date, spans }: { date: Day; spans?: Span[] }) {
  const { data, open, view } = useDesk()
  const { team, requests, actor, reviewAvailable } = data
  if (!spans) return <p role="status">Loading coverage…</p>
  const { start, end } = callDay(date, team, spans)
  if (team.firstHandoff !== undefined && start < team.firstHandoff) return <p>The schedule starts {when(team.firstHandoff, team)}.</p>
  const midnight = date.toZonedDateTime(team.zone).epochMilliseconds
  const previous = spans.filter(s => intersects(s, { start: midnight, end: start }))
  const coverage = spans.filter(s => intersects(s, { start, end }))
  const slot = { start: at(date, team), end: at(date.add({ days: 1 }), team) }
  const shown = (leg: Pick<Span, 'start' | 'end'>) => intersects(barPeriod(leg, team), slot)
  const drafts = stagedLegs(data, slot).filter(({ leg }) => shown(leg))
  const pending = requests.filter(r => {
    if (r.status !== 'pending') return false
    const before = requests.find(p => p.id === r.targetId)
    return [...r.legs, ...(before?.legs ?? [])].some(shown)
  })
  function detail(span: Span, early = false) {
    const part = { start: Math.max(span.start, early ? midnight : start), end: Math.min(span.end, early ? start : end) }
    const assigned = span.doctor
    const to = assigned === actor ? team.doctors.find(d => d.id !== actor)!.id : actor
    return <div className="interval" key={part.start}>
      <div className="spread"><Name id={assigned} full /><strong>{duration(part)}</strong></div>
      <p>{timeAt(part.start, team)} to {when(part.end, team)}</p>
      {span.requestId ? <button className="link" onClick={() => open({ page: 'request', id: span.requestId! })}>View agreed change</button>
        : !early && <button className="link" onClick={() => open({ page: 'compose', initial: newTrade(data, date, { ...part, from: assigned, to }) })}>
          <Plus size={16} />Request a swap
        </button>}
    </div>
  }
  return <>
    <div className="spread day-heading">
      <button className="icon" aria-label="Previous day" disabled={start === team.firstHandoff || !canBrowse(monthOf(date.subtract({ days: 1 })))} onClick={() => view(date.subtract({ days: 1 }), true)}><ChevronLeft /></button>
      <h3>{date.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h3>
      <button className="icon" aria-label="Next day" disabled={!canBrowse(monthOf(date.add({ days: 1 })))} onClick={() => view(date.add({ days: 1 }), true)}><ChevronRight /></button>
    </div>
    <p className="hint">{team.zone.replaceAll('_', ' ')} · {shortZone(team, start)}</p>
    {reviewAvailable && <a className="draft-link" href="/review">Draft · Verify before use<ChevronRight size={15} /></a>}
    {drafts.length > 0 && <>
      <h4>Draft changes · {team.name}</h4>
      <p className="hint">These suggestions are still waiting to be submitted.</p>
      {drafts.map(({ id, title, leg }, i) => <div key={i}>
        <a className="link" href={'/review#draft-' + encodeURIComponent(id)}>Review {title}<ChevronRight size={15} /></a>
        <Intervals legs={[leg]} />
      </div>)}
    </>}
    <h4>{reviewAvailable ? 'Draft roster' : 'Confirmed'} from {timeAt(start, team)}</h4>
    <div className="intervals">{coverage.map(s => detail(s))}</div>
    {pending.length > 0 && <>
      <h4>Proposed changes</h4>
      <div className="list">{pending.map(r => <button className="row" key={r.id} onClick={() => open({ page: 'request', id: r.id })}>
        <span>
          {r.kind === 'cancel' ? 'Pending cancellation' : r.kind === 'correction' ? 'Pending correction' : 'Proposed coverage'}
          {r.legs.filter(shown).map((l, i) => <span key={i} className="line"><Route from={l.from} to={l.to} /> · {duration(l)}</span>)}
        </span>
        <ChevronRight size={17} />
      </button>)}</div>
    </>}
    {previous.length > 0 && <>
      <h4>Before {timeAt(start, team)}</h4>
      <p className="hint">These hours belong to the previous call day.</p>
      <div className="intervals">{previous.map(s => detail(s, true))}</div>
    </>}
    <button className="secondary wide" onClick={() => view(date)}>Back to month</button>
  </>
}
