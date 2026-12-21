import { palette } from '@/constants/webTheme'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScrollView, Switch, Text, XStack, YStack } from 'tamagui'

import { BackLink } from '@/components/ui/BackLink'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import {
  FormError,
  FormSection,
  MultilineInput,
  SectionLabel,
  TextInput,
} from '@/components/ui/Field'
import { AppIcon } from '@/components/ui/Icon'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import {
  createDefaultNotificationDraft,
  NOTIFICATION_IMAGE_PRESETS,
  NOTIFICATION_PRESETS,
  toDateTimeLocalValue,
  type NotificationActionDraft,
  type NotificationDraft,
  type NotificationPreset,
} from '@/constants/notifications'
import { useData } from '@/hooks/useData'
import { CSS_TRANSITION, focusOutline } from '@/constants/ui'
import {
  buildPushPayload,
  closeAllNotifications,
  generateVapidKeyPair,
  getPushSubscription,
  getServiceWorkerRegistration,
  getWebPushEnvironment,
  registerServiceWorker,
  requestNotificationPermission,
  showPageNotification,
  showServiceWorkerNotification,
  subscribeToPush,
  unsubscribeFromPush,
  type NotificationPermissionState,
  type WebPushEnvironment,
} from '@/utils/webPush'

const DRAFT_STORAGE_KEY = 'control-gastos:devtools:notification-draft'
const VAPID_STORAGE_KEY = 'control-gastos:devtools:vapid-public-key'

type DeliveryMode = 'service-worker' | 'page'
type ServiceWorkerRoute = 'push' | 'direct'
type BusyAction =
  | 'permission'
  | 'register'
  | 'show'
  | 'household-test'
  | 'close'
  | 'subscribe'
  | 'unsubscribe'
  | 'vapid'
  | null
type Feedback = { kind: 'success' | 'error' | 'info'; message: string } | null
type LogLevel = 'info' | 'success' | 'error' | 'event'
type LogEntry = { id: number; at: number; level: LogLevel; message: string }

const DIRECTION_OPTIONS = [
  { key: 'auto', label: 'Auto' },
  { key: 'ltr', label: 'LTR' },
  { key: 'rtl', label: 'RTL' },
] as const

const DELIVERY_OPTIONS = [
  { key: 'service-worker', label: 'Service worker' },
  { key: 'page', label: 'Página' },
] as const

const ROUTE_OPTIONS = [
  { key: 'push', label: 'Simular push' },
  { key: 'direct', label: 'showNotification' },
] as const

const timeFormatter = new Intl.DateTimeFormat('es-MX', { timeStyle: 'medium' })

/**
 * DevTools — playground de notificaciones web push.
 *
 * Permite probar permisos, el service worker y todos los parámetros de
 * `NotificationOptions` (título, cuerpo, iconos, tag, acciones, vibración,
 * timestamp, datos…). También administra la suscripción PushManager y muestra
 * el log de eventos que emite el service worker.
 */
