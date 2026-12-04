import { useEffect, useState } from 'react'
import { Switch, Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { focusOutline } from '@/constants/ui'
import { useData, type NotificationPreferences } from '@/hooks/useData'
import { configuredVapidKey, getWebPushEnvironment } from '@/utils/webPush'

const preferences = [
  { key: 'web_push_payment_reminders', title: 'Recordatorios de pago', description: 'El día anterior y el día de pago a las 9:00 a. m.' },
  { key: 'web_push_card_recommendation', title: 'Cambio de tarjeta recomendada', description: 'A las 10:00 a. m. si cambia la recomendación.' },
] as const

export function NotificationSettings() {
  const data = useData()
  const { getNotificationSettings } = data
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof getNotificationSettings>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const environment = getWebPushEnvironment()
  const supported = environment.notifications && environment.push && environment.serviceWorker && environment.secureContext
  const registered = settings?.registered ?? false

  useEffect(() => {
    let active = true
    if (configuredVapidKey) {
      void getNotificationSettings().then(
        (result) => { if (active) setSettings(result) },
        (failure: Error) => { if (active) setError(failure.message) },
      )
    }
    return () => { active = false }
  }, [getNotificationSettings])

  const change = async (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await action()
      setSettings(await getNotificationSettings())
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo actualizar la configuración.')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (key: keyof NotificationPreferences, enabled: boolean) => {
    void change(() => data.setNotificationPreference(key, enabled))
  }

  return (
    <YStack gap="$sm">
      <Text fontSize={16} fontWeight="800" color="$text">Notificaciones</Text>
      <Card gap="$md">
        <YStack gap="$xs">
          <Text fontSize={14} fontWeight="700" color="$text">Este dispositivo</Text>
          <Text fontSize={13} color="$textSecondary">
            {!configuredVapidKey
              ? 'El envío push aún no está configurado en este entorno.'
              : !supported
                ? 'Este navegador no puede recibir avisos aquí. En iPhone o iPad, abre la app desde la pantalla de inicio.'
                : environment.permission === 'denied'
                  ? 'Las notificaciones están bloqueadas en los ajustes del navegador.'
                  : registered ? 'Notificaciones activadas en este dispositivo.' : 'Activa este dispositivo para recibir avisos.'}
          </Text>
          {Boolean(configuredVapidKey) && supported && (
            <XStack>
              <Button
                size="sm"
                variant="secondary"
                title={registered ? 'Desactivar este dispositivo' : 'Activar este dispositivo'}
                disabled={busy || !settings || (!registered && environment.permission === 'denied')}
                onPress={() => void change(registered ? data.disableNotifications : data.enableNotifications)}
              />
            </XStack>
          )}
        </YStack>
        <YStack gap="$sm">
          <Text fontSize={13} color="$textSecondary">Los horarios usan la zona horaria del espacio. Las preferencias se aplican a todos tus dispositivos.</Text>
          {preferences.map(({ key, title, description }) => (
            <XStack key={key} gap="$sm" alignItems="center" justifyContent="space-between">
              <YStack flex={1} gap="$xs">
                <Text fontSize={14} fontWeight="700" color="$text">{title}</Text>
                <Text fontSize={12} color="$textSecondary">{description}</Text>
              </YStack>
              <Switch
                unstyled
                width="$11"
                height="$6.5"
                minHeight="$6.5"
                padding={2}
                borderRadius="$full"
                backgroundColor={settings?.preferences[key] ? '$primary' : '$borderStrong'}
                borderColor={settings?.preferences[key] ? '$primary' : '$borderStrong'}
                borderWidth={1}
                focusVisibleStyle={focusOutline}
                flexShrink={0}
                opacity={busy || !settings ? 0.5 : 1}
                aria-label={title}
                checked={settings?.preferences[key] ?? false}
                disabled={busy || !settings}
                onCheckedChange={(enabled) => toggle(key, enabled)}>
                <Switch.Thumb
                  unstyled
                  width="$5"
                  height="$5"
                  borderRadius="$full"
                  backgroundColor="$white"
                  style={{ transition: 'transform 160ms ease' }}
                />
              </Switch>
            </XStack>
          ))}
        </YStack>
        {error ? <Text role="alert" fontSize={13} color="$expense">{error}</Text> : null}
      </Card>
    </YStack>
  )
}
