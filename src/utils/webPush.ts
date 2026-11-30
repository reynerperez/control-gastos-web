/**
 * utils/webPush.ts — lógica del playground de notificaciones web push.
 *
 * Concentra las APIs del navegador (permiso, service worker, Notification y
 * PushManager) para que la pantalla de DevTools solo se encargue de la UI.
 * Ninguna función se ejecuta al importar el módulo: todo se llama desde
 * acciones del usuario.
 */

import type {
  NotificationDraft,
  WebPushNotificationOptions,
} from '@/constants/notifications'

export type NotificationPermissionState = NotificationPermission | 'unsupported'

export type WebPushEnvironment = {
  notifications: boolean
  serviceWorker: boolean
  push: boolean
  secureContext: boolean
  permission: NotificationPermissionState
  maxActions: number
}

export type DevToolsDeliveryResult = {
  ok: boolean
  requestId: string
  shownAt?: number
  closed?: number
}

const SERVICE_WORKER_URL = '/sw.js'

export function getWebPushEnvironment(): WebPushEnvironment {
  const hasWindow = typeof window !== 'undefined'
  const notifications = hasWindow && 'Notification' in window
  return {
    notifications,
    serviceWorker: hasWindow && 'serviceWorker' in navigator,
    push: hasWindow && 'PushManager' in window,
    secureContext: hasWindow && window.isSecureContext,
    permission: notifications ? Notification.permission : 'unsupported',
    maxActions: getNotificationMaxActions(),
  }
}

/** Chrome/Firefox permiten 2 acciones; Safari no muestra acciones. */
export function getNotificationMaxActions(): number {
  if (typeof window === 'undefined' || !('Notification' in window)) return 2
  // `Notification.maxActions` existe en los navegadores, pero lib.dom aún no
  // lo declara. El valor por defecto de Chrome/Firefox es 2.
  const notificationConstructor = Notification as typeof Notification & { maxActions?: number }
  const max = notificationConstructor.maxActions
  return typeof max === 'number' && Number.isFinite(max) && max > 0 ? max : 2
}

/**
 * Construye las opciones reales de `showNotification` a partir del formulario.
 * Devuelve un error legible (y no lanza) para poder mostrar el JSON parcial.
 */
export function buildNotification(draft: NotificationDraft): {
  title: string
  options: WebPushNotificationOptions
  error: string | null
} {
  const title = draft.title.trim()
  const actions = draft.actions
    .filter((action) => action.enabled)
    .map((action, index) => {
      const actionId = action.action.trim() || `accion-${index + 1}`
      const actionTitle = action.title.trim() || actionId
      return {
        action: actionId,
        title: actionTitle,
        ...(action.icon.trim() ? { icon: action.icon.trim() } : {}),
      }
    })
    .slice(0, getNotificationMaxActions())

  let data: unknown
  if (draft.data.trim()) {
    try {
      data = JSON.parse(draft.data)
    } catch {
      return {
        title,
        options: {},
        error: 'Los datos deben ser JSON válido.',
      }
    }
  }

  let vibrate: number[] | undefined
  if (draft.vibrate.trim()) {
    const parts = draft.vibrate
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    const values = parts.map(Number)
    if (values.length === 0 || values.some((value) => !Number.isFinite(value) || value < 0)) {
      return {
        title,
        options: {},
        error: 'La vibración debe ser una lista de milisegundos, por ejemplo: 200, 100, 200.',
      }
    }
    vibrate = values.map((value) => Math.round(value))
  }

  let timestamp: number | undefined
  if (draft.timestampEnabled) {
    timestamp = new Date(draft.timestamp).getTime()
    if (!Number.isFinite(timestamp)) {
      return {
        title,
        options: {},
        error: 'Indica una fecha y hora válidas para el timestamp.',
      }
    }
  }

  if (!title) return { title, options: {}, error: 'El título es obligatorio.' }
  if (draft.renotify && !draft.tag.trim()) {
    return {
      title,
      options: {},
      error: 'Renotify requiere un tag para reemplazar una notificación existente.',
    }
  }
  if (draft.silent && vibrate) {
    return {
      title,
      options: {},
      error: 'Una notificación silenciosa no puede incluir un patrón de vibración.',
    }
  }

  const options: WebPushNotificationOptions = {
    ...(draft.body.trim() ? { body: draft.body.trim() } : {}),
    ...(draft.icon.trim() ? { icon: draft.icon.trim() } : {}),
    ...(draft.badge.trim() ? { badge: draft.badge.trim() } : {}),
    ...(draft.image.trim() ? { image: draft.image.trim() } : {}),
    ...(draft.dir !== 'auto' ? { dir: draft.dir } : {}),
    ...(draft.lang.trim() ? { lang: draft.lang.trim() } : {}),
    ...(draft.tag.trim() ? { tag: draft.tag.trim() } : {}),
    ...(draft.renotify ? { renotify: true } : {}),
    ...(draft.requireInteraction ? { requireInteraction: true } : {}),
    ...(draft.silent ? { silent: true } : {}),
    ...(vibrate ? { vibrate } : {}),
    ...(timestamp ? { timestamp } : {}),
    ...(data !== undefined ? { data } : {}),
    ...(actions.length ? { actions } : {}),
  }

  return { title, options, error: null }
}

