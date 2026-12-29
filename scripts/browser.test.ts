import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app.ts'
import { demo } from '../server/demo.ts'
import { makeVerifier } from '../server/password.ts'
import type { PushConfig, PushSender } from '../server/push.ts'
import { createDatabase } from '../server/store.ts'
import type { Setup } from '../server/input.ts'

const dist=resolve(import.meta.dirname,'../dist')
const origin='http://127.0.0.1:49329'
const now=()=>Date.parse('2030-01-09T19:32Z')
const browser=await chromium.launch({executablePath:process.env.CALLWEEK_BROWSER})
const errors:string[]=[]
async function open(width:number, dark=false, path='/') {
  const page=await browser.newPage({
    viewport:{width,height:width<600?844:970},
    reducedMotion:'reduce',colorScheme:dark?'dark':'light',timezoneId:'America/Los_Angeles'
  })
  page.setDefaultTimeout(4500)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{
    if(r.request().url().startsWith(origin+'/')) return r.continue()
    errors.push('Unexpected request outside the test server')
    return r.abort()
  })
  await page.goto(origin+path)
  return page
}

type RehearsalOptions = {
  demo: boolean
  organizer?: string
  push?: PushConfig
  pushSend?: PushSender
}

async function rehearsal(store:ReturnType<typeof demo>,opts:RehearsalOptions,check:()=>Promise<void>) {
  const {app}=await buildApp({store,demo:opts.demo,origin,now,dist,organizer:opts.organizer,push:opts.push,pushSend:opts.pushSend})
  try {
    await app.listen({host:'127.0.0.1',port:49329})
    await check()
  } finally {
    for(const context of browser.contexts()) await context.close()
    await app.close()
    store.close()
  }
}