export default function DevToolsScreen() {
  const navigate = useNavigate()
  const { household, sendHouseholdPushTest } = useData()
  const [draft, setDraft] = useState<NotificationDraft>(loadDraft)
  const [environment, setEnvironment] = useState<WebPushEnvironment>(getWebPushEnvironment)
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null)
  const [subscription, setSubscription] = useState<PushSubscriptionJSON | null>(null)
  const [vapidKey, setVapidKey] = useState(getInitialVapidKey)
  const [generatedPrivateKey, setGeneratedPrivateKey] = useState<string | null>(null)
  const [busy, setBusy] = useState<BusyAction>(null)
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('service-worker')
  const [serviceWorkerRoute, setServiceWorkerRoute] = useState<ServiceWorkerRoute>('push')
  const nextLogId = useRef(1)

  const appendLog = useCallback((level: LogLevel, message: string) => {
    setLog((entries) => [
      { id: nextLogId.current++, at: Date.now(), level, message },
      ...entries,
    ].slice(0, 50))
  }, [])

  const refreshStatus = useCallback(async () => {
    const nextEnvironment = getWebPushEnvironment()
    setEnvironment(nextEnvironment)
    if (!nextEnvironment.serviceWorker) {
      setRegistration(null)
      setSubscription(null)
      return
    }
    try {
      setRegistration(await getServiceWorkerRegistration())
      setSubscription(await getPushSubscription())
    } catch (error) {
      appendLog(
        'error',
        error instanceof Error ? error.message : 'No se pudo consultar el estado del service worker.'
      )
    }
  }, [appendLog])

  // Persistencia local: el playground conserva la última configuración.
  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
    } catch {
      // localStorage puede estar lleno o bloqueado; no afecta la prueba.
    }
  }, [draft])

  useEffect(() => {
    try {
      if (vapidKey.trim()) window.localStorage.setItem(VAPID_STORAGE_KEY, vapidKey.trim())
      else window.localStorage.removeItem(VAPID_STORAGE_KEY)
    } catch {
      // ignora almacenamiento bloqueado
    }
  }, [vapidKey])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string
        event?: string
        title?: string
        action?: string
        count?: number
        message?: string
        data?: unknown
      }
      if (!data || data.type !== 'WEB_PUSH_EVENT') return
      if (data.event === 'push') {
        appendLog('event', `Push recibido por el service worker: “${data.title ?? 'sin título'}”.`)
      } else if (data.event === 'push-simulado') {
        appendLog('event', `Push simulado entregado: “${data.title ?? 'sin título'}”.`)
      } else if (data.event === 'click') {
        appendLog(
          'event',
          `Clic en la notificación “${data.title ?? 'sin título'}”${data.action ? ` (acción ${data.action})` : ''}.`
        )
      } else if (data.event === 'close') {
        appendLog('event', `Notificación cerrada: “${data.title ?? 'sin título'}”.`)
      } else if (data.event === 'close-all') {
        appendLog('event', `Se cerraron ${data.count ?? 0} notificaciones.`)
      } else if (data.event === 'error') {
        appendLog('error', data.message ?? 'El service worker reportó un error.')
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [appendLog])

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshStatus()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [refreshStatus])

  const built = useMemo(() => buildPushPayload(draft), [draft])
  const preview = useMemo(
    () => JSON.stringify({ title: built.title, ...built.options }, null, 2),
    [built]
  )

  const patchDraft = useCallback((patch: Partial<NotificationDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
  }, [])

  const patchAction = useCallback((index: number, patch: Partial<NotificationActionDraft>) => {
    setDraft((current) => ({
      ...current,
      actions: current.actions.map((action, actionIndex) =>
        actionIndex === index ? { ...action, ...patch } : action
      ),
    }))
  }, [])

  const applyPreset = (preset: NotificationPreset) => {
    const base = createDefaultNotificationDraft()
    const next: NotificationDraft = {
      ...base,
      ...preset.draft,
      actions: (preset.draft.actions ?? base.actions).map((action) => ({ ...action })),
    }
    setDraft(next)
    appendLog('info', `Preset aplicado: ${preset.label}.`)
  }

  const resetDraft = () => {
    setDraft(createDefaultNotificationDraft())
    setFeedback({ kind: 'info', message: 'Formulario restablecido con los valores iniciales.' })
  }

  const copyValue = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setFeedback({ kind: 'success', message })
      appendLog('success', message)
    } catch {
      const error = 'No se pudo copiar al portapapeles. Selecciona el texto manualmente.'
      setFeedback({ kind: 'error', message: error })
      appendLog('error', error)
    }
  }

  const handlePermission = async () => {
    setFeedback(null)
    setBusy('permission')
    try {
      const permission = await requestNotificationPermission()
      await refreshStatus()
      if (permission === 'granted') {
        setFeedback({ kind: 'success', message: 'Permiso de notificaciones concedido.' })
        appendLog('success', 'Permiso de notificaciones concedido.')
      } else {
        setFeedback({
          kind: 'info',
          message: 'No se concedió el permiso. Puedes volver a intentarlo desde el navegador.',
        })
        appendLog('info', `Permiso de notificaciones: ${permission}.`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo pedir el permiso.'
      setFeedback({ kind: 'error', message })
      appendLog('error', message)
      await refreshStatus()
    } finally {
      setBusy(null)
    }
  }

  const handleRegisterServiceWorker = async () => {
    setFeedback(null)
    setBusy('register')
    try {
      await registerServiceWorker()
      await refreshStatus()
      setFeedback({ kind: 'success', message: 'Service worker activo y listo para notificaciones.' })
      appendLog('success', 'Service worker registrado y activo.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo registrar el service worker.'
      setFeedback({ kind: 'error', message })
      appendLog('error', message)
    } finally {
      setBusy(null)
    }
  }

  const handleShow = async () => {
    setFeedback(null)
    if (built.error) {
      setFeedback({ kind: 'error', message: built.error })
      return
    }
    setBusy('show')
    try {
      if (deliveryMode === 'page') {
        await showPageNotification(draft)
        appendLog('success', `Notificación creada desde la página: “${built.title}”.`)
        setFeedback({
          kind: 'success',
          message: 'Notificación creada desde la página. No persiste al cerrar la pestaña.',
        })
      } else {
        await showServiceWorkerNotification(draft, serviceWorkerRoute === 'push')
        appendLog(
          'success',
          `Notificación mostrada por el service worker (${serviceWorkerRoute === 'push' ? 'push simulado' : 'showNotification'}): “${built.title}”.`
        )
        setFeedback({
          kind: 'success',
          message:
            serviceWorkerRoute === 'push'
              ? 'Push simulado entregado al service worker.'
              : 'Notificación mostrada directamente por el service worker.',
        })
        await refreshStatus()
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo mostrar la notificación.'
      setFeedback({ kind: 'error', message })
      appendLog('error', message)
    } finally {
      setBusy(null)
    }
  }

  const handleHouseholdTest = async () => {
    if (!household || !window.confirm('¿Enviar una notificación de prueba a todos los dispositivos suscritos de este espacio?')) return
    setBusy('household-test')
    setFeedback(null)
    try {
      const { accepted, expired, failed } = await sendHouseholdPushTest(household.id)
      const message = accepted + expired + failed === 0
        ? 'El espacio todavía no tiene dispositivos suscritos desde Ajustes.'
        : `Aceptados por el servicio push: ${accepted}. Caducados: ${expired}. Con error: ${failed}.`
      const kind = failed ? 'error' : accepted ? 'success' : 'info'
      setFeedback({ kind, message })
      appendLog(kind, message)
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'No se pudo enviar la prueba.'
      setFeedback({ kind: 'error', message })
      appendLog('error', message)
    } finally {
      setBusy(null)
    }
  }

  const handleCloseAll = async () => {
    setFeedback(null)
    setBusy('close')
    try {
      const closed = await closeAllNotifications()
      appendLog('info', closed > 0 ? `Se cerraron ${closed} notificaciones.` : 'No había notificaciones abiertas.')
      setFeedback({
        kind: 'success',
        message: closed > 0 ? `Se cerraron ${closed} notificaciones.` : 'No había notificaciones abiertas.',
      })
      await refreshStatus()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudieron cerrar las notificaciones.'
      setFeedback({ kind: 'error', message })
      appendLog('error', message)
    } finally {
      setBusy(null)
    }
  }

  const handleSubscribe = async () => {
    setFeedback(null)
    setBusy('subscribe')
    try {
      const nextSubscription = await subscribeToPush(vapidKey)
      setSubscription(nextSubscription)
      let host = 'sin endpoint'
      if (nextSubscription.endpoint) {
        try {
          host = new URL(nextSubscription.endpoint).host
        } catch {
          host = 'endpoint inválido'
        }
      }
      appendLog('success', `Suscripción push lista (${host}).`)
      setFeedback({ kind: 'success', message: `Suscripción push lista (${host}).` })
      await refreshStatus()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo crear la suscripción push.'
      setFeedback({ kind: 'error', message })
      appendLog('error', message)
      await refreshStatus()
    } finally {
      setBusy(null)
    }
  }

  const handleUnsubscribe = async () => {
    setFeedback(null)
    setBusy('unsubscribe')
    try {
      const removed = await unsubscribeFromPush()
      setSubscription(null)
      const message = removed ? 'Suscripción push eliminada.' : 'No había una suscripción push activa.'
      appendLog('info', message)
      setFeedback({ kind: 'success', message })
      await refreshStatus()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo eliminar la suscripción.'
      setFeedback({ kind: 'error', message })
      appendLog('error', message)
    } finally {
      setBusy(null)
    }
  }

  const handleGenerateVapid = async () => {
    setFeedback(null)
    if (vapidKey.trim() && !window.confirm('¿Reemplazar la clave pública VAPID actual por una nueva de prueba?')) {
      return
    }
    setBusy('vapid')
    try {
      const pair = await generateVapidKeyPair()
      setVapidKey(pair.publicKey)
      setGeneratedPrivateKey(pair.privateKey)
      appendLog('success', 'Par VAPID de prueba generado. Guarda la clave privada en tu servidor.')
      setFeedback({
        kind: 'info',
        message: 'Par VAPID generado. La clave privada solo se muestra una vez.',
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo generar la clave VAPID.'
      setFeedback({ kind: 'error', message })
      appendLog('error', message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <YStack gap="$lg">
      <BackLink onPress={() => navigate('/ajustes')} />

      <Card gap="$md">
        <XStack alignItems="center" gap="$md">
          <YStack
            width={46}
            height={46}
            borderRadius="$full"
            alignItems="center"
            justifyContent="center"
            backgroundColor={palette.primaryLight}>
            <AppIcon name="notifications-outline" size={23} color={palette.primary} />
          </YStack>
          <YStack flex={1} minWidth={0} gap={2}>
            <Text fontSize={17} fontWeight="800" color="$text">
              Playground de notificaciones web push
            </Text>
            <Text fontSize={13} color="$tabIconDefault" lineHeight={18}>
              Prueba permisos, service worker, todos los parámetros de NotificationOptions y la
              suscripción push.
            </Text>
          </YStack>
        </XStack>
        <Text fontSize={12} color="$tabIconDefault" lineHeight={18}>
          Herramienta de desarrollo. Las notificaciones simuladas recorren el mismo manejador
          `push` que usaría un servidor real, pero no envían tráfico a ningún servicio push.
        </Text>
      </Card>

      {feedback ? <FeedbackBanner feedback={feedback} /> : null}

      <StatusCard
        environment={environment}
        registration={registration}
        subscription={subscription}
        busy={busy}
        onRequestPermission={() => void handlePermission()}
        onRegisterServiceWorker={() => void handleRegisterServiceWorker()}
        onRefresh={() => void refreshStatus()}
      />

      <ComposerCard
        draft={draft}
        error={built.error}
        preview={preview}
        onPatch={patchDraft}
        onActionPatch={patchAction}
        onApplyPreset={applyPreset}
        onReset={resetDraft}
        onCopyPreview={() => void copyValue(preview, 'Payload copiado al portapapeles.')}
      />

      <DeliveryCard
        mode={deliveryMode}
        route={serviceWorkerRoute}
        onModeChange={setDeliveryMode}
        onRouteChange={setServiceWorkerRoute}
        busy={busy}
        hasError={Boolean(built.error)}
        onShow={() => void handleShow()}
        onCloseAll={() => void handleCloseAll()}
      />

      <Card gap="$sm">
        <Text fontSize={16} fontWeight="800" color="$text">Envío real al espacio</Text>
        <Text fontSize={13} color="$textSecondary">
          Envía un aviso de prueba a todos los dispositivos activados desde Ajustes por los miembros de tu espacio.
        </Text>
        <XStack>
          <Button
            title="Enviar prueba a mi espacio"
            variant="secondary"
            disabled={Boolean(busy) || !household}
            onPress={() => void handleHouseholdTest()}
          />
        </XStack>
      </Card>

      <SubscriptionCard
        environment={environment}
        vapidKey={vapidKey}
        onVapidKeyChange={setVapidKey}
        subscription={subscription}
        busy={busy}
        generatedPrivateKey={generatedPrivateKey}
        onSubscribe={() => void handleSubscribe()}
        onUnsubscribe={() => void handleUnsubscribe()}
        onGenerateVapid={() => void handleGenerateVapid()}
        onCopy={copyValue}
      />

      <NotificationLog log={log} onClear={() => setLog([])} />
    </YStack>
  )
}

// ═══════════════════════════════════════════════════════════════
// Estado del entorno
// ═══════════════════════════════════════════════════════════════

function StatusCard({
  environment,
  registration,
  subscription,
  busy,
  onRequestPermission,
  onRegisterServiceWorker,
  onRefresh,
}: {
  environment: WebPushEnvironment
  registration: ServiceWorkerRegistration | null
  subscription: PushSubscriptionJSON | null
  busy: BusyAction
  onRequestPermission: () => void
  onRegisterServiceWorker: () => void
  onRefresh: () => void
}) {
  return (
    <Card gap="$md">
      <XStack alignItems="center" justifyContent="space-between" gap="$md" flexWrap="wrap">
        <YStack gap={2}>
          <Text fontSize={16} fontWeight="800" color="$text">
            Estado del entorno
          </Text>
          <Text fontSize={12} color="$tabIconDefault">
            Requisitos de Web Push y permiso actual
          </Text>
        </YStack>
        <Button title="Actualizar" variant="secondary" size="sm" onPress={onRefresh} />
      </XStack>

      <YStack gap="$sm">
        <StatusRow
          label="Contexto seguro (HTTPS o localhost)"
          value={environment.secureContext ? 'Sí' : 'No'}
          tone={environment.secureContext ? 'ok' : 'error'}
        />
        <StatusRow
          label="API de notificaciones"
          value={environment.notifications ? 'Soportada' : 'No soportada'}
          tone={environment.notifications ? 'ok' : 'error'}
        />
        <StatusRow
          label="Service worker"
          value={environment.serviceWorker ? serviceWorkerLabel(registration) : 'No soportado'}
          tone={registration?.active ? 'ok' : environment.serviceWorker ? 'warn' : 'error'}
        />
        <StatusRow
          label="Push API"
          value={environment.push ? 'Soportada' : 'No soportada'}
          tone={environment.push ? 'ok' : 'error'}
        />
        <StatusRow
          label="Permiso de notificaciones"
          value={permissionLabel(environment.permission)}
          tone={
            environment.permission === 'granted'
              ? 'ok'
              : environment.permission === 'denied' || environment.permission === 'unsupported'
                ? 'error'
                : 'warn'
          }
        />
        <StatusRow
          label="Suscripción push"
          value={!environment.push ? 'No soportada' : subscription ? 'Activa' : 'Sin suscripción'}
          tone={!environment.push ? 'error' : subscription ? 'ok' : 'neutral'}
        />
        <StatusRow
          label="Máximo de acciones"
          value={String(environment.maxActions)}
          tone="neutral"
        />
      </YStack>

      <XStack gap="$sm" flexWrap="wrap">
        <Button
          title="Solicitar permiso"
          size="sm"
          onPress={onRequestPermission}
          loading={busy === 'permission'}
          disabled={!environment.notifications || environment.permission === 'granted' || busy !== null}
        />
        <Button
          title={registration ? 'Volver a registrar SW' : 'Registrar service worker'}
          variant="secondary"
          size="sm"
          onPress={onRegisterServiceWorker}
          loading={busy === 'register'}
          disabled={!environment.serviceWorker || !environment.secureContext || busy !== null}
        />
      </XStack>

      {environment.permission === 'denied' ? (
        <FormError>
          El permiso está bloqueado. En Chrome/Edge ábrelo desde el candado de la barra de
          direcciones; en Safari, Ajustes del sitio → Notificaciones.
        </FormError>
      ) : null}
    </Card>
  )
}

function StatusRow({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone: 'ok' | 'warn' | 'error' | 'neutral'
}) {
  const color =
    tone === 'ok'
      ? '$income'
      : tone === 'warn'
        ? palette.warningText
        : tone === 'error'
          ? '$expense'
          : '$textSecondary'
  return (
    <XStack justifyContent="space-between" alignItems="baseline" gap="$md" flexWrap="wrap">
      <Text fontSize={13} color="$tabIconDefault">
        {label}
      </Text>
      <Text fontSize={13} fontWeight="700" color={color}>
        {value}
      </Text>
    </XStack>
  )
}

function serviceWorkerLabel(registration: ServiceWorkerRegistration | null): string {
  if (!registration) return 'No registrado'
  if (registration.active) return 'Activo'
  if (registration.waiting) return 'Esperando activación'
  if (registration.installing) return 'Instalando'
  return 'Registrado'
}

function permissionLabel(permission: NotificationPermissionState): string {
  if (permission === 'granted') return 'Concedido'
  if (permission === 'denied') return 'Bloqueado'
  if (permission === 'default') return 'Sin decidir'
  return 'No soportado'
}

// ═══════════════════════════════════════════════════════════════
// Composición de la notificación
// ═══════════════════════════════════════════════════════════════

function ComposerCard({
  draft,
  error,
  preview,
  onPatch,
  onActionPatch,
  onApplyPreset,
  onReset,
  onCopyPreview,
}: {
  draft: NotificationDraft
  error: string | null
  preview: string
  onPatch: (patch: Partial<NotificationDraft>) => void
  onActionPatch: (index: number, patch: Partial<NotificationActionDraft>) => void
  onApplyPreset: (preset: NotificationPreset) => void
  onReset: () => void
  onCopyPreview: () => void
}) {
  const maxActions = useMemo(() => getWebPushEnvironment().maxActions, [])
  const visibleActions = draft.actions.slice(0, maxActions)

  return (
    <Card gap="$md">
      <YStack gap={2}>
        <Text fontSize={16} fontWeight="800" color="$text">
          Composición
        </Text>
        <Text fontSize={12} color="$tabIconDefault" lineHeight={18}>
          Todos los parámetros de NotificationOptions. Los campos vacíos se omiten del payload.
        </Text>
      </YStack>

      <YStack gap="$sm">
        <SectionLabel hint="Casos reales de la app">Presets</SectionLabel>
        <XStack gap="$sm" flexWrap="wrap">
          {NOTIFICATION_PRESETS.map((preset) => (
            <Chip key={preset.key} label={preset.label} onPress={() => onApplyPreset(preset)} />
          ))}
          <Chip label="Restablecer" onPress={onReset} ghost />
        </XStack>
        <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
          Aplica un preset y luego ajusta cualquier parámetro a mano. Cada preset describe un
          caso real de la app.
        </Text>
      </YStack>

      <FormSection title="Contenido" description="Título, textos e imágenes visibles" first>
        <FieldGroup label="Título *">
          <TextInput
            value={draft.title}
            onChangeText={(value) => onPatch({ title: value })}
            placeholder="Ej. Pago próximo"
            aria-label="Título de la notificación"
          />
        </FieldGroup>
        <FieldGroup label="Cuerpo">
          <MultilineInput
            value={draft.body}
            onChangeText={(value) => onPatch({ body: value })}
            placeholder="Texto que acompaña al título"
            minHeight={72}
            aria-label="Cuerpo de la notificación"
          />
        </FieldGroup>
        <UrlField
          label="Icono"
          hint="Icono pequeño de la notificación"
          value={draft.icon}
          placeholder="/icon-192.png"
          onChange={(value) => onPatch({ icon: value })}
        />
        <UrlField
          label="Badge"
          hint="Monocromo en Android"
          value={draft.badge}
          placeholder="/icon-192.png"
          onChange={(value) => onPatch({ badge: value })}
        />
        <UrlField
          label="Imagen"
          hint="Imagen grande (según navegador)"
          value={draft.image}
          placeholder="https://…"
          onChange={(value) => onPatch({ image: value })}
        />
      </FormSection>

      <FormSection
        title="Presentación"
        description="Dirección, idioma, agrupación y hora del evento">
        <XStack gap="$md" alignItems="flex-end" flexWrap="wrap">
          <YStack gap="$xs">
            <SectionLabel>Dirección</SectionLabel>
            <SegmentedControl
              label="Dirección del texto"
              options={DIRECTION_OPTIONS}
              value={draft.dir}
              onChange={(dir) => onPatch({ dir })}
            />
          </YStack>
          <YStack flex={1} minWidth={160} gap="$xs">
            <SectionLabel hint="BCP-47">Idioma</SectionLabel>
            <TextInput
              value={draft.lang}
              onChangeText={(value) => onPatch({ lang: value })}
              placeholder="es-MX"
              aria-label="Idioma de la notificación"
            />
          </YStack>
        </XStack>

        <FieldGroup label="Tag" hint="Reemplaza otra notificación con el mismo tag">
          <TextInput
            value={draft.tag}
            onChangeText={(value) => onPatch({ tag: value })}
            placeholder="pago-programado"
            aria-label="Tag de la notificación"
          />
        </FieldGroup>

        <ToggleRow
          label="Incluir timestamp"
          description="Muestra la hora del evento en la notificación"
          checked={draft.timestampEnabled}
          onChange={(timestampEnabled) =>
            onPatch({
              timestampEnabled,
              ...(timestampEnabled ? { timestamp: toDateTimeLocalValue(new Date()) } : {}),
            })
          }
        />
        {draft.timestampEnabled ? (
          <FieldGroup label="Fecha y hora">
            <XStack gap="$sm" alignItems="center" flexWrap="wrap">
              <TextInput
                flex={1}
                minWidth={180}
                type="datetime-local"
                value={draft.timestamp}
                onChangeText={(value) => onPatch({ timestamp: value })}
                aria-label="Timestamp de la notificación"
              />
              <Button
                title="Ahora"
                variant="secondary"
                size="sm"
                onPress={() => onPatch({ timestamp: toDateTimeLocalValue(new Date()) })}
              />
            </XStack>
          </FieldGroup>
        ) : null}
      </FormSection>

      <FormSection
        title="Comportamiento"
        description="Renotify, persistencia, silencio y vibración">
        <ToggleRow
          label="Renotify"
          description="Avisa de nuevo al reemplazar el mismo tag"
          checked={draft.renotify}
          onChange={(renotify) => onPatch({ renotify })}
        />
        <ToggleRow
          label="Require interaction"
          description="La notificación permanece hasta que el usuario interactúa"
          checked={draft.requireInteraction}
          onChange={(requireInteraction) => onPatch({ requireInteraction })}
        />
        <ToggleRow
          label="Silenciosa"
          description="Sin sonido ni vibración"
          checked={draft.silent}
          onChange={(silent) => onPatch({ silent })}
        />
        <FieldGroup label="Vibración" hint="Milisegundos separados por comas">
          <TextInput
            value={draft.vibrate}
            onChangeText={(value) => onPatch({ vibrate: value })}
            placeholder="200, 100, 200"
            aria-label="Patrón de vibración"
          />
        </FieldGroup>
      </FormSection>

      <FormSection
        title="Acciones"
        description={`Máximo ${maxActions} en este navegador. Solo se muestran en notificaciones del service worker.`}>
        {visibleActions.map((action, index) => (
          <YStack
            key={index}
            gap="$sm"
            padding="$md"
            borderRadius="$md"
            borderWidth={1}
            borderColor="$border"
            backgroundColor="$background">
            <ToggleRow
              label={`Acción ${index + 1}`}
              description={action.enabled ? 'Visible en la notificación' : 'Desactivada'}
              checked={action.enabled}
              onChange={(enabled) => onActionPatch(index, { enabled })}
            />
            {action.enabled ? (
              <XStack gap="$sm" flexWrap="wrap">
                <YStack flex={1} minWidth={120} gap="$xs">
                  <SectionLabel>ID</SectionLabel>
                  <TextInput
                    value={action.action}
                    onChangeText={(value) => onActionPatch(index, { action: value })}
                    placeholder="ver-pago"
                    aria-label={`ID de la acción ${index + 1}`}
                  />
                </YStack>
                <YStack flex={1} minWidth={120} gap="$xs">
                  <SectionLabel>Título</SectionLabel>
                  <TextInput
                    value={action.title}
                    onChangeText={(value) => onActionPatch(index, { title: value })}
                    placeholder="Ver pago"
                    aria-label={`Título de la acción ${index + 1}`}
                  />
                </YStack>
                <YStack flex={1} minWidth={150} gap="$xs">
                  <SectionLabel hint="Opcional">Icono</SectionLabel>
                  <TextInput
                    value={action.icon}
                    onChangeText={(value) => onActionPatch(index, { icon: value })}
                    placeholder="/icon-192.png"
                    aria-label={`Icono de la acción ${index + 1}`}
                  />
                </YStack>
              </XStack>
            ) : null}
          </YStack>
        ))}
      </FormSection>

      <FormSection
        title="Datos (data)"
        description="Objeto JSON que recibes en notificationclick y en el service worker">
        <MultilineInput
          value={draft.data}
          onChangeText={(value) => onPatch({ data: value })}
          placeholder={'{\n  "url": "/movimientos"\n}'}
          minHeight={96}
          aria-label="Datos JSON de la notificación"
        />
        <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
          Agrega <Text fontSize={11} fontWeight="700" color="$text">url</Text> para abrir una
          ruta al hacer clic, o <Text fontSize={11} fontWeight="700" color="$text">actionUrls</Text>{' '}
          para una URL por acción.
        </Text>
      </FormSection>

      <YStack gap="$sm">
        <XStack alignItems="center" justifyContent="space-between" gap="$md" flexWrap="wrap">
          <SectionLabel hint="showNotification(title, options)">Vista previa</SectionLabel>
          <Button title="Copiar JSON" variant="secondary" size="sm" onPress={onCopyPreview} />
        </XStack>
        <ScrollView
          maxHeight={280}
          padding="$md"
          borderRadius="$md"
          borderWidth={1}
          borderColor="$border"
          backgroundColor="$background">
          <Text
            fontSize={12}
            lineHeight={18}
            color="$textSecondary"
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}>
            {preview}
          </Text>
        </ScrollView>
      </YStack>

      {error ? <FormError>{error}</FormError> : null}
    </Card>
  )
}

function UrlField({
  label,
  hint,
  value,
  placeholder,
  onChange,
}: {
  label: string
  hint: string
  value: string
  placeholder: string
  onChange: (value: string) => void
}) {
  return (
    <FieldGroup label={label} hint={hint}>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        aria-label={`${label} de la notificación`}
      />
      <XStack gap="$xs" flexWrap="wrap">
        {NOTIFICATION_IMAGE_PRESETS.map((preset) => (
          <Chip key={preset.value} label={preset.label} onPress={() => onChange(preset.value)} small />
        ))}
        {value ? <Chip label="Quitar" onPress={() => onChange('')} small ghost /> : null}
      </XStack>
    </FieldGroup>
  )
}

// ═══════════════════════════════════════════════════════════════
// Entrega
// ═══════════════════════════════════════════════════════════════

function DeliveryCard({
  mode,
  route,
  onModeChange,
  onRouteChange,
  busy,
  hasError,
  onShow,
  onCloseAll,
}: {
  mode: DeliveryMode
  route: ServiceWorkerRoute
  onModeChange: (mode: DeliveryMode) => void
  onRouteChange: (route: ServiceWorkerRoute) => void
  busy: BusyAction
  hasError: boolean
  onShow: () => void
  onCloseAll: () => void
}) {
  return (
    <Card gap="$md">
      <YStack gap={2}>
        <Text fontSize={16} fontWeight="800" color="$text">
          Entrega
        </Text>
        <Text fontSize={12} color="$tabIconDefault">
          Elige desde dónde se crea la notificación
        </Text>
      </YStack>

      <YStack gap="$xs">
        <SectionLabel>Método</SectionLabel>
        <SegmentedControl
          label="Método de entrega"
          options={DELIVERY_OPTIONS}
          value={mode}
          onChange={onModeChange}
        />
      </YStack>

      {mode === 'service-worker' ? (
        <YStack gap="$xs">
          <SectionLabel>Ruta del service worker</SectionLabel>
          <SegmentedControl
            label="Ruta de entrega"
            options={ROUTE_OPTIONS}
            value={route}
            onChange={onRouteChange}
          />
          <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
            {route === 'push'
              ? 'Envía el payload por postMessage al manejador push del service worker: reproduce el flujo real de un servidor.'
              : 'Llama directamente a registration.showNotification(): útil para aislar problemas del service worker.'}
          </Text>
        </YStack>
      ) : (
        <Text fontSize={12} color="$tabIconDefault" lineHeight={18}>
          Usa `new Notification()` desde la página. No requiere service worker, pero no persiste,
          no admite acciones y no se puede probar el clic.
        </Text>
      )}

      <XStack gap="$sm" flexWrap="wrap">
        <Button
          title="Mostrar notificación"
          onPress={onShow}
          loading={busy === 'show'}
          disabled={hasError || busy !== null}
        />
        <Button
          title="Cerrar todas"
          variant="secondary"
          onPress={onCloseAll}
          loading={busy === 'close'}
          disabled={busy !== null}
        />
      </XStack>

      <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
        Si la notificación no aparece, revisa el permiso y el estado del service worker. En iOS
        solo funciona desde la PWA instalada y con permiso concedido manualmente.
      </Text>
    </Card>
  )
}

// ═══════════════════════════════════════════════════════════════
// Suscripción push
// ═══════════════════════════════════════════════════════════════

function SubscriptionCard({
  environment,
  vapidKey,
  onVapidKeyChange,
  subscription,
  busy,
  generatedPrivateKey,
  onSubscribe,
  onUnsubscribe,
  onGenerateVapid,
  onCopy,
}: {
  environment: WebPushEnvironment
  vapidKey: string
  onVapidKeyChange: (value: string) => void
  subscription: PushSubscriptionJSON | null
  busy: BusyAction
  generatedPrivateKey: string | null
  onSubscribe: () => void
  onUnsubscribe: () => void
  onGenerateVapid: () => void
  onCopy: (value: string, message: string) => void
}) {
  const subscriptionJson = subscription ? JSON.stringify(subscription, null, 2) : ''

  return (
    <Card gap="$md">
      <YStack gap={2}>
        <Text fontSize={16} fontWeight="800" color="$text">
          Suscripción push
        </Text>
        <Text fontSize={12} color="$tabIconDefault" lineHeight={18}>
          PushManager + VAPID. Suscribirse es lo que permite que un servidor entregue la
          notificación aunque la app esté cerrada.
        </Text>
      </YStack>

      {!environment.push || !environment.serviceWorker ? (
        <FormError>Este navegador no soporta Push API o service workers.</FormError>
      ) : (
        <>
          <YStack gap="$xs">
            <SectionLabel hint="Base64url">Clave pública VAPID</SectionLabel>
            <XStack gap="$sm" alignItems="center" flexWrap="wrap">
              <TextInput
                flex={1}
                minWidth={200}
                value={vapidKey}
                onChangeText={onVapidKeyChange}
                placeholder="BEl62iUYgU……"
                aria-label="Clave pública VAPID"
                style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: 12,
                }}
              />
              <Button
                title="Generar de prueba"
                variant="secondary"
                size="sm"
                onPress={onGenerateVapid}
                loading={busy === 'vapid'}
                disabled={!environment.secureContext || busy !== null}
              />
            </XStack>
            <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
              Si ya tienes una clave en el servidor, pégala aquí. La clave privada nunca debe
              llegar al navegador en producción.
            </Text>
          </YStack>

          <XStack gap="$sm" flexWrap="wrap">
            <Button
              title={subscription ? 'Volver a suscribir' : 'Suscribir push'}
              onPress={onSubscribe}
              loading={busy === 'subscribe'}
              disabled={busy !== null || !environment.secureContext}
            />
            <Button
              title="Desuscribir"
              variant="secondary"
              onPress={onUnsubscribe}
              loading={busy === 'unsubscribe'}
              disabled={busy !== null || !subscription}
            />
            <Button
              title="Copiar suscripción"
              variant="ghost"
              onPress={() => void onCopy(subscriptionJson, 'Suscripción copiada al portapapeles.')}
              disabled={!subscription}
            />
          </XStack>

          {subscription ? (
            <YStack gap="$sm">
              <StatusRow label="Endpoint" value={hostFromEndpoint(subscription.endpoint)} tone="ok" />
              <ScrollView
                maxHeight={240}
                padding="$md"
                borderRadius="$md"
                borderWidth={1}
                borderColor="$border"
                backgroundColor="$background">
                <Text
                  fontSize={12}
                  lineHeight={18}
                  color="$textSecondary"
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                  }}>
                  {subscriptionJson}
                </Text>
              </ScrollView>
              <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
                Copia este JSON en tu servidor de pruebas. Para una entrega real necesitas firmar
                el request con la clave privada VAPID y cifrar el payload (por ejemplo con la
                librería web-push).
              </Text>
            </YStack>
          ) : (
            <Text fontSize={12} color="$tabIconDefault">
              Aún no hay una suscripción activa. Genera o pega una clave pública VAPID y pulsa
              Suscribir.
            </Text>
          )}

          {generatedPrivateKey ? (
            <YStack
              gap="$sm"
              padding="$md"
              borderRadius="$md"
              borderWidth={1}
              borderColor="$warning"
              backgroundColor="$background">
              <Text fontSize={13} fontWeight="800" color={palette.warningText}>
                Clave privada VAPID de prueba
              </Text>
              <Text
                fontSize={11}
                lineHeight={17}
                color="$textSecondary"
                style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  wordBreak: 'break-all',
                }}>
                {generatedPrivateKey}
              </Text>
              <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
                Solo para tu servidor de pruebas. No la publiques ni la guardes en el repositorio.
              </Text>
              <Button
                title="Copiar clave privada"
                variant="secondary"
                size="sm"
                onPress={() =>
                  void onCopy(generatedPrivateKey, 'Clave privada copiada. Guárdala en un lugar seguro.')
                }
              />
            </YStack>
          ) : null}
        </>
      )}
    </Card>
  )
}

