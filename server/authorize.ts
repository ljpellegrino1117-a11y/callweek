import { randomBytes } from 'node:crypto'
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library'
import { googleScopes } from './google.ts'
import { authorizationInput, checkBinding } from './publication.ts'
import { dataPath, type Store } from './store.ts'

export async function authorize(file: string, store: Store, consent=requestConsent) {
  const path = dataPath(file)
  if (statSync(path).mode & 0o077) throw new Error('Make this file private with chmod 600.')
  const input = readFileSync(path, 'utf8')
  const config = {installationId:store.installationId, ...authorizationInput.parse(JSON.parse(input))}
  checkBinding(store,config)
  const refreshToken = await consent(config.clientId,config.clientSecret)
  if (!refreshToken || readFileSync(path,'utf8')!==input) throw new Error('Could not save authorization.')
  const temp = path + '.' + randomBytes(12).toString('hex')
  writeFileSync(temp,JSON.stringify({...config,refreshToken},null,2)+'\n',{mode:0o600,flag:'wx'})
  renameSync(temp,path)
}

async function requestConsent(clientId: string, clientSecret: string) {
  const state = randomBytes(32).toString('base64url')
  const auth = new OAuth2Client({clientId,clientSecret,
    transporterOptions:{timeout:30_000,redirect:'error'}})
  const {codeVerifier, codeChallenge} = await auth.generateCodeVerifierAsync()
  const server = createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const address = server.address()
    if (!address || typeof address==='string') throw new Error()
    const redirect = 'http://127.0.0.1:' + address.port
    const link = auth.generateAuthUrl({
      redirect_uri:redirect, access_type:'offline',prompt:'consent',scope:googleScopes,state,
      code_challenge:codeChallenge,code_challenge_method:CodeChallengeMethod.S256
    })
    console.info('Open this link on this computer and confirm the calendar owner account.\n' + link)
    const code = await new Promise<string>((resolve,reject) => {
      const timer=setTimeout(()=>reject(new Error('Authorization timed out.')), 5*60_000)
      server.once('close',()=>clearTimeout(timer))
      server.on('request',(req,res)=>{
        const url = new URL(redirect + (req.url ?? '/'))
        res.setHeader('Cache-Control','no-store')
        res.setHeader('Referrer-Policy','no-referrer')
        res.setHeader('Content-Type','text/plain; charset=utf-8')
        if (req.method!=='GET' || req.headers.host!==url.host || url.pathname!=='/' || url.searchParams.get('state')!==state) {
          res.writeHead(400).end('Unexpected callback.')
          return
        }
        res.end('Return to the terminal to check the result. You may close this tab.')
        const code = url.searchParams.get('code')
        if (code) resolve(code)
        else reject(new Error('Authorization canceled.'))
      })
    })
    const {tokens} = await auth.getToken({code,redirect_uri:redirect,codeVerifier})
    return tokens.refresh_token
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
