import type { Leg } from '../shared/types.ts'
import type { Store } from './store.ts'

function escape(value: string) {
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
}

function page(title: string, actor: string, body: string) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · Callweek</title>
  <link rel="stylesheet" href="/tools.css">
  <script src="/tools.js" defer></script>
</head>
<body data-actor="${escape(actor)}"><main>
  <a class="back" href="/">‹ Calendar</a>
  <h1>${title}</h1>
  ${body}
  <p role="alert" id="message"></p>
</main></body></html>`
}

export function accountPage(store: Store, actor: string) {
  const doctor = store.setup.team.doctors.find(d => d.id === actor)!
  return page('Account',actor,`
  <section>
    <h2>${escape(doctor.name)}</h2>
    <p>Username <strong>${escape(actor)}</strong></p>
    <form action="/api/password" method="post">
      <label>Current password<input autocomplete="current-password" name="current" type="password" required maxlength="256"></label>
      <label>New password<input autocomplete="new-password" name="next" type="password" required minlength="14" maxlength="256"></label>
      <label>Repeat new password<input autocomplete="new-password" name="repeat" type="password" required minlength="14" maxlength="256"></label>
      <p>Use at least 14 characters. Changing your password signs you out on every device.</p>
      <button>Change password</button>
    </form>
  </section>`)
}

export function reviewPage(store: Store, actor: string, now: number) {
  const {ledger,reviewVersion:version} = store.current(now)
  const {team} = store.setup
  const release = store.release()
  const signed = store.signoffs(release?.version ?? version)
  if (release) ledger.requests=store.initialRequests()!
  const items = store.reviewItems(ledger)
  const fmt = new Intl.DateTimeFormat('en-US', {
    weekday:'short', month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short', timeZone:team.zone
  })
  const name = (id: string) => escape(team.doctors.find(d => d.id === id)!.name)
  const periods = (legs: Leg[]) => legs.map(l => {
    const minutes=(l.end-l.start)/60_000
    return `<div class="leg"><strong>${name(l.to)} covers ${name(l.from)}</strong>
      <span>${fmt.format(l.start)} – ${fmt.format(l.end)}</span>
      <span>${Math.floor(minutes/60)}h${minutes%60?' '+minutes%60+'m':''}</span></div>`
  }).join('')
  const pending = ledger.requests.some(r => r.status === 'pending')
  const open = items.filter(r => !r.resolved).length
  const own = signed.some(r=>r.doctor===actor)
  const members = team.doctors.map(d=>{
    const row=signed.find(s=>s.doctor===d.id)
    return '<p><strong>'+name(d.id)+'</strong> · '+ (row?fmt.format(Number(row.at)):'Waiting') +'</p>'
  }).join('')
  if (ledger.requests.some(r=>r.imported)) {
    const action = release ? '<p>Everyone confirmed on '+fmt.format(release.at)+'.</p>'
      : pending ? '<p>Finish pending requests in History before turning on sync.</p>'
      : own ? '<p>You confirmed. Waiting for the rest of the team.</p>'
      : `<form action="/api/review/sign" method="post">
          <input type="hidden" name="version" value="${version}">
          <button>Confirm for Google Calendar</button>
        </form>`
    return page('Google Calendar',actor,`
      <p>${escape(team.name)} · ${name(actor)}</p>
      <section>
        <h2>Calendar sync</h2>
        <p>Your shifts are confirmed in Callweek. Sync lets the team see those shifts in Google Calendar.</p>
        <p>Updates start once everyone confirms and your organizer checks access.</p>
        ${action}
      </section>
      <section>
        <h2>Team confirmations · Version ${release?.version ?? version}</h2>
        ${members}
      </section>`)
  }
  const confirm = open || pending ? '<p>Resolve each draft and all pending requests before signing.</p>'
    : own ? '<p>You confirmed this version. Waiting for the rest of the team.</p>'
    : `<form action="/api/review/sign" method="post">
        <input type="hidden" name="version" value="${version}">
        <label><input type="checkbox" required> I reviewed the rotation, dates and decisions in version ${version}.</label>
        <button>Confirm starting roster</button>
      </form>`
  const cards = items.map(({item,request,omission,resolved}) => {
    const active = request?.status==='approved' || request?.status==='pending'
    const title = request?.kind==='cancel' && active ? 'Canceled' : active ? request?.status : request?.status==='declined'?'Declined':omission?'Left off':'Draft'
    const editable = !release && !active && item.draft.legs.some(l => l.from===actor || l.to===actor)
    return `<section id="draft-${escape(item.id)}">
      <small>${title}</small>
      <h2>${escape(item.title)}</h2>
      <p>${escape(item.detail)}</p>
      ${periods(request?.legs ?? item.draft.legs)}
      ${request?.note?'<p>'+escape(request.note)+'</p>':''}
      ${omission && !active?'<p>Left off by '+name(omission.actor)+' · '+fmt.format(omission.at)+'<br>'+escape(omission.reason)+'</p>':''}
      ${editable && !resolved?`<details><summary>Leave off the starting roster</summary>
        <p>Use this for an exchange that did not happen. Everyone must confirm its exclusion. No hours will be credited.</p>
        <form action="/api/review/omit" method="post">
          <input type="hidden" name="version" value="${version}">
          <input type="hidden" name="draft" value="${escape(item.id)}">
          <label>Reason<input type="text" name="reason" required maxlength="250"></label>
          <button>Propose exclusion</button>
        </form></details>`:''}
      ${editable?'<a class="action" href="/?review='+encodeURIComponent(item.id)+'">Review and propose</a>':''}
      ${request?'<a class="action" href="/?request='+escape(request.id)+'">See decision history</a>':''}
    </section>`
  }).join('')
  const other = ledger.requests.filter(r => r.status==='approved' && r.legs.length && !items.some(item=>item.request?.id===r.id))
  return page('Starting roster',actor,`
    <p>${escape(team.name)} · ${escape(team.zone)} · ${name(actor)}</p>
    <p>${release?'Confirmed on '+fmt.format(release.at):'Private draft. Check each proposed handoff. Only accepted changes appear on the calendar. Sharing stays off until everyone confirms the same version.'}</p>
    <section>
      <h2>Weekly rotation</h2>
      <p>Every Monday at ${escape(team.handoff)}, starting ${escape(team.anchor)}.</p>
      <strong>${team.doctors.map(d => name(d.id)).join(' → ')}</strong>
    </section>
    ${cards}
    ${other.length?'<section><h2>Other accepted changes</h2>'+periods(other.flatMap(r=>r.legs))+'</section>':''}
    <section>
      <h2>Team review · Version ${release?.version ?? version}</h2>
      ${members}
      ${release?'':confirm}
    </section>`)
}
