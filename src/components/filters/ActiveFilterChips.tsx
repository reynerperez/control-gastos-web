import { getPaymentMethodColor, translucent } from '@/constants/webTheme'
import type { ReactNode } from 'react'
import { Text, XStack } from 'tamagui'

import { BorderedChip } from '@/components/ui/BorderedStack'
import { AppIcon } from '@/components/ui/Icon'
import { CSS_TRANSITION, focusOutline } from '@/constants/ui'
import type { PaymentMethod } from '@/types'
import { getPaymentMethodIcon } from '@/utils/paymentMethod'

export function ActiveFilterChips({ children, onClear }: { children: ReactNode; onClear: () => void }) {
  return (
    <XStack flexWrap="wrap" gap="$sm" alignItems="center">
      {children}
      <Text
        fontSize={12}
        fontWeight="700"
        color="$primary"
        cursor="pointer"
        style={{ transition: CSS_TRANSITION }}
        pressStyle={{ opacity: 0.7 }}
        focusVisibleStyle={focusOutline}
        onPress={onClear}
        onKeyDown={(event) => {
          const key = (event as unknown as { key?: string }).key
          if (key === 'Enter' || key === ' ') {
            event.preventDefault()
            onClear()
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="Limpiar todo">
        Limpiar todo
      </Text>
    </XStack>
  )
}

export function RemovableFilterChip({ label, icon, color, onRemove }: {
  label: string
  icon: string
  color: string
  onRemove: () => void
}) {
  return (
    <BorderedChip
      className="ui-press filter-chip"
      size="sm"
      maxWidth="100%"
      cursor="pointer"
      style={{ transition: CSS_TRANSITION }}
      pressStyle={{ opacity: 0.7 }}
      hoverStyle={{ opacity: 0.9 }}
      focusVisibleStyle={focusOutline}
      backgroundColor={translucent(color, 9)}
      borderColor={translucent(color, 33)}
      onPress={onRemove}
      onKeyDown={(event) => {
        const key = (event as unknown as { key?: string }).key
        if (key === 'Enter' || key === ' ') {
          event.preventDefault()
          onRemove()
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`Quitar ${label}`}>
      <AppIcon name={icon} size={12} color={color} />
      <Text fontSize={12} fontWeight="600" color="$text" flexShrink={1} numberOfLines={1}>
        {label}
      </Text>
      <AppIcon name="close" size={12} color={color} />
    </BorderedChip>
  )
}

export function PaymentMethodFilterChips({ methods, selectedIds, onRemove }: {
  methods: PaymentMethod[]
  selectedIds: string[]
  onRemove: (id: string) => void
}) {
  return selectedIds.map((id) => {
    const method = methods.find((entry) => entry.id === id)
    if (!method) return null

    return (
      <RemovableFilterChip
        key={id}
        label={method.name}
        icon={getPaymentMethodIcon(method.type)}
        color={getPaymentMethodColor(method.type)}
        onRemove={() => onRemove(id)}
      />
    )
  })
}
