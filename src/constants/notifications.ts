/**
 * constants/notifications.ts — tipos, valores iniciales y presets del
 * playground de notificaciones web push (Ajustes → DevTools).
 *
 * Los tipos extienden `NotificationOptions` porque lib.dom todavía no declara
 * parámetros que los navegadores sí aceptan (`actions`, `image`, `vibrate`,
 * `renotify`, `timestamp`).
 */

export type NotificationDirectionOption = 'auto' | 'ltr' | 'rtl'

export type NotificationActionDraft = {
  enabled: boolean
  action: string
  title: string
  icon: string
}

export type NotificationDraft = {
  title: string
  body: string
  icon: string
  badge: string
  image: string
  dir: NotificationDirectionOption
  lang: string
  tag: string
  renotify: boolean
  requireInteraction: boolean
  silent: boolean
  vibrate: string
  timestampEnabled: boolean
  /** Valor de un input `datetime-local` (hora local, sin zona) */
  timestamp: string
  /** Objeto JSON que viaja en `data` */
  data: string
  actions: NotificationActionDraft[]
}

/** Opciones que aceptan los navegadores aunque no estén en lib.dom. */
export type WebPushNotificationOptions = NotificationOptions & {
  image?: string
  vibrate?: number[]
  renotify?: boolean
  timestamp?: number
  actions?: { action: string; title: string; icon?: string }[]
}

export type NotificationPreset = {
  key: string
  label: string
  description: string
  draft: Partial<NotificationDraft>
}

/** Fecha local en formato `YYYY-MM-DDTHH:mm` (input datetime-local). */
export function toDateTimeLocalValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export function createDefaultNotificationDraft(): NotificationDraft {
  return {
    title: 'Control de Gastos',
    body: 'Esta es una notificación de prueba desde DevTools.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    image: '',
    dir: 'auto',
    lang: 'es-MX',
    tag: '',
    renotify: false,
    requireInteraction: false,
    silent: false,
    vibrate: '',
    timestampEnabled: false,
    timestamp: toDateTimeLocalValue(new Date()),
    data: '{\n  "origen": "devtools"\n}',
    actions: [
      { enabled: false, action: 'ver', title: 'Ver detalle', icon: '' },
      { enabled: false, action: 'posponer', title: 'Posponer', icon: '' },
    ],
  }
}

/** Atajos para iconos, badge e imagen. Todos son recursos propios de la PWA. */
export const NOTIFICATION_IMAGE_PRESETS = [
  { label: 'Icono 192', value: '/icon-192.png' },
  { label: 'Icono 512', value: '/icon-512.png' },
  { label: 'Apple touch', value: '/apple-touch-icon.png' },
] as const

/**
 * Presets con casos reales de la app. Sirven para probar rápido cómo se ve una
 * notificación con acciones, persistencia y datos de navegación.
 */
export const NOTIFICATION_PRESETS: NotificationPreset[] = [
  {
    key: 'pago',
    label: 'Pago próximo',
    description: 'Recordatorio con dos acciones y notificación persistente',
    draft: {
      title: 'Pago próximo',
      body: 'Tu tarjeta BBVA vence mañana. Revisa el monto para evitar cargos por mora.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'pago-programado',
      renotify: true,
      requireInteraction: true,
      data: '{\n  "url": "/compromisos",\n  "origen": "devtools"\n}',
      actions: [
        { enabled: true, action: 'ver-pago', title: 'Ver pago', icon: '' },
        { enabled: true, action: 'posponer', title: 'Posponer', icon: '' },
      ],
    },
  },
  {
    key: 'presupuesto',
    label: 'Presupuesto excedido',
    description: 'Aviso con vibración para gastos por encima del límite',
    draft: {
      title: 'Presupuesto excedido',
      body: 'Superaste el presupuesto de Comida por $320 este mes.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'presupuesto-comida',
      vibrate: '200, 100, 200',
      data: '{\n  "url": "/presupuestos",\n  "origen": "devtools"\n}',
    },
  },
  {
    key: 'compartido',
    label: 'Espacio compartido',
    description: 'Aviso de un gasto agregado por otro miembro',
    draft: {
      title: 'Nuevo gasto compartido',
      body: 'Ana agregó un gasto de $450 en Súper en el espacio compartido.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'espacio-compartido',
      data: '{\n  "url": "/movimientos",\n  "origen": "devtools"\n}',
      actions: [
        { enabled: true, action: 'ver-movimiento', title: 'Ver movimiento', icon: '' },
        { enabled: false, action: 'ignorar', title: 'Ignorar', icon: '' },
      ],
    },
  },
  {
    key: 'simple',
    label: 'Recordatorio simple',
    description: 'Título y cuerpo, sin acciones ni persistencia',
    draft: {
      title: 'Recordatorio',
      body: 'No olvides registrar tus gastos del día.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: '',
      renotify: false,
      requireInteraction: false,
      silent: false,
      vibrate: '',
      data: '{\n  "origen": "devtools"\n}',
      actions: [
        { enabled: false, action: 'ver', title: 'Ver detalle', icon: '' },
        { enabled: false, action: 'posponer', title: 'Posponer', icon: '' },
      ],
    },
  },
]
