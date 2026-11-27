// Service worker de Control de Gastos:
//   • modo sin conexión (las operaciones y la sesión siempre pasan por la red)
//   • notificaciones web push y apertura de la app al hacer clic
//   • mensajes del playground de DevTools (Ajustes → DevTools)
//
// Este archivo se sirve tal cual desde /sw.js: no pasa por el bundler, así que
// debe seguir siendo JavaScript que el navegador entienda directamente.

// ── Ciclo de vida ───────────────────────────────────────────────
self.addEventListener('install', (event) => {
  // El playground necesita que la versión nueva se active sin esperar.
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

// ── Sin conexión ────────────────────────────────────────────────
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.mode !== 'navigate' || request.method !== 'GET' ||
      new URL(request.url).origin !== self.location.origin) return

  event.respondWith(fetch(request).catch(() => new Response(
    `<!doctype html><html lang="es"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Sin conexión · Control de Gastos</title>
    <style>:root{color-scheme:dark}body{background:#191919;color:#ededed;font:1rem system-ui;margin:0;min-height:100svh;display:grid;place-items:center}main{padding:1.5rem}a{color:#9aa0ff}</style>
    <main><h1>Sin conexión</h1><p>Conéctate a internet para consultar tus movimientos.</p>
    <a href="">Volver a intentar</a></main></html>`,
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  )))
})

// ── Notificaciones ──────────────────────────────────────────────
const NOTIFICATION_OPTION_KEYS = [
  'body', 'icon', 'badge', 'image', 'dir', 'lang', 'tag', 'data',
  'vibrate', 'renotify', 'requireInteraction', 'silent', 'timestamp', 'actions',
]

/** Acepta payloads {notification:{...}}, {title,body,...} o texto plano. */
function normalizePushPayload(raw) {
  let payload = raw
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload)
    } catch {
      payload = { body: payload }
    }
  }
  if (!payload || typeof payload !== 'object') payload = {}

  const source = payload.notification && typeof payload.notification === 'object'
    ? payload.notification
    : payload
  const title = typeof source.title === 'string' && source.title.trim()
    ? source.title.trim()
    : 'Control de Gastos'

  const options = {}
  for (const key of NOTIFICATION_OPTION_KEYS) {
    const value = source[key]
    if (value !== undefined && value !== null && value !== '') options[key] = value
  }
  // `data` puede venir fuera de `notification` (formato habitual del servidor).
  if (options.data === undefined && payload.data !== undefined) options.data = payload.data

  return { title, options, payload }
}

function parsePayload(value) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return { body: value }
  }
}

async function deliverNotification(raw) {
  const info = normalizePushPayload(raw)
  await self.registration.showNotification(info.title, info.options)
  return info
}

/** Avisa a todas las pestañas abiertas para que el playground muestre el log. */
async function broadcast(message) {
  const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  clientList.forEach((client) => client.postMessage(message))
}

function resolveAppUrl(value) {
  try {
    const url = new URL(value, self.location.origin)
    if (url.origin === self.location.origin) return url.href
  } catch {
    // URL inválida: cae al inicio de la app
  }
  return new URL('/', self.location.origin).href
}

self.addEventListener('push', (event) => {
  let raw = {}
  try {
    raw = event.data ? event.data.json() : {}
  } catch {
    raw = { body: event.data && event.data.text ? event.data.text() : '' }
  }

  event.waitUntil((async () => {
    try {
      const info = await deliverNotification(raw)
      await broadcast({
        type: 'WEB_PUSH_EVENT',
        event: 'push',
        title: info.title,
        payload: raw,
        at: Date.now(),
      })
    } catch (error) {
      await broadcast({
        type: 'WEB_PUSH_EVENT',
        event: 'error',
        message: error instanceof Error ? error.message : String(error),
        at: Date.now(),
      })
    }
  })())
})

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification
  const data = notification.data && typeof notification.data === 'object'
    ? notification.data
    : {}
  notification.close()

  event.waitUntil((async () => {
    await broadcast({
      type: 'WEB_PUSH_EVENT',
      event: 'click',
      title: notification.title,
      action: event.action,
      data,
      at: Date.now(),
    })

    const actionUrls = data.actionUrls && typeof data.actionUrls === 'object'
      ? data.actionUrls
      : {}
    const target = event.action && typeof actionUrls[event.action] === 'string'
      ? actionUrls[event.action]
      : data.url
    if (!target) return

    const url = resolveAppUrl(target)
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windowClients) {
      if (!('focus' in client)) continue
      await client.focus()
      // Evita recargar si la pestaña ya está en la ruta de destino.
      if (client.url !== url && 'navigate' in client) await client.navigate(url)
      return
    }
    if (self.clients.openWindow) await self.clients.openWindow(url)
  })())
})

self.addEventListener('notificationclose', (event) => {
  const data = event.notification.data && typeof event.notification.data === 'object'
    ? event.notification.data
    : {}
  event.waitUntil(broadcast({
    type: 'WEB_PUSH_EVENT',
    event: 'close',
    title: event.notification.title,
    data,
    at: Date.now(),
  }))
})

// ── Mensajes del playground de DevTools ─────────────────────────
self.addEventListener('message', (event) => {
  const data = event.data || {}

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting()
    return
  }
  if (typeof data.type !== 'string' || !data.type.startsWith('DEVTOOLS_')) return

  event.waitUntil((async () => {
    const respond = (result) => {
      const message = {
        type: 'WEB_PUSH_DEVTOOLS_RESULT',
        requestId: data.requestId,
        ...result,
      }
      // El playground transfiere un MessagePort; responder por ahí permite
      // esperar la confirmación sin depender del evento message global.
      if (event.ports && event.ports[0]) {
        event.ports[0].postMessage(message)
      } else if (event.source && typeof event.source.postMessage === 'function') {
        event.source.postMessage(message)
      }
    }

    try {
      if (data.type === 'DEVTOOLS_PUSH') {
        const raw = parsePayload(data.payload)
        const info = await deliverNotification(raw)
        await broadcast({
          type: 'WEB_PUSH_EVENT',
          event: 'push-simulado',
          title: info.title,
          payload: raw,
          at: Date.now(),
        })
        respond({ ok: true, shownAt: Date.now() })
        return
      }

      if (data.type === 'DEVTOOLS_SHOW_NOTIFICATION') {
        const raw = parsePayload(data.payload)
        const info = await deliverNotification(raw)
        respond({ ok: true, shownAt: Date.now(), title: info.title })
        return
      }

      if (data.type === 'DEVTOOLS_CLOSE_ALL') {
        const notifications = await self.registration.getNotifications()
        notifications.forEach((notification) => notification.close())
        await broadcast({
          type: 'WEB_PUSH_EVENT',
          event: 'close-all',
          count: notifications.length,
          at: Date.now(),
        })
        respond({ ok: true, closed: notifications.length })
        return
      }

      if (data.type === 'DEVTOOLS_PING') {
        respond({ ok: true, shownAt: Date.now() })
        return
      }

      respond({ ok: false, error: `Mensaje desconocido: ${data.type}` })
    } catch (error) {
      respond({ ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  })())
})
