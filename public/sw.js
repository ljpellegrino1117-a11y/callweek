const CACHE_NAME = 'callweek-shell-v1'
const SHELL_ASSETS = [
  '/manifest.webmanifest',
  '/callweek.svg',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png'
]
const STATIC_ALLOWLIST = new Set(SHELL_ASSETS)

function isPrivateOrExcluded(pathname) {
  return (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/account' ||
    pathname.startsWith('/account/') ||
    pathname === '/review' ||
    pathname.startsWith('/review/') ||
    pathname === '/help' ||
    pathname.startsWith('/help/') ||
    pathname === '/help.html'
  )
}

function isCacheableStatic(pathname) {
  return STATIC_ALLOWLIST.has(pathname) || pathname.startsWith('/assets/')
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (isPrivateOrExcluded(url.pathname)) return

  if (request.mode === 'navigate') {
    if (url.pathname !== '/') return
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => {})
          }
          return response
        })
        .catch(() => caches.match('/'))
    )
    return
  }

  if (!isCacheableStatic(url.pathname)) return

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached
        return fetch(request).then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {})
          }
          return response
        })
      })
    )
    return
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy)).catch(() => {})
        }
        return response
      })
      .catch(() => caches.match(url.pathname))
  )
})
