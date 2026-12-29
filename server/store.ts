import { DatabaseSync } from 'node:sqlite'
import { closeSync, existsSync, mkdirSync, openSync, realpathSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Temporal } from '@js-temporal/polyfill'
import type { Command, Ledger, Team } from '../shared/types.ts'
import { listGoogleChanges, resolveGoogleChange } from './google/inbox.ts'
import { googleReview } from './google-review.ts'
import { importSchema, monday, setupSchema, type AgreementImport, type Setup } from './input.ts'
import { accrue, apply, importAgreements, RuleError } from './domain.ts'

const schema = `
  CREATE TABLE installation (id INTEGER PRIMARY KEY CHECK(id=1), setup TEXT NOT NULL, installed INTEGER NOT NULL, uuid TEXT NOT NULL);
  CREATE TABLE roster (id INTEGER PRIMARY KEY CHECK(id=1), requests TEXT NOT NULL, version INTEGER NOT NULL, reviewVersion INTEGER NOT NULL);
  CREATE TABLE history (entry TEXT NOT NULL, event TEXT NOT NULL UNIQUE);
  CREATE TABLE credits (entry TEXT NOT NULL, event TEXT NOT NULL UNIQUE);
  CREATE TABLE commands (actor TEXT, key TEXT, body TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(actor,key));
  CREATE TABLE accounts (doctor TEXT PRIMARY KEY, verifier TEXT NOT NULL);
  CREATE TABLE sessions (digest TEXT PRIMARY KEY, doctor TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE signoffs (doctor TEXT, version INTEGER, at INTEGER NOT NULL, PRIMARY KEY(doctor,version));
  CREATE TABLE omissions (draft TEXT PRIMARY KEY, actor TEXT NOT NULL, at INTEGER NOT NULL, version INTEGER NOT NULL, reason TEXT NOT NULL);
  CREATE TABLE releases (version INTEGER PRIMARY KEY, at INTEGER NOT NULL, requests TEXT NOT NULL);
`

export function dataPath(input: string) {
  const file = resolve(input)
  const root = realpathSync(resolve(import.meta.dirname, '..'))
  let existing = file
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing)
  const location = realpathSync(existing)
  if ([location,file].some(p=>p === root || p.startsWith(root + '/'))) throw new Error('Choose a private location outside the project.')
  return file
}

function frozenTables(db: DatabaseSync) {
  for (const table of ['history', 'credits', 'commands', 'signoffs', 'omissions', 'releases', 'installation']) {
    for (const kind of ['UPDATE','DELETE']) {
      db.exec(`CREATE TRIGGER guard_${table}_${kind} BEFORE ${kind} ON ${table}
        BEGIN SELECT RAISE(ABORT, 'Append only'); END;`)
    }
  }
}

function readRow<T>(value: unknown): T {
  if (typeof value !== 'string') throw new Error('Missing data in local database.')
  return JSON.parse(value)
}

export function createDatabase(file: string, setup: Setup, now: number) {
  setup = setupSchema.parse(setup)
  if (file !== ':memory:') {
    file = dataPath(file)
    mkdirSync(dirname(file), {recursive:true, mode:0o700})
    closeSync(openSync(file, 'wx', 0o600))
  }
  const db = new DatabaseSync(file)
  try {
    db.exec('BEGIN IMMEDIATE')
    db.exec(schema)
    frozenTables(db)
    db.prepare('INSERT INTO installation VALUES (1,?,?,?)').run(JSON.stringify(setup), now, randomUUID())
    db.exec("INSERT INTO roster VALUES (1,'[]',0,0)")
    db.exec('COMMIT')
    return new Store(db)
  } catch(error) {
    db.close()
    throw error
  }
}

export function openDatabase(input: string) {
  const file = dataPath(input)
  if (statSync(file).mode & 0o077) throw new Error('Database must be accessible only to its owner. Set its permissions to 600.')
  const db = new DatabaseSync(file)
  try { return new Store(db) } catch(error) { db.close(); throw error }
}

const digest = (token: string) => createHash('sha256').update(token).digest('hex')
export const sessionTtlMs = 30 * 86_400_000
const sessionRenewThresholdMs = 15 * 86_400_000

