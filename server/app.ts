import Fastify, { type FastifyReply } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import serveStatic from '@fastify/static'
import { z } from 'zod'
import type { Entry, Snapshot } from '../shared/types.ts'
import { balances, RuleError, schedule } from './domain.ts'
import { googleReview } from './google-review.ts'
import { actionSchema, activationSchema, calendarAddressSchema, loginSchema, monthQuery, monthRange, passwordSchema, requestKey } from './input.ts'
import { ics } from './google.ts'
import { projection, publisher, type BoundGoogleConfig, type GoogleSender } from './publication.ts'
import { accountPage, reviewPage } from './pages.ts'
import { makeVerifier, matches } from './password.ts'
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
  dist?: string
}

export async function buildApp({store, demo, origin, now=Date.now, firstMonday, config, send, dist}: Options) {
  const base = new URL(origin)
  if (origin !== base.origin || (base.protocol !== 'https:' && !['127.0.0.1','localhost'].includes(base.hostname))) {
    throw new Error('Use an HTTPS origin, or a local HTTP origin for development.')
  }
  if (!demo && firstMonday !== undefined) store.setFirstMonday(firstMonday, now())
  const { team, setup: { review } } = store
  const pub = publisher({store, demo, now, config, send})
  const ownerEmail=(id:string)=>config && 'ownerDoctor' in config && id===config.ownerDoctor ? config.ownerEmail : null
  function checkAddress(id:string,email:string) {
    const owner=ownerEmail(id)
    if (owner && email!==owner) throw new RuleError('Use the Google account that owns the call calendars.')
  }
  const app = Fastify({ bodyLimit: 32_768, requestTimeout: 20_000 })
  app.addHook('preClose',pub.close)
  const secure = base.protocol === 'https:'
  const session = (secure ? '__Host-' : '') + 'cw_' + (base.port || 'team')
  const flags = { httpOnly:true, secure, sameSite:'strict', path:'/' } as const
  const limited = { config: { rateLimit:{max:demo ? 120 : 12, timeWindow:'1 minute'} } }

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
  if (!demo) app.post('/api/activate',limited,async (req,res) => {
    const {user,code,password,email}=activationSchema.parse(req.body)
    const denied = () => res.code(401).send({error:'Check your username and invitation code. The code may have expired or been used.'})
    if (!store.invited(user,code,now())) return denied()
    checkAddress(user,email)
    const hash=await makeVerifier(password)
    const token=store.activate(user,code,hash,email,now(),req.cookies[session])
    return token ? signedIn(res,token) : denied()
  })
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
      const {ledger,version,reviewVersion}=store.current(at)
      const phase=store.reviewPhase(ledger)
      const reviewAvailable=phase==='draft'
      return {
        ...ledger, version, team, now:at, actor:req.member, demo,
        spans:schedule(team,ledger,start,end), balances:balances(ledger),
        publication:pub.status(), reviewAvailable,
        googleChanges:store.googleChanges().map(c=>!c.resolution && c.doctor===req.member
          ? {...c,review:googleReview(c,team,ledger)} : c),
        syncConfirmation:phase!=='sync' ? undefined :
          store.signoffs(reviewVersion).some(s=>s.doctor===req.member) ? 'waiting' : 'needed',
        startingDrafts:!reviewAvailable ? undefined : store.reviewItems(ledger)
          .filter(r=>!r.resolved && r.request?.status!=='pending')
          .map(({item})=>({id:item.id,title:item.title,legs:item.draft.legs}))
      }
    })
    area.post('/api/actions',async req => {
      const action=actionSchema.parse(req.body)
      const key=requestKey.parse(req.headers['idempotency-key'])
      const version=store.command(req.member,key,action,now())
      void pub.refresh()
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
        draft:store.reviewPhase(ledger)==='draft', release:store.release(), signoffs:store.allSignoffs(),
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
    area.get('/account',async (req,res)=>res.type('text/html').send(accountPage(store,req.member)))
    area.post('/api/password',limited,async (req,res)=>{
      const {current,next}=passwordSchema.parse(req.body)
      if (next.trim().length<14) return res.code(400).send({error:'Use at least 14 characters.'})
      const previous=store.verifier(req.member)
      if (!await matches(current,previous)) return res.code(400).send({error:'Check your current password.'})
      const hash=await makeVerifier(next)
      if (store.session(req.cookies[session],now(),req.member,false)?.doctor!==req.member) return res.code(401).send({error:'Sign in again.'})
      store.setPassword(req.member,hash,previous)
      res.clearCookie(session,flags)
      return {ok:true}
    })
    if (!review.length) return
    area.get('/review',async (req,res)=>res.type('text/html').send(reviewPage(store,req.member,now())))
    area.get<{Params:{id:string}}>('/api/review/:id', async (req,res)=>{
      const item=review.find(r=>r.id===req.params.id)
      if (!item || store.reviewPhase(store.current(now()).ledger)!=='draft') return res.code(404).send({error:'Draft unavailable.'})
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
