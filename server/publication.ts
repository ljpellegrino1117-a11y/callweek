import { Temporal } from '@js-temporal/polyfill'
import { readFileSync, statSync } from 'node:fs'
import { z } from 'zod'
import { schedule } from './domain.ts'
import { calendarEvents, syncGoogle } from './google.ts'
import { checkTargets, googleClient, type CalendarApi, type GoogleConfig } from './google/api.ts'
import { dataPath, type Store } from './store.ts'
import type { GoogleChange } from '../shared/google.ts'
import type { Ledger, Publication, Team } from '../shared/types.ts'

const readerEmail = z.email().toLowerCase().refine(
  email => !email.endsWith('@group.calendar.google.com') && !email.endsWith('.iam.gserviceaccount.com')
)
const readerList = z.array(readerEmail).transform(list => [...new Set(list)])

const googleSchema = z.strictObject({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  namespace: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  calendars: z.record(z.string(),z.string().endsWith('@group.calendar.google.com')),
  accounts: z.record(z.string(),z.email()),
  readers: readerList.optional()
})

const authorized = googleSchema.extend({installationId:z.uuid(),refreshToken:z.string().min(1)})
const service = authorized.pick({installationId:true,namespace:true,calendars:true,readers:true}).extend({
  ownerDoctor:z.string().min(1), ownerEmail:z.email().toLowerCase(),
  clientEmail:z.email().toLowerCase().endsWith('.iam.gserviceaccount.com'), privateKey:z.string().min(1)
})
export type BoundGoogleConfig = z.infer<typeof authorized> | z.infer<typeof service>
export const authorizationInput = googleSchema.or(authorized)

export function checkBinding(store:Store, config:BoundGoogleConfig | Omit<z.infer<typeof authorized>,'refreshToken'>) {
  if (config.installationId!==store.installationId) throw new Error('Google settings belong to a different installation.')
  const doctors=store.setup.team.doctors
  if ('ownerDoctor' in config && !doctors.some(d=>d.id===config.ownerDoctor)) {
    throw new Error('Google settings must name an owner on this roster.')
  }
  const mappings='accounts' in config ? [config.accounts,config.calendars] : [config.calendars]
  for (const mapping of mappings) {
    if (Object.keys(mapping).length!==doctors.length || doctors.some(d=>!Object.hasOwn(mapping,d.id))) {
      throw new Error('Google settings must match this roster’s doctor IDs.')
    }
  }
  if (config.readers?.length) {
    const reserved = new Set<string>(
      'accounts' in config
        ? Object.values(config.accounts).map(email => email.toLowerCase())
        : [config.ownerEmail.toLowerCase(), config.clientEmail.toLowerCase()]
    )
    if (config.readers.some(reader => reserved.has(reader.toLowerCase()))) {
      throw new Error('Google settings for read-only readers must not overlap team or service accounts.')
    }
  }
}

function parseReaders(raw:string | undefined) {
  if (!raw?.trim()) return []
  const items = raw.split(',').map(item => item.trim()).filter(Boolean)
  try {
    return readerList.parse(items)
  } catch {
    throw new Error('Google settings for read-only readers are invalid.')
  }
}

export function googleConfig(path:string) {
  if (statSync(dataPath(path)).mode & 0o077) throw new Error('Make the Google settings file private with mode 600.')
  try {
    return authorized.or(service).parse(JSON.parse(readFileSync(path,'utf8')))
  } catch {
    throw new Error('Google settings file is invalid.')
  }
}

export function googleSettings({CALLWEEK_GOOGLE:path,CALLWEEK_SERVICE_B64:encoded,CALLWEEK_GOOGLE_READERS:rawReaders}:NodeJS.ProcessEnv) {
  if (path && encoded) throw new Error('Google settings must use only one authorization method.')
  const envReaders = parseReaders(rawReaders)
  let base: BoundGoogleConfig | undefined
  if (encoded) {
    try {
      base = service.parse(JSON.parse(Buffer.from(z.base64().parse(encoded),'base64').toString('utf8')))
    } catch {
      throw new Error('Google settings for the service account are invalid.')
    }
  } else if (path) {
    base = googleConfig(path)
  }
  if (!base) return undefined
  const readers = [...new Set([...(base.readers ?? []), ...envReaders])]
  return readers.length ? {...base, readers} : base
}