export class Store {
  readonly db: DatabaseSync
  readonly setup: Setup
  team: Team
  readonly installed: number
  readonly installationId: string

  constructor(db: DatabaseSync) {
    this.db = db
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON')
    const row = db.prepare('SELECT setup, installed, uuid FROM installation').get()
    if (typeof row?.installed !== 'number' || typeof row.uuid !== 'string') throw new Error('Database is not initialized.')
    this.installed = row.installed
    this.installationId = row.uuid
    this.setup = setupSchema.parse(readRow(row.setup))
    this.team = this.setup.team
    db.exec(`
      CREATE TABLE IF NOT EXISTS invitations (doctor TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS calendar_addresses (doctor TEXT PRIMARY KEY REFERENCES accounts(doctor), email TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feed_tokens (doctor TEXT PRIMARY KEY REFERENCES accounts(doctor), token TEXT UNIQUE NOT NULL, rotatedAt INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, doctor TEXT NOT NULL REFERENCES accounts(doctor), p256dh TEXT NOT NULL, auth TEXT NOT NULL, createdAt INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS password_resets (doctor TEXT PRIMARY KEY REFERENCES accounts(doctor), digest TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
    `)
  }

  setFirstMonday(date: string, now: number) {
    const { team, review } = this.setup
    if (!monday.safeParse(date).success) throw new Error('Set CALLWEEK_FIRST_MONDAY to a Monday in YYYY-MM-DD format.')
    const firstHandoff = Temporal.PlainDate.from(date).toPlainDateTime(team.handoff)
      .toZonedDateTime(team.zone, {disambiguation:'reject'}).epochMilliseconds
    if (firstHandoff > now) throw new Error('Set CALLWEEK_FIRST_MONDAY to a handoff that has already occurred.')
    const active = this.read().ledger.requests.filter(r => r.status === 'approved' || r.status === 'pending')
    if ([...active, ...review.map(r => r.draft)].some(r => r.legs.some(l => l.start < firstHandoff))) {
      throw new Error('Set CALLWEEK_FIRST_MONDAY early enough to include all shifts and drafts.')
    }
    this.team = { ...team, firstHandoff }
  }

