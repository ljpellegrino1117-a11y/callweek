const CACHE_NAME = 'callweek-shell-v2'
const SHELL_ASSETS = [
  '/manifest.webmanifest',
  '/callweek.svg',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png'
]
const STATIC_ALLOWLIST = new Set(SHELL_ASSETS)

function safeNotificationUrl(value) {
  if (typeof value !== 'string') return '/'
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/'
  try {
    const parsed = new URL(value, self.location.origin)
    if (parsed.origin !== self.location.origin) return '/'
    return parsed.pathname + parsed.search + parsed.hash
  } catch {
    return '/'
  }
}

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

self.addEventListener('push', (event) => {
  let payload = null
  if (event.data) {
    try {
      payload = event.data.json()
    } catch {
      try {
        const text = event.data.text()
        if (text) payload = { body: text }
      } catch {
        payload = null
      }
    }
  }
  const title = typeof payload?.title === 'string' && payload.title.trim() ? payload.title.trim() : 'Callweek'
  const body = typeof payload?.body === 'string' && payload.body.trim() ? payload.body.trim() : 'Your call schedule was updated.'
  const url = safeNotificationUrl(payload?.url)
  const tag = typeof payload?.tag === 'string' && payload.tag.trim() ? payload.tag.trim() : undefined

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      data: { url }
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = safeNotificationUrl(event.notification?.data?.url)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        try {
          if (new URL(client.url).origin !== self.location.origin) continue
        } catch {
          continue
        }
        if (typeof client.navigate === 'function') {
          return client.navigate(targetUrl).then((navigated) => (navigated || client).focus()).catch(() => client.focus())
        }
        return client.focus()
      }
      return self.clients.openWindow(targetUrl)
    })
  )
})