/** Payload que se envía al service worker simulando un evento `push` real. */
export function buildPushPayload(draft: NotificationDraft): {
  title: string
  options: WebPushNotificationOptions
  error: string | null
  payload: string
  notification: Record<string, unknown>
} {
  const built = buildNotification(draft)
  const notification: Record<string, unknown> = {
    title: built.title,
    ...built.options,
  }
  return {
    ...built,
    notification,
    payload: JSON.stringify({ notification }),
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    throw new Error('Este navegador no soporta notificaciones.')
  }
  if (Notification.permission === 'granted') return 'granted'
  if (Notification.permission === 'denied') {
    throw new Error(
      'Las notificaciones están bloqueadas. Habilítalas en los ajustes del navegador para este sitio.'
    )
  }
  return Notification.requestPermission()
}

export async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  return (await navigator.serviceWorker.getRegistration('/')) ?? null
}

/**
 * Registra `/sw.js` y espera a que quede activo. Si hay una versión esperando,
 * le pide saltar la fase de espera para que el playground use el código nuevo.
 */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    throw new Error('Este navegador no soporta service workers.')
  }
  if (!window.isSecureContext) {
    throw new Error('Las notificaciones web push requieren HTTPS o localhost.')
  }

  const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL)
  registration.waiting?.postMessage({ type: 'SKIP_WAITING' })

  if (registration.installing) {
    await new Promise<void>((resolve) => {
      const worker = registration.installing
      if (!worker) {
        resolve()
        return
      }
      const onChange = () => {
        if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') {
          worker.removeEventListener('statechange', onChange)
          resolve()
        }
      }
      worker.addEventListener('statechange', onChange)
      onChange()
    })
  }

  return navigator.serviceWorker.ready
}

/**
 * Envía un mensaje al service worker activo y espera su respuesta por un
 * MessageChannel. Evita que la UI diga “listo” antes de que la notificación
 * exista realmente.
 */
function postToServiceWorker(
  registration: ServiceWorkerRegistration,
  message: Record<string, unknown>,
  timeoutMs = 8000
): Promise<DevToolsDeliveryResult> {
  const worker = registration.active
  if (!worker) return Promise.reject(new Error('El service worker aún no está activo.'))

  const requestId = `${Date.now()}-${Math.random().toString(16).slice(2)}`

  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const timer = window.setTimeout(() => {
      channel.port1.close()
      reject(new Error('El service worker no respondió a tiempo.'))
    }, timeoutMs)

    channel.port1.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; requestId?: string; ok?: boolean; error?: string }
      if (data?.type !== 'WEB_PUSH_DEVTOOLS_RESULT' || data.requestId !== requestId) return
      window.clearTimeout(timer)
      channel.port1.close()
      if (data.ok) {
        resolve({ ...(data as DevToolsDeliveryResult), requestId })
      } else {
        reject(new Error(data.error || 'El service worker no pudo mostrar la notificación.'))
      }
    }

    worker.postMessage({ ...message, requestId }, [channel.port2])
  })
}

/**
 * Muestra la notificación desde el service worker.
 *
 * `simulatePush` envía el payload por `postMessage` para recorrer el mismo
 * manejador `push` que usaría un servidor real; `direct` llama a
 * `showNotification` directamente.
 */