  private write<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch(error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private read() {
    const row = this.db.prepare('SELECT * FROM roster').get()
    if (typeof row?.version !== 'number' || typeof row.reviewVersion !== 'number') throw new Error('Missing roster.')
    const ledger: Ledger = {
      requests: readRow(row.requests),
      history: this.db.prepare('SELECT entry FROM history ORDER BY rowid').all().map(row => readRow(row.entry)),
      credits: this.db.prepare('SELECT entry FROM credits ORDER BY rowid').all().map(row => readRow(row.entry))
    }
    return {ledger, version: row.version, reviewVersion: row.reviewVersion}
  }

  private update(now: number, change?: (ledger: Ledger, version: number) => void) {
    const {ledger, version, reviewVersion} = this.read()
    const events = ledger.history.length
    const credits = ledger.credits.length
    accrue(ledger, now)
    change?.(ledger, version)
    if (!change && events === ledger.history.length && credits === ledger.credits.length) return {ledger, version, reviewVersion}
    for (const entry of ledger.history.slice(events)) {
      this.db.prepare('INSERT INTO history VALUES (?,?)').run(JSON.stringify(entry),entry.id)
    }
    for (const entry of ledger.credits.slice(credits)) {
      this.db.prepare('INSERT INTO credits VALUES (?,?)').run(JSON.stringify(entry),entry.id)
    }
    const nextReview = change ? reviewVersion+1 : reviewVersion
    this.db.prepare('UPDATE roster SET requests=?,version=?,reviewVersion=? WHERE id=1')
      .run(JSON.stringify(ledger.requests),version+1,nextReview)
    return {ledger, version: version+1, reviewVersion: nextReview}
  }

  current(now: number) {
    return this.write(() => this.update(now))
  }

  importAgreements(input: AgreementImport, now: number) {
    const batch = importSchema.parse(input)
    return this.write(() => {
      const row = this.db.prepare('SELECT uuid, setup FROM installation').get()
      if (row?.uuid!==batch.installationId || !isDeepStrictEqual(batch.setup,readRow(row.setup))) {
        throw new RuleError('The installation or starting schedule does not match.')
      }
      if (!Number.isSafeInteger(now) || now<this.installed) throw new RuleError('Invalid import time.')
      const {ledger,version,reviewVersion} = this.read()
      if (version || reviewVersion || ledger.requests.length || ledger.history.length || ledger.credits.length ||
        this.release() || this.omissions().length || this.allSignoffs().length ||
        this.db.prepare('SELECT 1 FROM commands LIMIT 1').get()) {
        throw new RuleError('Only an untouched starting schedule can be imported.')
      }
      return this.update(now, current=>importAgreements(current,batch,now)).version
    })
  }

  googleChanges() {
    return this.released() ? listGoogleChanges(this.db) : []
  }

  command(actor: string, key: string, action: Command, now: number) {
    return this.write(() => {
      const body = JSON.stringify(action)
      const prev = this.db.prepare('SELECT body, version FROM commands WHERE actor=? AND key=?').get(actor,key)
      if (prev) {
        if (prev.body !== body) throw new RuleError('This submission has changed. Review it and try again.')
        return Number(prev.version)
      }
      const {version} = this.update(now, (ledger, currentVersion) => {
        if (action.type==='requestGoogle' || action.type==='dismissGoogle') {
          const change=this.googleChanges().find(c=>c.id===action.id && c.doctor===actor && !c.resolution)
          if (!change) throw new RuleError('This Google change is unavailable or already reviewed.')
          let requestId: string | undefined
          if (action.type==='requestGoogle') {
            if (currentVersion!==action.version) throw new RuleError('The schedule changed. Check the latest times.')
            const review=googleReview(change,this.team,ledger)
            const choice=review.options.find(o=>o.cover===action.cover)
            if (!choice) throw new RuleError(review.message ?? 'Choose who will cover the shift.')
            apply(this.team,ledger,actor,{type:'propose',proposal:choice.proposal},now)
            requestId=ledger.requests.at(-1)!.id
          }
          if (!resolveGoogleChange(this.db,change.id,actor,now,requestId)) throw new RuleError('Already reviewed.')
          return
        }
        if (action.type === 'propose' && action.proposal.draftId) {
          if (this.released()) throw new RuleError('Review has already closed.')
          const draftId = action.proposal.draftId
          const item = this.draftFor(actor,draftId)
          if (!item.draft.legs.every(leg=>action.proposal.legs.some(l=>l.from===leg.from && l.to===leg.to))) {
            throw new RuleError('Keep the original doctors for each shift. Record other arrangements separately.')
          }
          if (ledger.requests.some(r => r.draftId === draftId && !['declined','stale','withdrawn'].includes(r.status))) {
            throw new RuleError('This item was already submitted. Open its history.')
          }
        }
        apply(this.team,ledger,actor,action,now)
      })
      this.db.prepare('INSERT INTO commands VALUES (?,?,?,?)').run(actor,key,body,version)
      return version
    })
  }

  private draftFor(actor: string, id: string) {
    const item = this.setup.review.find(r=>r.id===id)
    if (!item || !item.draft.legs.some(l=>l.from===actor || l.to===actor)) {
      throw new RuleError('Only a doctor in this draft can submit it.')
    }
    return item
  }

  omit(actor: string, id: string, version: number, reason: string, now: number) {
    return this.write(() => {
      const state = this.update(now)
      this.draftFor(actor,id)
      if (this.released() || state.reviewVersion!==version) throw new RuleError('Review the latest schedule first.')
      const row = this.reviewItems(state.ledger).find(r=>r.item.id===id)
      if (!row || row.omission || row.resolved || row.request?.status==='pending') throw new RuleError('This item is already under review.')
      this.db.prepare('INSERT INTO omissions VALUES (?,?,?,?,?)').run(id,actor,now,version+1,reason)
      this.db.prepare('UPDATE roster SET version=version+1, reviewVersion=reviewVersion+1 WHERE id=1').run()
    })
  }

  omissions() {
    return this.db.prepare('SELECT * FROM omissions ORDER BY at').all() as
      {draft:string;actor:string;at:number;version:number;reason:string}[]
  }

  initialRequests() {
    const row = this.db.prepare('SELECT requests FROM releases').get()
    return row && readRow<Ledger['requests']>(row.requests)
  }

  release() {
    return this.db.prepare('SELECT version, at FROM releases').get() as {version:number;at:number}|undefined
  }

  released() {
    if (!this.setup.review.length || this.release()) return true
    const row = this.db.prepare('SELECT requests FROM roster WHERE id=1').get()
    return !!row && readRow<Ledger['requests']>(row.requests).some(r => r.imported)
  }

  reviewItems(ledger: Ledger) {
    const omissions = this.omissions()
    return this.setup.review.map(item => {
      const omission = omissions.find(r=>r.draft===item.id)
      let request = ledger.requests.findLast(r => r.draftId === item.id)
      while (request?.replacedBy) {
        const next = request.replacedBy
        request = ledger.requests.find(r => r.id === next)
      }
      const resolved = request?.status === 'approved' || request?.status === 'declined' || (!!omission && request?.status !== 'pending')
      return {item, request, resolved, omission}
    })
  }

  allSignoffs() {
    return this.db.prepare('SELECT doctor, version, at FROM signoffs ORDER BY at').all()
  }

  signoffs(version: number) {
    return this.db.prepare('SELECT doctor, at FROM signoffs WHERE version=? ORDER BY at').all(version)
  }

  sign(actor: string, version: number, now: number) {
    return this.write(() => {
      const state = this.update(now)
      if (this.released()) throw new RuleError('Review has already closed.')
      if (version !== state.reviewVersion) throw new RuleError('The schedule changed. Review the current version first.')
      if (!this.setup.team.doctors.some(d => d.id === actor)) throw new RuleError('Unknown team member.')
      if (this.reviewItems(state.ledger).some(r => !r.resolved)) throw new RuleError('Review all starting assignments first.')
      if (state.ledger.requests.some(r => r.status === 'pending')) throw new RuleError('Resolve pending requests first.')
      this.db.prepare('INSERT OR IGNORE INTO signoffs VALUES (?,?,?)').run(actor,version,now)
      const signed = this.signoffs(version)
      if (this.setup.team.doctors.every(d => signed.some(x => x.doctor === d.id))) {
        this.db.prepare('INSERT INTO releases VALUES (?,?,?)').run(version,now,JSON.stringify(state.ledger.requests))
      }
    })
  }

  verifier(id: string) {
    const hash = this.db.prepare('SELECT verifier FROM accounts WHERE doctor=?').get(id)?.verifier
    return typeof hash === 'string' ? hash : undefined
  }

  issueInvite(doctor: string, codeDigest: string, expires: number) {
    if (!this.setup.team.doctors.some(d=>d.id===doctor)) throw new Error('Unknown doctor ID.')
    if (!/^[a-f0-9]{64}$/.test(codeDigest) || !Number.isSafeInteger(expires) || expires<=0) throw new Error('Invalid invitation.')
    this.write(() => {
      if (this.verifier(doctor)!==undefined) throw new Error('This account is already active.')
      this.db.prepare(`INSERT INTO invitations VALUES (?,?,?)
        ON CONFLICT(doctor) DO UPDATE SET digest=excluded.digest, expires=excluded.expires`).run(doctor,codeDigest,expires)
    })
  }

  invited(doctor: string, code: string, now: number) {
    return !!this.db.prepare('SELECT 1 FROM invitations WHERE digest=? AND doctor=? AND expires>?').get(digest(code),doctor,now)
  }

  activate(doctor: string, code: string, hash: string, email: string, now: number, old?: string) {
    return this.write(() => {
      if (!this.invited(doctor,code,now) || this.verifier(doctor)!==undefined) return null
      this.db.prepare('DELETE FROM invitations WHERE doctor=?').run(doctor)
      this.db.prepare('INSERT INTO accounts VALUES (?,?)').run(doctor,hash)
      this.setCalendarAddress(doctor,email)
      return this.insertSession(doctor,now,old)
    })
  }

  calendarAddress(doctor: string) {
    const email=this.db.prepare('SELECT email FROM calendar_addresses WHERE doctor=?').get(doctor)?.email
    return typeof email==='string' ? email : null
  }

  registeredCalendarDoctors(): string[] {
    const saved=new Set(this.db.prepare('SELECT doctor FROM calendar_addresses').all().map(r=>String(r.doctor)))
    return this.setup.team.doctors.map(d=>d.id).filter(id=>saved.has(id))
  }

  setCalendarAddress(doctor: string, email: string) {
    this.db.prepare('INSERT INTO calendar_addresses VALUES (?,?) ON CONFLICT(doctor) DO UPDATE SET email=excluded.email').run(doctor,email)
  }

  setPassword(id: string, hash: string, previous?: string) {
    if (!this.setup.team.doctors.some(d => d.id === id)) throw new Error('Unknown doctor ID.')
    this.write(() => {
      if (previous && previous !== this.verifier(id)) throw new RuleError('Credentials changed. Please sign in again.')
      this.db.prepare('INSERT INTO accounts VALUES (?,?) ON CONFLICT(doctor) DO UPDATE SET verifier=excluded.verifier').run(id,hash)
      this.db.prepare('DELETE FROM invitations WHERE doctor=?').run(id)
      this.db.prepare('DELETE FROM password_resets WHERE doctor=?').run(id)
      this.db.prepare('DELETE FROM sessions WHERE doctor=?').run(id)
    })
  }

  feedToken(doctor: string, now: number): string {
    const existing = this.db.prepare('SELECT token FROM feed_tokens WHERE doctor=?').get(doctor)?.token
    if (typeof existing === 'string') return existing
    return this.write(() => {
      const row = this.db.prepare('SELECT token FROM feed_tokens WHERE doctor=?').get(doctor)?.token
      if (typeof row === 'string') return row
      const token = randomBytes(32).toString('base64url')
      this.db.prepare('INSERT INTO feed_tokens VALUES (?,?,?)').run(doctor, token, now)
      return token
    })
  }

  rotateFeedToken(doctor: string, now: number): string {
    return this.write(() => {
      const token = randomBytes(32).toString('base64url')
      this.db.prepare(`INSERT INTO feed_tokens VALUES (?,?,?)
        ON CONFLICT(doctor) DO UPDATE SET token=excluded.token, rotatedAt=excluded.rotatedAt`).run(doctor, token, now)
      return token
    })
  }

  feedOwner(token: string): string | null {
    if (!token || token.length > 128) return null
    const row = this.db.prepare('SELECT doctor FROM feed_tokens WHERE token=?').get(token)
    return typeof row?.doctor === 'string' ? row.doctor : null
  }

  savePushSubscription(doctor: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, now: number) {
    this.write(() => {
      this.db.prepare(`INSERT INTO push_subscriptions VALUES (?,?,?,?,?)
        ON CONFLICT(endpoint) DO UPDATE SET doctor=excluded.doctor, p256dh=excluded.p256dh, auth=excluded.auth, createdAt=excluded.createdAt`)
        .run(sub.endpoint, doctor, sub.keys.p256dh, sub.keys.auth, now)
    })
  }

  removePushSubscription(doctor: string, endpoint: string) {
    this.db.prepare('DELETE FROM push_subscriptions WHERE doctor=? AND endpoint=?').run(doctor, endpoint)
  }

  removePushEndpoint(endpoint: string) {
    this.db.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').run(endpoint)
  }

  pushSubscriptions(doctors: string[]): { endpoint: string; doctor: string; keys: { p256dh: string; auth: string } }[] {
    if (!doctors.length) return []
    const placeholders = doctors.map(() => '?').join(',')
    const rows = this.db.prepare(`SELECT endpoint, doctor, p256dh, auth FROM push_subscriptions WHERE doctor IN (${placeholders}) ORDER BY createdAt DESC`).all(...doctors)
    return rows.map(row => ({
      endpoint: String(row.endpoint),
      doctor: String(row.doctor),
      keys: { p256dh: String(row.p256dh), auth: String(row.auth) }
    }))
  }

  pushEndpoints(doctor: string): string[] {
    return this.db.prepare('SELECT endpoint FROM push_subscriptions WHERE doctor=? ORDER BY createdAt DESC').all(doctor)
      .map(row => String(row.endpoint))
  }

  pushCounts(): Record<string, number> {
    const counts = new Map(
      this.db.prepare('SELECT doctor, COUNT(*) AS n FROM push_subscriptions GROUP BY doctor').all()
        .map(row => [String(row.doctor), Number(row.n)])
    )
    return Object.fromEntries(this.setup.team.doctors.map(d => [d.id, counts.get(d.id) ?? 0]))
  }

  issuePasswordReset(doctor: string, codeDigest: string, expires: number) {
    if (!this.setup.team.doctors.some(d => d.id === doctor)) throw new Error('Unknown doctor ID.')
    if (!/^[a-f0-9]{64}$/.test(codeDigest) || !Number.isSafeInteger(expires) || expires <= 0) throw new Error('Invalid password reset.')
    this.write(() => {
      if (this.verifier(doctor) === undefined) throw new RuleError('This account has not been activated yet.')
      this.db.prepare(`INSERT INTO password_resets VALUES (?,?,?)
        ON CONFLICT(doctor) DO UPDATE SET digest=excluded.digest, expires=excluded.expires`).run(doctor, codeDigest, expires)
    })
  }

  passwordResetValid(doctor: string, code: string, now: number) {
    return this.verifier(doctor) !== undefined &&
      !!this.db.prepare('SELECT 1 FROM password_resets WHERE digest=? AND doctor=? AND expires>?').get(digest(code), doctor, now)
  }

  resetPasswordWithCode(doctor: string, code: string, hash: string, now: number, old?: string): string | null {
    return this.write(() => {
      if (!this.passwordResetValid(doctor, code, now)) return null
      this.db.prepare('DELETE FROM password_resets WHERE doctor=?').run(doctor)
      this.db.prepare('UPDATE accounts SET verifier=? WHERE doctor=?').run(hash, doctor)
      this.db.prepare('DELETE FROM sessions WHERE doctor=?').run(doctor)
      return this.insertSession(doctor, now, old)
    })
  }

  teamStatus(now: number) {
    const active = new Set(this.db.prepare('SELECT doctor FROM accounts').all().map(r => String(r.doctor)))
    const invites = new Map(
      this.db.prepare('SELECT doctor, expires FROM invitations WHERE expires>?').all(now)
        .map(r => [String(r.doctor), Number(r.expires)])
    )
    const resets = new Map(
      this.db.prepare('SELECT doctor, expires FROM password_resets WHERE expires>?').all(now)
        .map(r => [String(r.doctor), Number(r.expires)])
    )
    const addresses = new Set(this.db.prepare('SELECT doctor FROM calendar_addresses').all().map(r => String(r.doctor)))
    const push = this.pushCounts()
    return this.setup.team.doctors.map(d => ({
      id: d.id,
      active: active.has(d.id),
      inviteExpires: invites.get(d.id) ?? null,
      resetExpires: resets.get(d.id) ?? null,
      hasAddress: addresses.has(d.id),
      pushDevices: push[d.id] ?? 0
    }))
  }

  startSession(doctor: string, now: number, old?: string) {
    return this.write(() => this.insertSession(doctor,now,old))
  }

  private insertSession(doctor: string, now: number, old?: string) {
    const token = randomBytes(32).toString('base64url')
    this.db.prepare('DELETE FROM sessions WHERE expires<=? OR digest=?').run(now, digest(old ?? ''))
    this.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token), doctor, now + sessionTtlMs)
    return token
  }

  session(token: string | undefined, now: number, expectedDoctor?: string, renew = true) {
    if (!token) return null
    const id = digest(token)
    const row = this.db.prepare('SELECT doctor, expires FROM sessions WHERE digest=? AND expires>?').get(id, now)
    if (typeof row?.doctor !== 'string' || typeof row.expires !== 'number') return null
    if (expectedDoctor !== undefined && row.doctor !== expectedDoctor) return null
    let renewed = false
    if (renew && row.expires - now < sessionRenewThresholdMs) {
      const updated = this.db.prepare('UPDATE sessions SET expires=? WHERE digest=? AND expires>?').run(now + sessionTtlMs, id, now)
      if (!updated.changes) return null
      renewed = true
    }
    return { doctor: row.doctor, renewed }
  }

  endSession(token: string) {
    this.db.prepare('DELETE FROM sessions WHERE digest=?').run(digest(token))
  }

  close() {
    this.db.close()
  }
}
