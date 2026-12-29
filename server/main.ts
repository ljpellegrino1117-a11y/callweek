import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildApp } from './app.ts'
import { demo } from './demo.ts'
import { openHosted } from './hosted.ts'
import { openDatabase } from './store.ts'
import { googleSettings } from './publication.ts'
import { pushSettings } from './push.ts'

async function main() {
  process.umask(0o077)
  const example = process.argv[2] === '--demo'
  const port = Number(process.env.PORT || (example ? 4380 : 4381))
  const hosted = process.env.CALLWEEK_HOSTED === '1'
  const host = hosted ? '0.0.0.0' : '127.0.0.1'
  const local = 'http://127.0.0.1:' + port
  const origin = example ? local : process.env.CALLWEEK_ORIGIN || local
  const dist = resolve(import.meta.dirname, '../dist')
  if (!Number.isInteger(port) || port<1024 || port>65535) throw new Error('Use a port between 1024 and 65535.')
  if (!existsSync(resolve(dist,'index.html'))) throw new Error('Run npm run build first.')
  if (!example && !process.env.CALLWEEK_DB) throw new Error('Set CALLWEEK_DB to an initialized private database.')
  const config = example ? undefined : googleSettings(process.env)
  delete process.env.CALLWEEK_SERVICE_B64
  const push = example ? undefined : pushSettings(process.env)
  delete process.env.CALLWEEK_VAPID_PRIVATE
  const organizer = example ? undefined : (process.env.CALLWEEK_ORGANIZER?.trim() || undefined)
  const store = hosted ? openHosted({
    demo:example, origin, file:process.env.CALLWEEK_DB,
    mount:process.env.RAILWAY_VOLUME_MOUNT_PATH, seed:process.env.CALLWEEK_SEED_GZ
  }) : example ? demo(Date.now()) : openDatabase(process.env.CALLWEEK_DB!)
  delete process.env.CALLWEEK_SEED_GZ
  const {app,tick} = await buildApp({store,demo:example,origin,config,push,organizer,dist,firstMonday:process.env.CALLWEEK_FIRST_MONDAY})
  await app.listen({host,port})
  console.info((example ? 'Fictional demo' : 'Private calendar') + ' · ' + origin)
  async function update() {
    try { await tick() }
    catch { console.error('Schedule update delayed. Check the database and restart if needed.') }
  }
  void update()
  const timer = setInterval(update, 30_000)
  async function stop() {
    clearInterval(timer)
    await app.close()
    store.close()
  }
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
}

main().catch(error => {
  const safe = ['Use a port','Run npm','Set CALLWEEK_DB','Set CALLWEEK_FIRST_MONDAY','Set CALLWEEK_ORGANIZER','Set both CALLWEEK_VAPID','Set CALLWEEK_VAPID','Database must','Choose a private','Use an HTTPS','Make the Google','Google settings']
  const message = String(error?.message)
  if (error?.code==='EADDRINUSE') console.error('That port is in use. Set PORT and try again.')
  else if (safe.some(prefix=>message.startsWith(prefix))) console.error(message)
  else console.error('Could not start Callweek. Check the private settings, database and listening port.')
  process.exitCode = 1
})
