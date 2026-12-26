import { Temporal } from '@js-temporal/polyfill'
import { readFileSync, statSync } from 'node:fs'
import { z } from 'zod'
import { schedule } from './domain.ts'
import { calendarEvents, syncGoogle } from './google.ts'
import { dataPath, type Store } from './store.ts'
import type { Ledger, Publication, Team } from '../shared/types.ts'

const googleSchema = z.strictObject({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  namespace: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  calendars: z.record(z.string(),z.string().endsWith('@group.calendar.google.com')),
  accounts: z.record(z.string(),z.email())
})

const authorized = googleSchema.extend({installationId:z.uuid(),refreshToken:z.string().min(1)})
export type BoundGoogleConfig = z.infer<typeof authorized>
export const authorizationInput = googleSchema.or(authorized)

export function checkBinding(store:Store, config:Pick<BoundGoogleConfig,'installationId'|'accounts'|'calendars'>) {
  if (config.installationId!==store.installationId) throw new Error('Google settings belong to a different installation.')
  const doctors=store.setup.team.doctors
  for (const mapping of [config.accounts,config.calendars]) {
    if (Object.keys(mapping).length!==doctors.length || doctors.some(d=>!Object.hasOwn(mapping,d.id))) {
      throw new Error('Google settings must match this roster’s doctor IDs.')
    }
  }
}

export function googleConfig(path:string):BoundGoogleConfig {
  if (statSync(dataPath(path)).mode & 0o077) throw new Error('Make the Google settings file private with mode 600.')
  return authorized.parse(JSON.parse(readFileSync(path,'utf8')))
}

export function projection(team:Team, ledger:Ledger, installed:number, now:number) {
  const date=(instant:number)=>Temporal.Instant.fromEpochMilliseconds(instant).toZonedDateTimeISO(team.zone).toPlainDate()
  const monday=(d:Temporal.PlainDate)=> d.subtract({days:d.dayOfWeek-1})
    .toZonedDateTime({timeZone:team.zone,plainTime:team.handoff}).epochMilliseconds
  const start=monday(date(installed).subtract({months:3}))
  const end=monday(date(now).add({months:18,weeks:1}))
  return calendarEvents(team,schedule(team,ledger,start,end))
}

type PublisherOptions={store:Store;demo:boolean;now:()=>number;config?:BoundGoogleConfig;send?:typeof syncGoogle}

export function publisher({store,demo,now,config,send=syncGoogle}:PublisherOptions) {
  if (demo && config) throw new Error('Demo mode cannot publish to Google.')
  if (config) checkBinding(store,config)
  const team=store.setup.team
  let posted='', lastSync:number|null=null, retryAt=0, failures=0
  let pending: Promise<void> | undefined
  let dirty=false, stopping=false
  const calendars=config ? team.doctors.map(d=>({
    doctor:d.id, url:'https://calendar.google.com/calendar/r?cid='+encodeURIComponent(config.calendars[d.id])
  })) : []
  function status():Publication {
    const connected=config && store.released()
    return {
      mode:demo?'demo':connected?'google':'off',
      status:!connected?'disabled':failures?'error':pending || !lastSync?'queued':'current',
      lastSync,
      calendars:connected && lastSync!==null?calendars:[],
      message:failures?'Calendar update delayed. Check the team schedule here.':undefined
    }
  }
  async function refresh() {
    if(stopping || !config || !store.released() || now()<retryAt) return
    if(pending) {
      dirty=true
      return pending
    }
    const publish=async()=>{
      const {ledger}=store.current(now())
      const key=ledger.requests.filter(r=>r.status==='approved').map(r=>r.id).join(',')
      if(!failures && lastSync && posted===key && now()-lastSync<3600_000) return
      const events=projection(team,ledger,store.installed,now())
      await send(config,team,events)
      lastSync=now()
      posted=key
      failures=0
    }
    const flush=async()=>{
      do {
        dirty=false
        await publish()
      } while(dirty && !stopping)
    }
    pending=flush().catch(()=>{
      failures++
      retryAt=now()+Math.min(15*60_000,15000*2**Math.min(failures-1,6))
      process.stderr.write('Google Calendar update deferred. Verify settings, connectivity and calendar sharing.\n')
    }).finally(()=>{pending=undefined})
    return pending
  }
  async function close() {
    stopping=true
    await pending
  }
  return {status,refresh,close}
}