function hostFromEndpoint(endpoint: string | undefined): string {
  if (!endpoint) return 'Sin endpoint'
  try {
    return new URL(endpoint).host
  } catch {
    return 'Endpoint inválido'
  }
}

// ═══════════════════════════════════════════════════════════════
// Log y piezas compartidas
// ═══════════════════════════════════════════════════════════════

function NotificationLog({ log, onClear }: { log: LogEntry[]; onClear: () => void }) {
  return (
    <Card gap="$md">
      <XStack alignItems="center" justifyContent="space-between" gap="$md" flexWrap="wrap">
        <YStack gap={2}>
          <Text fontSize={16} fontWeight="800" color="$text">
            Registro de eventos
          </Text>
          <Text fontSize={12} color="$tabIconDefault">
            Push, clic, cierre y errores del service worker
          </Text>
        </YStack>
        <Button
          title="Limpiar"
          variant="secondary"
          size="sm"
          onPress={onClear}
          disabled={log.length === 0}
        />
      </XStack>

      {log.length === 0 ? (
        <Text fontSize={12} color="$tabIconDefault" lineHeight={18}>
          Todavía no hay eventos. Muestra una notificación y haz clic en ella para verlos aquí.
        </Text>
      ) : (
        <YStack gap="$xs">
          {log.map((entry) => (
            <XStack key={entry.id} gap="$sm" alignItems="baseline">
              <Text
                fontSize={11}
                color="$tabIconDefault"
                style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                {timeFormatter.format(new Date(entry.at))}
              </Text>
              <Text
                flex={1}
                minWidth={0}
                fontSize={12}
                lineHeight={17}
                color={
                  entry.level === 'error'
                    ? '$expense'
                    : entry.level === 'success'
                      ? '$income'
                      : entry.level === 'event'
                        ? '$primary'
                        : '$textSecondary'
                }>
                {entry.message}
              </Text>
            </XStack>
          ))}
        </YStack>
      )}

      <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
        Los eventos se comparten entre todas las pestañas abiertas del sitio. Si una acción
        incluye `url`, el clic abrirá o enfocará esa ruta.
      </Text>
    </Card>
  )
}

