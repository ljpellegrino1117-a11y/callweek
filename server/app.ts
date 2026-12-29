import { createHash, randomBytes } from 'node:crypto'
import Fastify, { type FastifyReply } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import serveStatic from '@fastify/static'
import { z } from 'zod'
import type { Entry, OrganizerMember, Snapshot } from '../shared/types.ts'
import { balances, RuleError, schedule } from './domain.ts'
import { googleReview } from './google-review.ts'
import { actionSchema, activationSchema, calendarAddressSchema, loginSchema, monthQuery, monthRange, organizerDoctorSchema, passwordSchema, pushSubscribeSchema, pushUnsubscribeSchema, requestKey, resetPasswordSchema } from './input.ts'
import { ics } from './google.ts'
import { projection, publisher, type BoundGoogleConfig, type GoogleSender } from './publication.ts'
import { accountPage, reviewPage } from './pages.ts'
import { makeVerifier, matches } from './password.ts'
import { pusher, type PushConfig, type PushSender } from './push.ts'
import { sessionTtlMs, type Store } from './store.ts'

declare module 'fastify' {
  interface FastifyRequest { member: string }
}

type Options = {
  store: Store
  demo: boolean
  origin: string
  now?: () => number
  firstMonday?: string
  config?: BoundGoogleConfig
  send?: GoogleSender
  push?: PushConfig
  pushSend?: PushSender
  organizer?: string
  dist?: string
}

