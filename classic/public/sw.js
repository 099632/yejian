const CACHE = 'yejian-classic-web-v3'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (url.origin !== location.origin) return

  if (request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith((async () => {
      try {
        const form = await request.formData()
        const file = form.get('zip')
        if (!(file instanceof File)) {
          return Response.redirect('./?shared=error', 303)
        }
        const cache = await caches.open('yejian-share')
        await cache.put('/__shared_zip', new Response(file, {
          headers: { 'Content-Type': file.type || 'application/zip' },
        }))
        return Response.redirect('./?shared=1', 303)
      } catch {
        return Response.redirect('./?shared=error', 303)
      }
    })())
    return
  }

  if (request.method !== 'GET') return
  // APK 原生离线回退带 ?local=1：让 WebView 的原生拦截去读包内资源，SW 不接管。
  if (url.searchParams.get('local') === '1') return

  // 页面导航永远先走网络，避免旧 index 把用户永久锁在旧版本
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
          return response
        })
        .catch(async () => (await caches.match(request)) || (await caches.match('./index.html')))
    )
    return
  }

  // 静态资源带 hash，可缓存优先；其余资源后台更新
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(request)
      if (hit) {
        fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone())
          })
          .catch(() => {})
        return hit
      }
      const response = await fetch(request)
      if (response.ok) cache.put(request, response.clone())
      return response
    })
  )
})
