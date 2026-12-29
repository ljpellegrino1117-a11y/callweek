import { sendNotification } from 'web-push'
import type { GoogleChange } from '../shared/google.ts'
import type { Command, Ledger, Request, Team } from '../shared/types.ts'
import type { Store } from './store.ts'

export type PushConfig = {
  publicKey: string
  privateKey: string
  subject: string
}

export type PushPayload = {
  title: string
  body: string
  url: string
  tag: string
}

export type PushSubscription = {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
}

export type PushSender = (
  subscription: PushSubscription,
  payload: string,
  config: PushConfig
) => Promise<unknown>

const defaultSubject = 'mailto:notifications@callweek.invalid'

export function pushSettings(env: NodeJS.ProcessEnv): PushConfig | undefined {
  const publicKey = env.CALLWEEK_VAPID_PUBLIC?.trim() || ''
  const privateKey = env.CALLWEEK_VAPID_PRIVATE?.trim() || ''
  if (!publicKey && !privateKey) return undefined
  if (!publicKey || !privateKey) {
    throw new Error('Set both CALLWEEK_VAPID_PUBLIC and CALLWEEK_VAPID_PRIVATE to enable push notifications.')
  }
  const subject = env.CALLWEEK_VAPID_SUBJECT?.trim() || defaultSubject
  if (!subject.startsWith('mailto:') && !subject.startsWith('https://')) {
    throw new Error('Set CALLWEEK_VAPID_SUBJECT to a mailto: or https:// address.')
  }
  return { publicKey, privateKey, subject }
}

const defaultSend: PushSender = (subscription, payload, config) =>
  sendNotification(subscription, payload, {
    vapidDetails: {
      subject: config.subject,
      publicKey: config.publicKey,
      privateKey: config.privateKey
    },
    TTL: 24 * 3600
  })

function doctorName(team: Team, id: string): string {
  return team.doctors.find(d => d.id === id)?.name ?? id
}

function requestKindLabel(request: Request): string {
  if (request.kind === 'cancel') return 'a cancellation'
  if (request.kind === 'correction') return 'a schedule correction'
  return 'call coverage'
}

type PusherOptions = {
  store: Store
  demo: boolean
  config?: PushConfig
  send?: PushSender
}

export function pusher({ store, demo, config, send = defaultSend }: PusherOptions) {
  const enabled = !demo && !!config
  const publicKey = enabled ? config.publicKey : null
  const inflight = new Set<Promise<unknown>>()

  function track<T>(promise: Promise<T>): Promise<T> {
    inflight.add(promise)
    void promise.finally(() => { inflight.delete(promise) })
    return promise
  }

  async function notifyDoctors(doctors: string[], payload: PushPayload): Promise<number> {
    if (!enabled || !config) return 0
    const targets = [...new Set(doctors)]
    if (!targets.length) return 0
    return track((async () => {
      try {
        const subs = store.pushSubscriptions(targets)
        if (!subs.length) return 0
        const body = JSON.stringify(payload)
        const results = await Promise.allSettled(
          subs.map(sub => send({ endpoint: sub.endpoint, keys: sub.keys }, body, config))
        )
        let sent = 0
        for (let i = 0; i < results.length; i++) {
          const result = results[i]
          if (result.status === 'fulfilled') {
            sent++
            continue
          }
          const status = Number((result.reason as { statusCode?: number } | undefined)?.statusCode)
          if (status === 404 || status === 410) {
            try { store.removePushEndpoint(subs[i].endpoint) } catch {}
          } else {
            process.stderr.write('Push notification delivery failed' + (status ? ` (HTTP ${status})` : '') + '.\n')
          }
        }
        return sent
      } catch {
        process.stderr.write('Push notification delivery failed.\n')
        return 0
      }
    })())
  }

  async function notifyAction(
    team: Team,
    actor: string,
    action: Command,
    ledgerBefore: Ledger,
    ledgerAfter: Ledger
  ): Promise<number> {
    if (!enabled) return 0
    const actorName = doctorName(team, actor)
    if (action.type === 'propose' || action.type === 'requestGoogle') {
      const beforeIds = new Set(ledgerBefore.requests.map(r => r.id))
      const created = ledgerAfter.requests.find(r => !beforeIds.has(r.id))
      if (!created) return 0
      const recipients = created.affected.filter(d => d !== actor)
      const label = requestKindLabel(created)
      const prefix = created.urgent ? 'Urgent: ' : ''
      return notifyDoctors(recipients, {
        title: `${prefix}${actorName} requested ${label}`,
        body: created.urgent ? 'Urgent request — review and respond in Callweek.' : 'Review and respond in Callweek.',
        url: '/?request=' + created.id,
        tag: 'request-' + created.id + '-proposed'
      })
    }
    if (action.type === 'dismissGoogle') return 0
    const beforeReq = ledgerBefore.requests.find(r => r.id === action.id)
    const afterReq = ledgerAfter.requests.find(r => r.id === action.id)
    if (!beforeReq || !afterReq) return 0
    if (beforeReq.status === afterReq.status && beforeReq.votes.length === afterReq.votes.length) return 0
    const recipients = afterReq.affected.filter(d => d !== actor)
    if (action.type === 'approve') {
      const title = afterReq.status === 'approved'
        ? 'Call change approved'
        : afterReq.status === 'stale'
          ? 'Call request expired'
          : `${actorName} approved request`
      const body = afterReq.status === 'approved'
        ? `${actorName} approved — the call schedule is updated.`
        : afterReq.status === 'stale'
          ? 'A request could no longer be applied after another schedule change.'
          : 'Waiting on remaining approvals in Callweek.'
      return notifyDoctors(recipients, {
        title,
        body,
        url: '/?request=' + afterReq.id,
        tag: 'request-' + afterReq.id + '-approved'
      })
    }
    if (action.type === 'decline') {
      return notifyDoctors(recipients, {
        title: `${actorName} declined request`,
        body: 'The call schedule stays unchanged.',
        url: '/?request=' + afterReq.id,
        tag: 'request-' + afterReq.id + '-declined'
      })
    }
    if (action.type === 'withdraw') {
      return notifyDoctors(recipients, {
        title: `${actorName} withdrew request`,
        body: 'No action needed.',
        url: '/?request=' + afterReq.id,
        tag: 'request-' + afterReq.id + '-withdrawn'
      })
    }
    return 0
  }

  async function notifyGoogleChanges(team: Team, changes: GoogleChange[]): Promise<number> {
    if (!enabled || !changes.length) return 0
    let total = 0
    for (const change of changes) {
      if (!team.doctors.some(d => d.id === change.doctor)) continue
      total += await notifyDoctors([change.doctor], {
        title: 'Google Calendar change',
        body: 'Review your calendar edit in Callweek.',
        url: '/?open=history',
        tag: 'google-' + change.id
      })
    }
    return total
  }

  async function close() {
    await Promise.allSettled([...inflight])
  }

  return { enabled, publicKey, notifyDoctors, notifyAction, notifyGoogleChanges, close }
}
