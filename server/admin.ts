import { backup } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { ZodError } from 'zod'
import { authorize } from './authorize.ts'
import { makeVerifier } from './password.ts'
import { createDatabase, openDatabase, dataPath } from './store.ts'
import { setupSchema } from './input.ts'

const usage = `Run npm run admin -- followed by one of these commands
  init /private/team.json
  issue-password doctor-id /private/new-password.txt
  backup /private/backup.sqlite
  authorize-google /private/google.json`

async function main() {
  process.umask(0o077)
  const [command, arg, output, ...extra] = process.argv.slice(2)
  if (!arg || extra.length || (command==='issue-password')!==!!output) throw new Error(usage)
  const path = process.env.CALLWEEK_DB
  if (!path) throw new Error('Set CALLWEEK_DB to a private database path first.')
  if (command==='init') {
    const setup=setupSchema.parse(JSON.parse(readFileSync(dataPath(arg),'utf8')))
    const store=createDatabase(path,setup,Date.now())
    store.close()
    console.info('Created a private calendar. Issue a password to each team member before use.')
    return
  }
  const store=openDatabase(path)
  try {
    if (command==='authorize-google') {
      await authorize(arg,store)
      console.info('Authorization saved. Configure CALLWEEK_GOOGLE to enable publishing.')
    } else if (command==='backup') {
      const destination=dataPath(arg)
      writeFileSync(destination,'',{flag:'wx',mode:0o600})
      await backup(store.db,destination)
      console.info('Backup saved. Treat the file as private.')
    } else if (command==='issue-password') {
      if (!store.setup.team.doctors.some(d=>d.id===arg)) throw new Error('Unknown doctor ID.')
      const password=randomBytes(24).toString('base64url')
      const verifier=await makeVerifier(password)
      writeFileSync(dataPath(output),password+'\n',{flag:'wx',mode:0o600})
      store.setPassword(arg,verifier)
      console.info('Password saved. Previous sessions have ended. Change this password in Account.')
    } else throw new Error(usage)
  } finally {
    store.close()
  }
}

main().catch(error=>{
  let message = 'Unable to complete setup. Check the paths, configuration and file permissions.'
  if (error instanceof ZodError) {
    message = 'Check these settings: ' + error.issues.map(i=>i.path.join('.')||'configuration').join(', ')
  } else if (error?.code==='EEXIST') message = 'The destination exists. Choose a new path.'
  else if (error?.message===usage || /^(Unknown doctor ID|Set CALLWEEK_DB|Choose a private|Make this file private|Authorization timed out|Authorization canceled|Google settings|Database must)/.test(error?.message)) {
    message=error.message
  }
  console.error(message)
  process.exitCode=1
})
