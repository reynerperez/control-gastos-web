import { palette, translucent } from '@/constants/webTheme'
import { useEffect, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { AppIcon } from '@/components/ui/Icon'
import { useData } from '@/hooks/useData'
import { configuredVapidKey, getWebPushEnvironment } from '@/utils/webPush'

const DISMISS_KEY = 'control-gastos:notification-prompt-dismissed-at'
const DISMISS_DURATION = 30 * 24 * 60 * 60 * 1000

export function NotificationPrompt() {
  const data = useData()
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof data.getNotificationSettings>> | null>(null)
  const [dismissed, setDismissed] = useState(() => isDismissed())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const environment = getWebPushEnvironment()
  const available = Boolean(configuredVapidKey)
    && environment.notifications
    && environment.serviceWorker
    && environment.push
    && environment.secureContext
    && environment.permission !== 'denied'

  useEffect(() => {
    if (!available || dismissed) return
    let active = true
    void data.getNotificationSettings().then(
      (result) => { if (active) setSettings(result) },
      () => { if (active) setSettings(null) },
    )
    return () => { active = false }
  }, [available, data.getNotificationSettings, dismissed])

  if (!available || !settings || settings.registered || dismissed) return null

  const activate = async () => {
    setBusy(true)
    setError('')
    try {
      await data.enableNotifications()
      setSettings(await data.getNotificationSettings())
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudieron activar las notificaciones.')
    } finally {
      setBusy(false)
    }
  }

  const dismiss = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()))
    } catch {
      // Si el navegador bloquea localStorage, al menos se oculta durante esta sesión.
    }
  }

  return (
    <Card
      gap="$md"
      borderColor={translucent(palette.primary, 20)}
      backgroundColor={translucent(palette.primary, 3)}
      role="region"
      aria-label="Activar notificaciones">
      <XStack alignItems="center" gap="$md" flexWrap="wrap">
        <YStack
          width={40}
          height={40}
          borderRadius="$full"
          alignItems="center"
          justifyContent="center"
          backgroundColor={translucent(palette.primary, 10)}>
          <AppIcon name="notifications-outline" size={20} color={palette.primary} />
        </YStack>
        <YStack flex={1} minWidth={200} gap="$xs">
          <Text fontSize={15} fontWeight="700" color="$text">Recibe avisos a tiempo</Text>
          <Text fontSize={13} color="$textSecondary">
            Activa notificaciones para recordar tus pagos y cambios de tarjeta recomendada.
          </Text>
        </YStack>
        <XStack gap="$sm" alignItems="center" marginLeft="auto">
          <Button title="Ahora no" variant="ghost" size="sm" onPress={dismiss} />
          <Button title="Activar avisos" size="sm" loading={busy} onPress={() => void activate()} />
        </XStack>
      </XStack>
      {error ? <Text role="alert" fontSize={12} color="$expense">{error}</Text> : null}
    </Card>
  )
}

function isDismissed() {
  if (typeof window === 'undefined') return false
  try {
    const dismissedAt = Number(window.localStorage.getItem(DISMISS_KEY))
    return dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_DURATION
  } catch {
    return false
  }
}