function FeedbackBanner({ feedback }: { feedback: NonNullable<Feedback> }) {
  const isError = feedback.kind === 'error'
  const isSuccess = feedback.kind === 'success'
  return (
    <YStack
      role={isError ? 'alert' : 'status'}
      paddingVertical="$sm"
      paddingHorizontal="$md"
      borderRadius="$md"
      borderWidth={1}
      borderColor={isError ? '$expense' : isSuccess ? '$income' : '$primary'}
      backgroundColor={isError ? '$expenseLight' : isSuccess ? '$incomeLight' : '$primaryLight'}>
      <Text
        fontSize={13}
        fontWeight="600"
        lineHeight={18}
        color={isError ? '$expense' : isSuccess ? '$income' : '$primary'}>
        {feedback.message}
      </Text>
    </YStack>
  )
}

function FieldGroup({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <YStack gap="$xs">
      <SectionLabel hint={hint}>{label}</SectionLabel>
      {children}
    </YStack>
  )
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <XStack gap="$md" alignItems="center" paddingVertical="$xs">
      <YStack flex={1} minWidth={0} gap={2}>
        <Text fontSize={14} fontWeight="600" color="$text">
          {label}
        </Text>
        <Text fontSize={11} color="$tabIconDefault" lineHeight={16}>
          {description}
        </Text>
      </YStack>
      <Switch
        unstyled
        width="$11"
        height="$6.5"
        minHeight="$6.5"
        borderRadius="$full"
        checked={checked}
        onCheckedChange={onChange}
        aria-label={label}
        backgroundColor={checked ? '$primary' : '$borderStrong'}
        borderColor={checked ? '$primary' : '$borderStrong'}
        borderWidth={1}
        padding={2}
        flexShrink={0}
        focusVisibleStyle={focusOutline}>
        <Switch.Thumb
          unstyled
          width="$5"
          height="$5"
          borderRadius="$full"
          backgroundColor="$white"
          style={{ transition: 'transform var(--ui-control) ease' }}
        />
      </Switch>
    </XStack>
  )
}