export async function showServiceWorkerNotification(
  draft: NotificationDraft,
  simulatePush: boolean
): Promise<DevToolsDeliveryResult> {
  const built = buildPushPayload(draft)
  if (built.error) throw new Error(built.error)
  await requestNotificationPermission()
  const registration = await registerServiceWorker()

  if (!simulatePush) {
    await registration.showNotification(built.title, built.options)
    return { ok: true, requestId: 'direct', shownAt: Date.now() }
  }

  return postToServiceWorker(registration, {
    type: 'DEVTOOLS_PUSH',
    payload: built.payload,
  })
}

/** Notificación creada desde la página (sin service worker). */
export async function showPageNotification(draft: NotificationDraft): Promise<Notification> {
  const built = buildNotification(draft)
  if (built.error) throw new Error(built.error)
  await requestNotificationPermission()
  return new Notification(built.title, built.options)
}

export async function closeAllNotifications(): Promise<number> {
  if (!('serviceWorker' in navigator)) return 0
  const registration = await navigator.serviceWorker.getRegistration('/')
  if (!registration) return 0
  const notifications = await registration.getNotifications()
  notifications.forEach((notification) => notification.close())
  return notifications.length
}

// ═══════════════════════════════════════════════════════════════
// 🔔 Suscripción push (VAPID)
// ═══════════════════════════════════════════════════════════════

export async function getPushSubscription(): Promise<PushSubscriptionJSON | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null
  const registration = await navigator.serviceWorker.getRegistration('/')
  const subscription = await registration?.pushManager.getSubscription()
  return subscription ? subscription.toJSON() : null
}

export const configuredVapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim() ?? ''

export async function subscribeToPush(
  vapidPublicKey: string,
  { replace = false }: { replace?: boolean } = {},
): Promise<PushSubscriptionJSON> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Este navegador no soporta Push API.')
  }
  if (!vapidPublicKey.trim()) {
    throw new Error('Escribe o genera una clave pública VAPID para suscribirte.')
  }
  const applicationServerKey = decodeVapidPublicKey(vapidPublicKey)
  if (await requestNotificationPermission() !== 'granted') {
    throw new Error('Permite las notificaciones para activar este dispositivo.')
  }
  const registration = await registerServiceWorker()
  const existing = await registration.pushManager.getSubscription()
  if (existing) {
    const currentKey = existing.options.applicationServerKey
    if (currentKey && encodeBase64Url(new Uint8Array(currentKey)) === encodeBase64Url(applicationServerKey)) {
      return existing.toJSON()
    }
    if (!replace) {
      throw new Error('Ya existe una suscripción con otra clave VAPID. Cancélala antes de cambiar de clave.')
    }
    if (!await existing.unsubscribe()) {
      throw new Error('No se pudo reemplazar la suscripción anterior.')
    }
  }

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  })
  return subscription.toJSON()
}

export async function unsubscribeFromPush(): Promise<boolean> {
  if (!('serviceWorker' in navigator)) return false
  const registration = await navigator.serviceWorker.getRegistration('/')
  const subscription = await registration?.pushManager.getSubscription()
  if (!subscription) return false
  return subscription.unsubscribe()
}

/**
 * Genera un par VAPID de prueba en el navegador. La clave privada solo se
 * muestra una vez: cópiala a tu servidor de pruebas (nunca la publiques).
 */
export async function generateVapidKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  if (!window.isSecureContext || !crypto.subtle) {
    throw new Error('La generación de claves VAPID requiere un contexto seguro (HTTPS o localhost).')
  }
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  if (!publicJwk.x || !publicJwk.y || !privateJwk.d) {
    throw new Error('No se pudo exportar el par de claves VAPID.')
  }
  const x = decodeBase64Url(publicJwk.x)
  const y = decodeBase64Url(publicJwk.y)
  const raw = new Uint8Array(65)
  raw[0] = 0x04
  raw.set(x, 1)
  raw.set(y, 33)
  return {
    publicKey: encodeBase64Url(raw),
    privateKey: privateJwk.d,
  }
}

export function decodeVapidPublicKey(value: string): Uint8Array<ArrayBuffer> {
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = decodeBase64Url(value.trim())
  } catch {
    throw new Error('La clave pública VAPID no es base64url válido.')
  }
  if (bytes.length !== 65 || bytes[0] !== 0x04) {
    throw new Error(
      'La clave pública VAPID debe ser un punto P-256 sin comprimir (65 bytes). Genera una nueva o revísala.'
    )
  }
  return bytes
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index)
  }
  return bytes
}

function encodeBase64Url(value: Uint8Array): string {
  let binary = ''
  value.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