function accounts(store:Store, config:z.infer<typeof service>) {
  return Object.fromEntries(store.setup.team.doctors.map(({id})=>[
    id, store.calendarAddress(id) ?? (id===config.ownerDoctor ? config.ownerEmail : '')
  ]))
}

export function projection(team:Team, ledger:Ledger, installed:number, now:number) {
  const date=(instant:number)=>Temporal.Instant.fromEpochMilliseconds(instant).toZonedDateTimeISO(team.zone).toPlainDate()
  const monday=(d:Temporal.PlainDate)=> d.subtract({days:d.dayOfWeek-1})
    .toZonedDateTime({timeZone:team.zone,plainTime:team.handoff}).epochMilliseconds
  const start=monday(date(installed).subtract({months:3}))
  const end=monday(date(now).add({months:18,weeks:1}))
  return calendarEvents(team,schedule(team,ledger,start,end))
}

export type GoogleSender = (...args: Parameters<typeof syncGoogle>) => Promise<Awaited<ReturnType<typeof syncGoogle>> | void>
type PublisherOptions={store:Store;demo:boolean;now:()=>number;config?:BoundGoogleConfig;send?:GoogleSender;api?:CalendarApi;onChanges?:(changes:GoogleChange[])=>void}

export function publisher({store,demo,now,config,send=syncGoogle,api,onChanges}:PublisherOptions) {
  if (demo && config) throw new Error('Demo mode cannot publish to Google.')
  if (config) checkBinding(store,config)
  const team=store.team
  const dedicated=config && 'clientEmail' in config
  let checked='', checkedAt=0, lastSync:number|null=null, retryAt=0, failures=0
  let sharedDoctors: string[] | undefined
  let pending: Promise<void> | undefined
  let dirty=false, stopping=false
  const calendars=config ? team.doctors.map(d=>({
    doctor:d.id, url:'https://calendar.google.com/calendar/r?cid='+encodeURIComponent(config.calendars[d.id])
  })) : []
  function status():Publication {
    const connected=config && store.released() && (!dedicated || (lastSync!==null && !failures))
    let message:string|undefined
    if (failures) message=dedicated
      ? 'Couldn’t verify Google sync. Ask the organizer to check calendar access and team addresses.'
      : 'Calendar update delayed. Check the team schedule here.'
    else if (dedicated && !connected) message=checked
      ? 'Private Google calendars connected. Updates start once everyone confirms and your organizer checks access.'
      : 'Checking access to private Google calendars…'
    return {
      mode:demo?'demo':connected?'google':'off',
      status:failures?'error':!connected?'disabled':pending || !lastSync?'queued':'current',
      lastSync,message,
      calendars:connected && lastSync!==null && !failures?calendars:[],
      ...(sharedDoctors && !failures ? { sharedDoctors } : {}),
      ...(!demo ? { addressSavedDoctors: store.registeredCalendarDoctors() } : {})
    }
  }
  async function refresh() {
    if(stopping || !config || (!dedicated && !store.released()) || now()<retryAt) return
    if(pending) {
      dirty=true
      return pending
    }
    const publish=async()=>{
      const target:GoogleConfig='clientEmail' in config ? {...config,accounts:accounts(store,config)} : config
      const ready=store.released()
      const ledger=ready ? store.current(now()).ledger : undefined
      const key=JSON.stringify([target.accounts,ledger?.requests.filter(r=>r.status==='approved').map(r=>r.id)])
      const interval=dedicated && ready ? 60_000 : 3600_000
      if(!failures && checked===key && now()-checkedAt<interval) return
      if (!ledger) {
        sharedDoctors=(await checkTargets(target,team,api ?? googleClient(target,true))).sharedDoctors
      } else {
        const events=projection(team,ledger,store.installed,now())
        const request=api ?? googleClient(target)
        const guard=()=>{
          if (dedicated && JSON.stringify(accounts(store,config))!==JSON.stringify(target.accounts)) {
            throw new Error('Calendar addresses changed during sync')
          }
        }
        const result=await send(target,team,events,async (...args)=>{
          guard()
          const result=await request(...args)
          guard()
          return result
        },dedicated ? { db:store.db, now, onChanges } : undefined)
        if (result?.sharedDoctors) sharedDoctors=result.sharedDoctors
        lastSync=now()
      }
      checkedAt=now()
      checked=key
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