function Chip({
  label,
  onPress,
  small = false,
  ghost = false,
}: {
  label: string
  onPress: () => void
  small?: boolean
  ghost?: boolean
}) {
  return (
    <XStack
      height={small ? 26 : 30}
      paddingHorizontal="$sm"
      alignItems="center"
      justifyContent="center"
      borderRadius="$full"
      borderWidth={1}
      borderColor={ghost ? 'transparent' : '$border'}
      backgroundColor={ghost ? 'transparent' : '$card'}
      cursor="pointer"
      style={{ transition: CSS_TRANSITION }}
      hoverStyle={{ backgroundColor: ghost ? '$surfaceHover' : '$primaryLight' }}
      pressStyle={{ opacity: 0.75 }}
      focusVisibleStyle={focusOutline}
      onPress={onPress}
      onKeyDown={(event) => {
        const key = (event as unknown as { key?: string }).key
        if (key === 'Enter' || key === ' ') {
          event.preventDefault()
          onPress()
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={label}>
      <Text fontSize={small ? 11 : 12} fontWeight="700" color={ghost ? '$tabIconDefault' : '$text'}>
        {label}
      </Text>
    </XStack>
  )
}

// ═══════════════════════════════════════════════════════════════
// Almacenamiento local
// ═══════════════════════════════════════════════════════════════

function loadDraft(): NotificationDraft {
  const fallback = createDefaultNotificationDraft()
  try {
    const stored = window.localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!stored) return fallback
    const parsed = JSON.parse(stored) as Partial<NotificationDraft>
    return {
      ...fallback,
      ...parsed,
      actions:
        Array.isArray(parsed.actions) && parsed.actions.length > 0
          ? parsed.actions.slice(0, 2).map((action) => ({
              enabled: Boolean(action?.enabled),
              action: String(action?.action ?? ''),
              title: String(action?.title ?? ''),
              icon: String(action?.icon ?? ''),
            }))
          : fallback.actions,
    }
  } catch {
    return fallback
  }
}

function getInitialVapidKey(): string {
  const fromEnv = import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim() ?? ''
  try {
    return window.localStorage.getItem(VAPID_STORAGE_KEY) ?? fromEnv
  } catch {
    return fromEnv
  }
}