const store=demo(now())
const team=store.setup.team
try {
  const sample=store.current(now()).ledger.credits[0]
  assert.equal(sample.posted,sample.due)
  await rehearsal(store,{demo:true},async()=>{
    const page=await open(1340)
    const button=(name:string)=>page.getByRole('button',{name,exact:true})
    await page.getByText('Maya Chen').click()
    await expect(page.getByRole('heading',{name:'On call now'})).toBeVisible()
    await expect(page.locator('.featured')).toContainText('Waiting for you')

    // Month <-> Agenda toggle on desktop
    await button('Agenda').click()
    await expect(page.locator('.agenda')).toBeVisible()
    await expect(page.locator('.agenda-row.proposed').first()).toContainText('Pending')
    await button('Month').click()
    await expect(page.locator('.grid')).toBeVisible()

    await button('Next month').click()
    await expect(page.locator('h1')).toHaveText(/February/)
    await button('Today').click()
    await expect(page.locator('h1')).toHaveText(/January/)

    await page.locator('.featured').click()
    const modal=page.getByRole('dialog')
    await expect(modal.getByRole('heading',{name:'Trade details'})).toBeVisible()
    await expect(modal.getByText('60h',{exact:true})).toHaveCount(2)
    await expect(modal).toContainText('0h difference')
    await button('Accept as Maya').click()
    await expect(modal.locator('.status')).toHaveText('Approved')
    const accepted=store.current(now()).ledger.requests.at(-1)!
    assert.deepEqual(accepted.votes.map(v=>v.actor),['noah','maya'])

    await button('Flag hours or correct shifts').click()
    await modal.locator('input[type=datetime-local]').first().fill('2030-01-18T19:30')
    await button('Review request').click()
    await expect(modal.locator('.plan')).toContainText('30m')
    await button('Submit request').click()
    await expect(modal.getByRole('heading',{name:'Trade details'})).toBeVisible()
    await expect(modal.locator('h3')).toContainText('Correction')
    await expect(modal.locator('.share-box.prominent').getByRole('button',{name:'Share with Noah'})).toBeVisible()
    const change=store.current(now()).ledger.requests.at(-1)!
    assert.equal(change.targetId,accepted.id)
    assert.equal(change.status,'pending')

    // Mobile dark mode 4-tab navigation + Month/Agenda toggle
    const second=await open(390,true)
    await second.getByText('Noah Ellis').click()
    await expect(second.locator('.oncall-bar')).toContainText('Maya Chen')
    await second.getByRole('button',{name:'Agenda',exact:true}).click()
    await expect(second.locator('.agenda')).toBeVisible()
    await expect(second.locator('.agenda-row.proposed').first()).toContainText('Pending')
    await second.getByRole('button',{name:'Month',exact:true}).click()
    await expect(second.locator('.grid')).toBeVisible()

    const tabBar=second.getByRole('navigation',{name:'Primary navigation'})
    await tabBar.getByRole('button',{name:/^Trades/}).click()
    await expect(second.locator('.tab-title')).toHaveText('Trades')
    await second.locator('.request-row').filter({hasText:'Correction'}).click()
    const mobile=second.getByRole('dialog')
    await expect(mobile.locator('.plan')).toContainText('30m')
    await second.getByRole('button',{name:'Accept as Noah'}).click()
    await expect(mobile.locator('.status').first()).toHaveText('Approved')
    await second.keyboard.press('Escape')
    await expect(mobile).toHaveCount(0)
    await tabBar.getByRole('button',{name:'Hours',exact:true}).click()
    await expect(second.locator('.tab-body')).toContainText('30m')
    await tabBar.getByRole('button',{name:'Account',exact:true}).click()
    await expect(second.locator('.profile-row')).toContainText('Noah Ellis')
    await tabBar.getByRole('button',{name:'Calendar',exact:true}).click()
    assert.equal(await second.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)

    await page.reload()
    await page.locator('[data-date="2030-01-18"]').click()
    await expect(modal).toContainText('7:30 PM')
    await button('Close').click()
    await button('New swap').click()
    await modal.getByRole('switch').check()
    await button('Review request').click()
    await button('Submit request').click()
    await expect(modal.getByRole('heading',{name:'Trade details'})).toBeVisible()
    await expect(modal.locator('h3')).toContainText('Urgent')
    await expect(modal.locator('.share-box.prominent button')).toBeVisible()
    await button('Close').click()
    await page.getByRole('navigation',{name:'Team calendar'}).getByRole('button',{name:/^Trades/}).click()
    await expect(modal.locator('.request-row').filter({hasText:'Urgent'})).toHaveCount(1)
    await button('Close').click()
    await button('Account').click()
    await button('Sign out and switch doctor').click()
    await expect(page.getByText('Choose a doctor to explore the demo.')).toBeVisible()
    assert.equal((await page.request.get(origin+'/api/export')).status(),401)
    console.info('Demo passed · desktop & mobile 4-tab nav, Month/Agenda, Trade details + Share, half-hour correction, urgent swap, logout')
  })

  const setup:Setup={team,review:[{
    id:'first',title:'Weekday review',detail:'Check both handoffs.',
    draft:{kind:'trade',note:'Please verify.',legs:[{
      from:'maya',to:'noah',start:Date.parse('2030-01-10T12:00Z'),end:Date.parse('2030-01-11T12:00Z')
    }]}
  }]}
  const privateStore=createDatabase(':memory:',setup,now())
  const password=randomUUID()
  const hash=await makeVerifier(password)
  for (const doctor of team.doctors) privateStore.setPassword(doctor.id,hash)
  await rehearsal(privateStore,{demo:false},async()=>{
    async function login(user:string,width:number){
      const page=await open(width)
      await page.getByLabel('Username').fill(user)
      await page.getByLabel('Password').fill(password)
      await page.getByRole('button',{name:'Sign in'}).click()
      await expect(page.locator('main > a.draft-link')).toBeVisible()
      return page
    }
    const maya=await login('maya',390)
    const noah=await login('noah',1170)
    const nia=await login('nia',320)
    await expect(maya.locator('[data-date="2030-01-10"]')).toHaveAccessibleName(/draft for Noah Ellis/i)
    await maya.locator('[data-date="2030-01-10"]').click()
    await maya.getByRole('link',{name:'Review Weekday review'}).click()
    await maya.getByRole('link',{name:'Review and propose'}).click()
    await maya.getByRole('button',{name:'Review request'}).click()
    await maya.getByRole('button',{name:'Submit request'}).click()
    await expect(maya.getByRole('dialog')).toContainText('Trade details')
    await expect(maya.locator('.share-box.prominent').getByRole('button',{name:'Share with Noah'})).toBeVisible()
    await maya.getByRole('button',{name:'Close'}).click()
    await maya.getByRole('navigation',{name:'Primary navigation'}).getByRole('button',{name:/^Trades/}).click()
    await expect(maya.locator('.request-row')).toHaveCount(1)

    await noah.reload()
    await noah.locator('.featured').click()
    await noah.getByRole('button',{name:'Accept as Noah'}).click()
    await expect(noah.locator('dialog .status')).toHaveText('Approved')
    for(const page of [maya,noah,nia]){
      assert.equal(privateStore.released(),false)
      await page.goto(origin+'/review')
      await page.getByRole('checkbox').check()
      await page.getByRole('button',{name:'Confirm starting roster'}).click()
      await expect(page.getByText(/You confirmed this version|Confirmed on/)).toBeVisible()
    }
    assert.equal(privateStore.released(),true)
    await nia.getByRole('link',{name:/Calendar/}).click()
    await expect(nia.locator('.oncall-bar')).toContainText('On call')
    await expect(nia.locator('main > a.draft-link')).toHaveCount(0)
    await noah.goto(origin+'/')
    await expect(noah.getByRole('heading',{name:'On call now'})).toBeVisible()
    await expect(noah.locator('main > a.draft-link')).toHaveCount(0)
    console.info('Private draft review passed · mobile draft flow, approval, three signatures, published roster')
  })

  // Isolated private server covering Wave A/B: Apple Calendar webcal feeds + reset, Push notifications UI, Organizer Team setup + /#reset
  const waveStore=createDatabase(':memory:',{team,review:[]},now())
  waveStore.setPassword('maya',hash)
  waveStore.setPassword('noah',hash)
  // nia intentionally unregistered so organizer can issue a 7-day setup code
  const pushConfig:PushConfig={
    publicKey:'BExamplePublicKey1234567890_abcdefghijklmnopqrstuvwxyz',
    privateKey:'ExamplePrivateKeySecret9876543210',
    subject:'mailto:alerts@example.org',
  }
  await rehearsal(waveStore,{demo:false,organizer:'maya',push:pushConfig,pushSend:async()=>({})},async()=>{
    const maya=await open(1280)
    await maya.getByLabel('Username').fill('maya')
    await maya.getByLabel('Password').fill(password)
    await maya.getByRole('button',{name:'Sign in'}).click()
    await expect(maya.getByRole('heading',{name:'On call now'})).toBeVisible()

    // Month <-> Agenda toggle on private desktop
    await maya.getByRole('button',{name:'Agenda',exact:true}).click()
    await expect(maya.locator('.agenda')).toBeVisible()
    await maya.getByRole('button',{name:'Month',exact:true}).click()
    await expect(maya.locator('.grid')).toBeVisible()

    // Live Apple Calendar webcal:// links + Reset feed links
    await maya.getByRole('button',{name:'Account',exact:true}).click()
    const modal=maya.getByRole('dialog')
    await modal.getByRole('button',{name:/Google & Apple Calendars/}).click()
    await expect(modal.getByRole('heading',{name:'Apple Calendar (Live)'})).toBeVisible()

    const mineLink=modal.locator('a.feed-link').filter({hasText:'My shifts'})
    const allLink=modal.locator('a.feed-link').filter({hasText:'All Team (Combined)'})
    await expect(mineLink).toBeVisible()
    await expect(allLink).toBeVisible()

    const oldMineWebcal=await mineLink.getAttribute('href')
    const oldAllWebcal=await allLink.getAttribute('href')
    assert.ok(oldMineWebcal && oldMineWebcal.startsWith('webcal://127.0.0.1:49329/api/feed/') && oldMineWebcal.endsWith('/maya.ics'))
    assert.ok(oldAllWebcal && oldAllWebcal.startsWith('webcal://127.0.0.1:49329/api/feed/') && oldAllWebcal.endsWith('/all.ics'))

    const oldMineHttp=oldMineWebcal.replace(/^webcal:/,'http:')
    const oldAllHttp=oldAllWebcal.replace(/^webcal:/,'http:')
    const oldMineRes=await maya.request.get(oldMineHttp)
    assert.equal(oldMineRes.status(),200)
    assert.match(oldMineRes.headers()['content-type'] ?? '',/text\/calendar/i)
    assert.match(await oldMineRes.text(),/BEGIN:VCALENDAR/)
    const oldAllRes=await maya.request.get(oldAllHttp)
    assert.equal(oldAllRes.status(),200)
    assert.match(oldAllRes.headers()['content-type'] ?? '',/text\/calendar/i)
    assert.match(await oldAllRes.text(),/BEGIN:VCALENDAR/)

    await modal.getByRole('button',{name:'Reset feed links'}).click()
    await modal.getByRole('button',{name:'Confirm reset'}).click()
    await expect(modal).toContainText('Feed links reset.')

    const newMineWebcal=await mineLink.getAttribute('href')
    const newAllWebcal=await allLink.getAttribute('href')
    assert.ok(newMineWebcal && newMineWebcal!==oldMineWebcal)
    assert.ok(newAllWebcal && newAllWebcal!==oldAllWebcal)
    assert.equal((await maya.request.get(oldMineHttp)).status(),404)
    const newMineRes=await maya.request.get(newMineWebcal.replace(/^webcal:/,'http:'))
    assert.equal(newMineRes.status(),200)
    assert.match(newMineRes.headers()['content-type'] ?? '',/text\/calendar/i)
    const newAllRes=await maya.request.get(newAllWebcal.replace(/^webcal:/,'http:'))
    assert.equal(newAllRes.status(),200)
    assert.match(newAllRes.headers()['content-type'] ?? '',/text\/calendar/i)

    // Notifications sheet renders cleanly when push is configured
    await modal.getByRole('button',{name:'Back'}).click()
    await modal.getByRole('button',{name:/Notifications/}).click()
    await expect(modal.getByRole('heading',{name:'Notifications',level:3})).toBeVisible()
    await expect(modal.getByRole('heading',{name:'What sends an alert'})).toBeVisible()
    await expect(modal).toContainText('This device')
    await expect(modal.getByRole('button',{name:'Turn on notifications'})).toBeVisible()

    // Organizer Team setup: 7-day invite for unregistered doctor + 24-hour reset for active teammate
    await modal.getByRole('button',{name:'Back'}).click()
    await modal.getByRole('button',{name:/Team setup/}).click()
    await expect(modal.getByRole('heading',{name:'Team setup',level:3})).toBeVisible()

    const niaRow=modal.locator('.team-member-row').filter({hasText:'Nia Brooks'})
    await expect(niaRow).toContainText('Not invited')
    await niaRow.getByRole('button',{name:'New 7-day setup code'}).click()
    await expect(niaRow).toContainText('7-day setup code')
    await expect(niaRow).toContainText(/Invited · expires/)
    const inviteCode=(await niaRow.locator('.code-value').textContent())?.trim() ?? ''
    assert.match(inviteCode,/^[0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}$/)

    const noahRow=modal.locator('.team-member-row').filter({hasText:'Noah Ellis'})
    await expect(noahRow).toContainText('Active')
    await noahRow.getByRole('button',{name:'Password reset code'}).click()
    await noahRow.getByRole('button',{name:'Create reset code'}).click()
    await expect(noahRow).toContainText('24-hour reset code')
    const resetCode=(await noahRow.locator('.code-value').textContent())?.trim() ?? ''
    assert.match(resetCode,/^[0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}$/)

    // Redeem 24-hour reset code on /#reset (mobile viewport)
    const noahMobile=await open(390,false,'/#reset')
    await expect(noahMobile.getByRole('heading',{name:'Reset password'})).toBeVisible()
    const newPassword=randomUUID()
    await noahMobile.getByLabel('Username').fill('noah')
    await noahMobile.getByLabel('Reset code').fill(resetCode)
    await noahMobile.getByLabel('New Callweek password').fill(newPassword)
    await noahMobile.getByRole('button',{name:'Reset password'}).click()
    await expect(noahMobile.locator('.oncall-bar')).toContainText('On call')

    // Verify Month <-> Agenda toggle on private mobile
    await noahMobile.getByRole('button',{name:'Agenda',exact:true}).click()
    await expect(noahMobile.locator('.agenda')).toBeVisible()
    await noahMobile.getByRole('button',{name:'Month',exact:true}).click()
    await expect(noahMobile.locator('.grid')).toBeVisible()

    // Old password rejected, new password accepted
    const oldLogin=await noahMobile.request.post(origin+'/api/login',{
      headers:{origin,'content-type':'application/json'},
      data:{user:'noah',password}
    })
    assert.equal(oldLogin.status(),401)
    const newLogin=await noahMobile.request.post(origin+'/api/login',{
      headers:{origin,'content-type':'application/json'},
      data:{user:'noah',password:newPassword}
    })
    assert.equal(newLogin.status(),200)
    console.info('Wave A/B E2E passed · webcal feeds + reset, push notifications UI, organizer team setup, /#reset redemption')
  })

  assert.deepEqual(errors,[])
} finally {
  await browser.close()
}