export async function buildApp({store, demo, origin, now=Date.now, firstMonday, config, send, push, pushSend, organizer, dist}: Options) {
  const base = new URL(origin)
  if (origin !== base.origin || (base.protocol !== 'https:' && !['127.0.0.1','localhost'].includes(base.hostname))) {
    throw new Error('Use an HTTPS origin, or a local HTTP origin for development.')
  }
  if (!demo && firstMonday !== undefined) store.setFirstMonday(firstMonday, now())
  const { team, setup: { review } } = store
  const resolvedOrganizer = organizer ?? (config && 'ownerDoctor' in config ? config.ownerDoctor : undefined)
  if (!demo && resolvedOrganizer !== undefined && !team.doctors.some(d => d.id === resolvedOrganizer)) {
    throw new Error('Set CALLWEEK_ORGANIZER to a doctor ID on this roster.')
  }
  const notifications = pusher({store, demo, config: push, send: pushSend})
  const pub = publisher({store, demo, now, config, send, onChanges: changes => { void notifications.notifyGoogleChanges(team, changes) }})
  const ownerEmail=(id:string)=>config && 'ownerDoctor' in config && id===config.ownerDoctor ? config.ownerEmail : null
  function checkAddress(id:string,email:string) {
    const owner=ownerEmail(id)
    if (owner && email!==owner) throw new RuleError('Use the Google account that owns the call calendars.')
  }
  const app = Fastify({ bodyLimit: 32_768, requestTimeout: 20_000 })
  app.addHook('preClose', async () => { await Promise.all([pub.close(), notifications.close()]) })
  const secure = base.protocol === 'https:'
  const session = (secure ? '__Host-' : '') + 'cw_' + (base.port || 'team')
  const flags = { httpOnly:true, secure, sameSite:'strict', path:'/' } as const
  const limited = { config: { rateLimit:{max:demo ? 120 : 12, timeWindow:'1 minute'} } }
  const feedLimited = { config: { rateLimit:{max:60, timeWindow:'1 minute'} } }

  app.setErrorHandler((err, _req, res) => {
    if (err instanceof RuleError) return res.code(409).send({error:err.message})
    if (err instanceof z.ZodError) return res.code(400).send({error:'Check the fields and try again.'})
    const status = Number((err as {statusCode?:number}).statusCode)
    if (status === 429) return res.code(429).send({error:'Too many attempts. Try again in a minute.'})
    if (status >= 400 && status < 500) return res.code(status).send({error:'Invalid request.'})
    return res.code(500).send({error:'Could not complete this request. Refresh to check the current schedule.'})
  })
  app.setNotFoundHandler((_req,res) => res.code(404).send({error:'Page not found.'}))
  app.addHook('onRequest',async (req,res) => {
    res.headers({
      'Cache-Control':'private, no-store',
      'X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer',
      'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
      'Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"
    })
    if (req.headers.host !== base.host) return res.code(400).send({error:'Use the configured calendar address.'})
    if (req.method === 'POST' && (req.headers.origin !== origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''))) {
      return res.code(403).send({error:'Open Callweek and try again.'})
    }
  })
  await app.register(cookie)
  await app.register(rateLimit, {global:false})
  if (dist) {
    await app.register(serveStatic,{root:dist,cacheControl:false})
    app.get('/help',(_,res)=>res.sendFile('help.html'))
  }
  const sessionMaxAge = sessionTtlMs / 1000
  app.get('/api/session', async ():Promise<Entry> => ({demo,doctors:demo?team.doctors:[]}))
  function signedIn(res: FastifyReply, token: string) {
    res.setCookie(session,token,{...flags,maxAge:sessionMaxAge})
    return {ok:true}
  }
  if (!demo) {
    app.get<{Params:{token:string;target:string}}>('/api/feed/:token/:target.ics',feedLimited,async (req,res)=>{
      if (!store.feedOwner(req.params.token)) return res.code(404).send({error:'Calendar feed not found.'})
      const target=req.params.target
      if (target!=='all' && !team.doctors.some(d=>d.id===target)) return res.code(404).send({error:'Unknown calendar.'})
      if (!store.released()) throw new RuleError('Calendar feeds unlock once everyone confirms.')
      const at=now()
      const {ledger}=store.current(at)
      const events=projection(team,ledger,store.installed,at)
      return res.type('text/calendar; charset=utf-8').send(ics(team,target,events))
    })
    app.post('/api/activate',limited,async (req,res) => {
      const {user,code,password,email}=activationSchema.parse(req.body)
      const denied = () => res.code(401).send({error:'Check your username and invitation code. The code may have expired or been used.'})
      if (!store.invited(user,code,now())) return denied()
      checkAddress(user,email)
      const hash=await makeVerifier(password)
      const token=store.activate(user,code,hash,email,now(),req.cookies[session])
      return token ? signedIn(res,token) : denied()
    })
    app.post('/api/reset-password',limited,async (req,res) => {
      const {user,code,password}=resetPasswordSchema.parse(req.body)
      const denied = () => res.code(401).send({error:'Check your username and reset code. The code may have expired or been used.'})
      if (!store.passwordResetValid(user,code,now())) return denied()
      const hash=await makeVerifier(password)
      const token=store.resetPasswordWithCode(user,code,hash,now(),req.cookies[session])
      return token ? signedIn(res,token) : denied()
    })
  }
  app.post('/api/login',limited,async (req,res) => {
    const {user,password} = loginSchema.parse(req.body)
    const member = team.doctors.find(d=>d.id===user)
    const hash = store.verifier(user)
    const valid = demo ? password === '' : await matches(password,hash)
    if (!valid || !member || hash!==store.verifier(user)) return res.code(401).send({error:'Check your username and password.'})
    return signedIn(res,store.startSession(member.id,now(),req.cookies[session]))
  })
  app.post('/api/logout',async (req,res) => {
    const token=req.cookies[session]
    if (token) store.endSession(token)
    res.clearCookie(session,flags)
    return {ok:true}
  })

  await app.register(async area => {
    area.decorateRequest('member','')
    area.addHook('preHandler', async (req,res) => {
      const token = req.cookies[session]
      let expected: string | undefined
      if (req.method === 'POST') {
        const actorHeader = req.headers['x-callweek-actor']
        if (typeof actorHeader !== 'string') return res.code(401).send({error:'Sign in again to continue.'})
        expected = actorHeader
      }
      const current = store.session(token, now(), expected, req.routeOptions.url !== '/api/password')
      if (!current) {
        return res.code(401).send({error:'Sign in again to continue.'})
      }
      if (current.renewed && token) {
        res.setCookie(session, token, {...flags, maxAge: sessionMaxAge})
      }
      req.member = current.doctor
    })

    area.get('/api/state',async (req):Promise<Snapshot> => {
      const {month}=monthQuery.parse(req.query)
      const at=now()
      const {start,end}=monthRange(team.zone,at,month)
      const {ledger,version}=store.current(at)
      const reviewAvailable=!store.released()
      return {
        ...ledger, version, team, now:at, actor:req.member, demo,
        spans:schedule(team,ledger,start,end), balances:balances(ledger),
        publication:pub.status(), isOrganizer:!demo && resolvedOrganizer===req.member, reviewAvailable,
        googleChanges:store.googleChanges().map(c=>!c.resolution && c.doctor===req.member
          ? {...c,review:googleReview(c,team,ledger)} : c),
        startingDrafts:!reviewAvailable ? undefined : store.reviewItems(ledger)
          .filter(r=>!r.resolved && r.request?.status!=='pending')
          .map(({item})=>({id:item.id,title:item.title,legs:item.draft.legs}))
      }
    })
    area.post('/api/actions',async req => {
      const action=actionSchema.parse(req.body)
      const key=requestKey.parse(req.headers['idempotency-key'])
      const at=now()
      const before=store.current(at).ledger
      const version=store.command(req.member,key,action,at)
      const after=store.current(at).ledger
      void pub.refresh()
      void notifications.notifyAction(team,req.member,action,before,after)
      return {ok:true,version}
    })

    area.get<{Params:{doctor:string}}>('/api/calendar/:doctor.ics',async (req,res)=>{
      if (!store.released()) throw new RuleError('Calendar downloads unlock once everyone confirms.')
      const id=req.params.doctor
      if (!team.doctors.some(d=>d.id===id)) return res.code(404).send({error:'Unknown calendar.'})
      const at=now()
      const {ledger}=store.current(at)
      const events=projection(team,ledger,store.installed,at)
      return res.header('Content-Disposition','attachment; filename="callweek-'+id+'.ics"')
        .type('text/calendar; charset=utf-8').send(ics(team,id,events))
    })
    area.get('/api/export',async (_req,res)=>{
      const at=now()
      const {ledger,version,reviewVersion}=store.current(at)
      return res.header('Content-Disposition','attachment; filename="callweek.json"').send({
        team, exportedAt:at, version, reviewVersion, ...ledger, balances:balances(ledger),
        draft:!store.released(), release:store.release(), signoffs:store.allSignoffs(),
        initialRequests:store.initialRequests(), omissions:store.omissions(), googleChanges:store.googleChanges()
      })
    })

    if (demo) return
    area.get('/api/calendar-address',async (req,res)=>{
      const actor=req.headers['x-callweek-actor']
      if (actor!==undefined && actor!==req.member) return res.code(401).send({error:'Sign in again to continue.'})
      return {email:store.calendarAddress(req.member) ?? ownerEmail(req.member)}
    })
    area.get('/api/calendar-addresses',async (req,res)=>{
      const actor=req.headers['x-callweek-actor']
      if (actor!==undefined && actor!==req.member) return res.code(401).send({error:'Sign in again to continue.'})
      if (!config || !('ownerDoctor' in config) || req.member!==config.ownerDoctor) {
        return res.code(403).send({error:'Only the calendar organizer can view team addresses.'})
      }
      return {
        addresses:Object.fromEntries(team.doctors.map(d=>[
          d.id, store.calendarAddress(d.id) ?? ownerEmail(d.id)
        ]))
      }
    })
    area.post('/api/calendar-address',async req=>{
      const {email}=calendarAddressSchema.parse(req.body)
      checkAddress(req.member,email)
      store.setCalendarAddress(req.member,email)
      if (config && 'clientEmail' in config) void pub.refresh()
      return {ok:true}
    })
    area.get('/api/feed-token',async (req,res)=>{
      const actor=req.headers['x-callweek-actor']
      if (actor!==undefined && actor!==req.member) return res.code(401).send({error:'Sign in again to continue.'})
      return {token:store.feedToken(req.member,now())}
    })
    area.post('/api/feed-token/reset',async req=>({token:store.rotateFeedToken(req.member,now())}))
    area.get('/api/push/config',async (req,res)=>{
      const actor=req.headers['x-callweek-actor']
      if (actor!==undefined && actor!==req.member) return res.code(401).send({error:'Sign in again to continue.'})
      return {
        enabled:notifications.enabled,
        publicKey:notifications.publicKey,
        endpoints:store.pushEndpoints(req.member)
      }
    })
    area.post('/api/push/subscribe',async req=>{
      const sub=pushSubscribeSchema.parse(req.body)
      store.savePushSubscription(req.member,sub,now())
      return {ok:true}
    })
    area.post('/api/push/unsubscribe',async req=>{
      const {endpoint}=pushUnsubscribeSchema.parse(req.body)
      store.removePushSubscription(req.member,endpoint)
      return {ok:true}
    })
    area.post('/api/push/test',limited,async req=>{
      const sent=await notifications.notifyDoctors([req.member],{
        title:team.name,
        body:'Push notifications are enabled on this device.',
        url:'/',
        tag:'callweek-test'
      })
      return {ok:true,sent}
    })
    area.get('/api/organizer/team',async (req,res)=>{
      const actor=req.headers['x-callweek-actor']
      if (actor!==undefined && actor!==req.member) return res.code(401).send({error:'Sign in again to continue.'})
      if (!resolvedOrganizer || req.member!==resolvedOrganizer) {
        return res.code(403).send({error:'Only the team organizer can manage team access.'})
      }
      const shared=new Set(pub.status().sharedDoctors ?? [])
      const members:OrganizerMember[]=store.teamStatus(now()).map(s=>{
        const doc=team.doctors.find(d=>d.id===s.id)!
        return {
          id:s.id, name:doc.name, active:s.active,
          inviteExpires:s.inviteExpires, resetExpires:s.resetExpires,
          email:store.calendarAddress(s.id) ?? ownerEmail(s.id),
          googleShared:shared.has(s.id), pushDevices:s.pushDevices
        }
      })
      return {members}
    })
    area.post('/api/organizer/invite',async (req,res)=>{
      if (!resolvedOrganizer || req.member!==resolvedOrganizer) {
        return res.code(403).send({error:'Only the team organizer can manage team access.'})
      }
      const {doctor}=organizerDoctorSchema.parse(req.body)
      if (!team.doctors.some(d=>d.id===doctor)) return res.code(404).send({error:'Unknown doctor.'})
      if (store.verifier(doctor)!==undefined) throw new RuleError('This account is already active.')
      const code=randomBytes(8).toString('hex').toUpperCase()
      const expires=now()+7*86_400_000
      const codeDigest=createHash('sha256').update(code).digest('hex')
      store.issueInvite(doctor,codeDigest,expires)
      return {doctor,code,expires}
    })
    area.post('/api/organizer/reset-password',async (req,res)=>{
      if (!resolvedOrganizer || req.member!==resolvedOrganizer) {
        return res.code(403).send({error:'Only the team organizer can manage team access.'})
      }
      const {doctor}=organizerDoctorSchema.parse(req.body)
      if (!team.doctors.some(d=>d.id===doctor)) return res.code(404).send({error:'Unknown doctor.'})
      if (doctor===req.member) throw new RuleError('Change your own password in Account settings.')
      if (store.verifier(doctor)===undefined) throw new RuleError('This account has not been activated yet.')
      const code=randomBytes(8).toString('hex').toUpperCase()
      const expires=now()+24*3600_000
      const codeDigest=createHash('sha256').update(code).digest('hex')
      store.issuePasswordReset(doctor,codeDigest,expires)
      return {doctor,code,expires}
    })
    area.get('/account',async (req,res)=>res.type('text/html').send(accountPage(store,req.member)))
    area.post('/api/password',limited,async (req,res)=>{
      const {current,next}=passwordSchema.parse(req.body)
      if (next.trim().length<14) return res.code(400).send({error:'Use at least 14 characters.'})
      const previous=store.verifier(req.member)
      if (!await matches(current,previous)) return res.code(400).send({error:'Check your current password.'})
      const hash=await makeVerifier(next)
      if (!store.session(req.cookies[session],now(),req.member,false)) return res.code(401).send({error:'Sign in again.'})
      store.setPassword(req.member,hash,previous)
      res.clearCookie(session,flags)
      return {ok:true}
    })
    if (!review.length) return
    area.get('/review',async (req,res)=>res.type('text/html').send(reviewPage(store,req.member,now())))
    area.get<{Params:{id:string}}>('/api/review/:id', async (req,res)=>{
      const item=review.find(r=>r.id===req.params.id)
      if (!item || store.released()) return res.code(404).send({error:'Draft unavailable.'})
      return {draft:{...item.draft,draftId:item.id}}
    })
    area.post('/api/review/omit',async req=>{
      const {version,draft,reason}=z.strictObject({
        version:z.int().nonnegative(),draft:z.string(),reason:z.string().trim().min(1).max(250)
      }).parse(req.body)
      store.omit(req.member,draft,version,reason,now())
      return {ok:true}
    })
    area.post('/api/review/sign',async req=>{
      const {version}=z.strictObject({version:z.int().nonnegative()}).parse(req.body)
      store.sign(req.member,version,now())
      void pub.refresh()
      return {ok:true}
    })
  })
  const tick = async () => {
    store.current(now())
    await pub.refresh()
  }
  return {app,tick}
}
