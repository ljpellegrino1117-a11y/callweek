import { existsSync, linkSync, lstatSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { dataPath, openDatabase } from './store.ts'

type Hosting = {
  demo: boolean
  origin: string
  file?: string
  mount?: string
  seed?: string
}

export function openHosted({demo,origin,file,mount,seed}: Hosting) {
  if (demo || !origin.startsWith('https://') || new URL(origin).origin !== origin) {
    throw new Error('Use an HTTPS origin for the private calendar only.')
  }
  if (!mount || !isAbsolute(mount) || mount==='/' || file!==join(mount,'roster.sqlite')) {
    throw new Error('Database must be on the mounted volume.')
  }
  const destination=dataPath(file)
  const existing=lstatSync(destination,{throwIfNoEntry:false})
  if (existing) {
    if (!existing.isFile()) throw new Error('Database must be a regular file.')
    return openDatabase(destination)
  }
  if (!seed || ['-wal','-shm','-journal'].some(suffix=>existsSync(destination+suffix))) {
    throw new Error('Database must be initialized on a fresh volume.')
  }

  const bytes=gunzipSync(Buffer.from(seed,'base64'),{maxOutputLength:8*1024*1024})
  const dir=mkdtempSync(join(mount,'.install-'))
  try {
    const staged=join(dir,'roster.sqlite')
    writeFileSync(staged,bytes,{flag:'wx',mode:0o600,flush:true})
    const store=openDatabase(staged)
    try {
      if (store.db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok') throw new Error('Invalid calendar.')
    } finally {
      store.close()
    }
    linkSync(staged,destination)
  } finally {
    rmSync(dir,{force:true,recursive:true})
  }
  return openDatabase(destination)
}
