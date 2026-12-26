import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve,reject) => {
    scrypt(password, salt, 32, {N:65536, r:8, p:2, maxmem:96 * 1024 * 1024}, (error,key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function makeVerifier(password: string) {
  if (password.trim().length < 14 || password.length > 256) throw new Error('Choose a passphrase of 14–256 characters.')
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(password,salt)).toString('hex')
}

const dummySalt = randomBytes(16).toString('hex')

export async function matches(password: string, verifier?: string) {
  const [salt, hex] = verifier?.split(':') ?? [dummySalt,'']
  const key = await derive(password, salt)
  const expected = Buffer.from(hex,'hex')
  return key.length === expected.length && timingSafeEqual(key,expected)
}
