import { useCallback, useEffect, useRef, useState } from 'react'
import type { Command, Entry, Snapshot, Span } from '../shared/types.ts'
import { draft, HttpError, logout, message, sameView, session, state, submit, upcoming } from './api.ts'
import { continuous } from './model.ts'
import { monthOf, zoned } from './time.ts'
import type { Screen } from './ui.tsx'

const currentMonth = (data: Snapshot)=>monthOf(zoned(data.now,data.team).toPlainDate())

export function useCalendar() {
  const [entry,setEntry] = useState<Entry>()
  const [data,setData] = useState<Snapshot>()
  const [extra,setExtra] = useState<{month:string;data:Snapshot}>()
  const [runs,setRuns] = useState<Span[]>([])
  const [selected,setSelected] = useState<string>()
  const [stack,setStack] = useState<Screen[]>([])
  const [busy,setBusy] = useState(false)
  const [awaitingRead,setAwaitingRead] = useState(false)
  const [error,setError] = useState('')
  const [syncError,setSyncError] = useState('')
  const [success,setSuccess] = useState('')
  const actor = useRef<string | null>(null)
  const retry = useRef<{body:string;key:string} | null>(null)
  const params = useRef(new URLSearchParams(location.search))
  const [refreshCount,setRefreshCount] = useState(0)
  const refresh = useCallback(()=>setRefreshCount(i=>i+1),[])

  useEffect(()=>{
    if (busy || entry) return
    let ignore = false
    async function load() {
      try {
        const fresh = await state()
        if (ignore) return
        if (actor.current && actor.current!==fresh.actor) {
          window.location.reload()
          return
        }
        actor.current = fresh.actor
        setData(fresh)
        setAwaitingRead(false)
        setRuns(continuous(fresh.spans))
        setSyncError('')
        const another = selected && selected!==currentMonth(fresh)
        const [calendar,next] = await Promise.all([another?state(selected):undefined,upcoming(fresh)])
        if (ignore) return
        if (calendar && selected) {
          if (!sameView(fresh,calendar)) {
            setSyncError('The schedule changed while loading this month.')
            return
          }
          setExtra({month:selected,data:calendar})
        }
        setRuns(next)
        const id = params.current.get('review')
        const request = params.current.get('request')
        const open = params.current.get('open')
        if (id && fresh.reviewAvailable) {
          const initial = await draft(id)
          if (ignore) return
          setStack([{page:'compose',initial:{...initial.draft,draftId:id}}])
        } else if (request) setStack([{page:'request',id:request}])
        else if (open==='calendars' || open==='history' || open==='hours') setStack([{page:open}])
        if (id || request || open) {
          params.current = new URLSearchParams()
          history.replaceState(null,'',location.pathname)
        }
      } catch (e) {
        if (ignore) return
        setAwaitingRead(false)
        if (e instanceof HttpError && e.status===401) {
          setData(undefined)
          setStack([])
          setExtra(undefined)
          actor.current = null
          try {
            const info = await session()
            if (!ignore) setEntry(info)
          } catch (reason) {
            if (!ignore) setSyncError(message(reason))
          }
        } else if (e instanceof HttpError && params.current.has('review') && e.status===404) {
          params.current = new URLSearchParams()
          setError(message(e))
        } else setSyncError(message(e))
      }
    }
    void load()
    return ()=>{ignore=true}
  },[busy,entry,refreshCount,selected])

  useEffect(()=>{
    if (!data || busy) return
    const check = ()=>{ if (document.visibilityState==='visible') refresh() }
    const timer = window.setInterval(check,30000)
    const boundary = data.spans.find(span=>span.end>data.now)?.end
    const delay = boundary ? boundary-data.now : Infinity
    const handoff = delay<30000 ? window.setTimeout(check,delay+100) : undefined
    window.addEventListener('focus',check)
    document.addEventListener('visibilitychange',check)
    return ()=>{
      window.clearInterval(timer)
      window.clearTimeout(handoff)
      window.removeEventListener('focus',check)
      document.removeEventListener('visibilitychange',check)
    }
  },[data,busy,refresh])

  useEffect(()=>{
    if (!success) return
    const timer = window.setTimeout(()=>setSuccess(''),4500)
    return ()=>window.clearTimeout(timer)
  },[success])

  function navigate(next: Screen[]) {
    setError('')
    setSuccess('')
    setStack(next)
  }

  async function change(action: Command) {
    if (busy || awaitingRead || !data) return
    setBusy(true)
    setError('')
    try {
      const body = JSON.stringify(action)
      if (retry.current?.body!==body) retry.current = {body,key:crypto.randomUUID()}
      await submit(action,data.actor,retry.current.key)
      setAwaitingRead(true)
      retry.current = null
      if (action.type==='propose' || action.type==='requestGoogle') {
        navigate([{page:'history'}])
        setSuccess('Submitted for approval.')
      } else if (action.type==='dismissGoogle') {
        setSuccess('Current schedule kept.')
      } else {
        setSuccess({approve:'Acceptance recorded.',decline:'Request declined.',withdraw:'Request withdrawn.'}[action.type])
      }
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  async function signOut() {
    if (busy) return
    setBusy(true)
    try {
      await logout()
      window.location.replace(location.pathname)
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }

  const month = selected ?? (data ? currentMonth(data) : '')
  const spans = data && (month===currentMonth(data) ? data.spans : extra?.month===month && sameView(data,extra.data) ? extra.data.spans : undefined)
  return { entry, data, runs, month, spans, stack, busy:busy || awaitingRead, error, syncError, success, setSelected, refresh, navigate, change, signOut }
}
