import { useEffect, useId, useState } from 'react'
import { Switch, Text, XStack, YStack } from 'tamagui'

import { Card } from '@/components/ui/Card'
import { focusOutline } from '@/constants/ui'
import { useData } from '@/hooks/useData'
import { configuredVapidKey, getWebPushEnvironment } from '@/utils/webPush'

const preferences = [
  { key: 'web_push_payment_reminders', title: 'Recordatorios de corte y pago' },
  { key: 'web_push_card_recommendation', title: 'Cambio de tarjeta recomendada' },
] as const

export function NotificationSettings() {
  const data = useData()
  const { getNotificationSettings } = data
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof getNotificationSettings>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const availabilityId = useId()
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

  const unavailable = !configuredVapidKey || !supported
  const blocked = environment.permission === 'denied'
  const availabilityMessage = unavailable
    ? 'Notificaciones no disponibles aquí.'
    : blocked ? 'Permite las notificaciones en los ajustes del navegador.' : null
  const switches = [
    {
      title: 'En este dispositivo',
      label: 'Notificaciones en este dispositivo',
      checked: registered,
      disabled: busy || !settings || unavailable || blocked,
      onCheckedChange: (enabled: boolean) => void change(enabled ? data.enableNotifications : data.disableNotifications),
    },
    ...preferences.map(({ key, title }) => ({
      title,
      label: title,
      checked: settings?.preferences[key] ?? false,
      disabled: busy || !registered || unavailable || blocked,
      onCheckedChange: (enabled: boolean) => void change(() => data.setNotificationPreference(key, enabled)),
    })),
  ]

  return (
    <YStack gap="$sm">
      <Text fontSize={16} fontWeight="800" color="$text">Notificaciones</Text>
      <Card gap="$sm">
        {switches.map(({ title, label, checked, disabled, onCheckedChange }, index) => {
          const primary = index === 0

          return (
            <YStack
              key={label}
              gap="$xs"
              paddingBottom={primary ? '$md' : undefined}
              borderBottomWidth={primary ? 1 : 0}
              borderBottomColor="$border">
              <XStack gap="$sm" alignItems="center" justifyContent="space-between" opacity={!primary && disabled ? 0.5 : 1}>
                <Text flex={1} fontSize={primary ? 16 : 14} fontWeight={primary ? '800' : '700'} color="$text">
                  {title}
                </Text>
                <Switch
                  unstyled
                  width="$11"
                  height="$6.5"
                  minHeight="$6.5"
                  padding={2}
                  borderRadius="$full"
                  backgroundColor={checked ? '$primary' : '$borderStrong'}
                  borderColor={checked ? '$primary' : '$borderStrong'}
                  borderWidth={1}
                  focusVisibleStyle={focusOutline}
                  flexShrink={0}
                  opacity={primary && disabled ? 0.5 : 1}
                  aria-label={label}
                  aria-describedby={primary && availabilityMessage ? availabilityId : undefined}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={onCheckedChange}>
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
              {primary && availabilityMessage ? (
                <Text id={availabilityId} fontSize={13} color="$textSecondary">{availabilityMessage}</Text>
              ) : null}
            </YStack>
          )
        })}
        {error ? <Text role="alert" fontSize={13} color="$expense">{error}</Text> : null}
      </Card>
    </YStack>
  )
}
