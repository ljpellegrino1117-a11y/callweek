import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app.ts'
import { demo } from '../server/demo.ts'
import { makeVerifier } from '../server/password.ts'
import { createDatabase } from '../server/store.ts'
import type { Setup } from '../server/input.ts'

// Run after the static client build. Use only in-memory installations and local requests.
const dist=resolve(import.meta.dirname,'../dist')
const origin='http://127.0.0.1:49329'
const now=()=>Date.parse('2030-01-09T19:32Z')
const browser=await chromium.launch({executablePath:process.env.CALLWEEK_BROWSER})
const errors:string[]=[]
async function open(width:number, dark=false) {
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
  await page.goto(origin)
  return page
}

async function rehearsal(store:ReturnType<typeof demo>,example:boolean,check:()=>Promise<void>) {
  const {app}=await buildApp({store,demo:example,origin,now,dist})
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
  await rehearsal(store,true,async()=>{
    const page=await open(1340)
    const button=(name:string)=>page.getByRole('button',{name,exact:true})
    await page.getByText('Maya Chen').click()
    await expect(page.getByRole('heading',{name:'On call now'})).toBeVisible()
    await expect(page.locator('.featured')).toContainText('Waiting for you')
    await button('Next month').click()
    await expect(page.locator('h1')).toHaveText(/February/)
    await button('Today').click()
    await expect(page.locator('h1')).toHaveText(/January/)
    await page.locator('.featured').click()
    const modal=page.getByRole('dialog')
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
    await expect(modal.locator('.request-row').first()).toContainText('Correction')
    const change=store.current(now()).ledger.requests.at(-1)!
    assert.equal(change.targetId,accepted.id)
    assert.equal(change.status,'pending')

    const second=await open(390,true)
    await second.getByText('Noah Ellis').click()
    await second.locator('.featured').click()
    const mobile=second.getByRole('dialog')
    await expect(mobile.locator('.plan')).toContainText('30m')
    await second.getByRole('button',{name:'Accept as Noah'}).click()
    await expect(mobile.locator('.status').first()).toHaveText('Approved')
    await second.keyboard.press('Escape')
    await expect(mobile).toHaveCount(0)
    await second.getByRole('button',{name:'Hours',exact:true}).click()
    await expect(mobile).toContainText('30m')
    assert.equal(await second.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    await page.reload()
    await page.locator('[data-date="2030-01-18"]').click()
    await expect(modal).toContainText('7:30 PM')
    await button('Close').click()
    await button('New request').click()
    await modal.getByRole('switch').check()
    await button('Review request').click()
    await button('Submit request').click()
    await expect(modal.locator('.request-row').filter({hasText:'Urgent'})).toHaveCount(1)
    await button('Close').click()
    await button('Account').click()
    await button('Sign out and switch doctor').click()
    await expect(page.getByText('Choose a doctor to explore the demo.')).toBeVisible()
    assert.equal((await page.request.get(origin+'/api/export')).status(),401)
    console.info('Demo passed · two independent users, half-hour correction, urgent request, logout')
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
  await rehearsal(privateStore,false,async()=>{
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
    await maya.locator('.draft-list').getByRole('button').click()
    await maya.getByRole('link',{name:'Review Weekday review'}).click()
    await maya.getByRole('link',{name:'Review and propose'}).click()
    await maya.getByRole('button',{name:'Review request'}).click()
    await maya.getByRole('button',{name:'Submit request'}).click()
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
    await expect(nia.getByRole('heading',{name:'On call now'})).toBeVisible()
    await expect(nia.locator('main > a.draft-link')).toHaveCount(0)
    console.info('Private test passed · editable draft, approval, three signatures, published roster')
  })
  assert.deepEqual(errors,[])
} finally {
  await browser.close()
}
