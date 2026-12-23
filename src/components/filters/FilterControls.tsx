import { palette, getPaymentMethodColor } from '@/constants/webTheme'
import { formatNumber } from '@/utils/format'
import { useMemo, type ReactNode } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { AppIcon } from '@/components/ui/Icon'
import { Modal } from '@/components/ui/Modal'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { COMPACT_CONTROL_HEIGHT, CONTROL_HEIGHT, CSS_TRANSITION, focusOutline } from '@/constants/ui'
import type { PaymentMethod } from '@/types'
import { getPaymentMethodIcon, getPaymentMethodLabel } from '@/utils/paymentMethod'

export function FilterButton({ count, onPress, size = 'md', icon = 'options-outline' }: {
  icon?: string
  count: number
  onPress: () => void
  size?: 'sm' | 'md'
}) {
  const height = size === 'sm' ? COMPACT_CONTROL_HEIGHT : CONTROL_HEIGHT

  return (
    <YStack position="relative" flexShrink={0}>
      <XStack
        className={size === 'sm' ? 'field-control compact' : 'field-control'}
        data-active={count > 0 ? 'true' : undefined}
        width={height}
        height={height}
        alignItems="center"
        justifyContent="center"
        borderRadius="$md"
        borderWidth={1}
        cursor="pointer"
        style={{ transition: CSS_TRANSITION }}
        pressStyle={{ opacity: 0.75 }}
        hoverStyle={{ borderColor: '$primary' }}
        backgroundColor={count > 0 ? '$primaryLight' : '$card'}
        borderColor={count > 0 ? '$primary' : '$border'}
        onPress={onPress}
        onKeyDown={(event) => {
          const key = (event as unknown as { key?: string }).key
          if (key === 'Enter' || key === ' ') {
            event.preventDefault()
            onPress()
          }
        }}
        focusVisibleStyle={focusOutline}
        tabIndex={0}
        role="button"
        aria-label="Filtros">
        <AppIcon
          name={icon}
          size={size === 'sm' ? 15 : 19}
          color={count > 0 ? palette.primary : palette.muted}
        />
      </XStack>
      {/* En Safari, el clip-path de field-control recorta a sus descendientes. */}
      {count > 0 ? (
        <YStack
          position="absolute"
          className="filter-count"
          pointerEvents="none"
          top={-4}
          right={-4}
          minWidth={17}
          height={17}
          paddingHorizontal={4}
          borderRadius="$full"
          alignItems="center"
          justifyContent="center"
          backgroundColor="$primary">
          <Text fontSize={10} fontWeight="800" color={palette.onAction}>
            {formatNumber(count)}
          </Text>
        </YStack>
      ) : null}
    </YStack>
  )
}

export function FilterDialog({
  open,
  onClose,
  onClear,
  children,
}: {
  open: boolean
  onClose: () => void
  onClear: () => void
  children: ReactNode
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Filtros"
      subtitle="Los cambios se aplican al instante"
      width={640}
      footer={
        <XStack
          alignItems="center"
          justifyContent="center"
          cursor="pointer"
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
          tabIndex={0}
          role="button"
          aria-label="Limpiar filtros">
          <Text fontSize={14} fontWeight="700" color="$primary">
            Limpiar filtros
          </Text>
        </XStack>
      }>
      {children}
    </Modal>
  )
}

export function PaymentMethodFilter({
  methods,
  value,
  onChange,
  label = 'Método de pago',
  placeholder = 'Todos',
  searchPlaceholder = 'Buscar método…',
  emptyMessage = 'Sin métodos de pago todavía.',
}: {
  methods: PaymentMethod[]
  value: string[]
  onChange: (ids: string[]) => void
  label?: string
  placeholder?: string
  searchPlaceholder?: string
  emptyMessage?: string
}) {
  const options = useMemo(
    () => methods.map((method) => ({
      id: method.id,
      label: method.name,
      icon: getPaymentMethodIcon(method.type),
      color: getPaymentMethodColor(method.type),
      hint: getPaymentMethodLabel(method.type),
    })),
    [methods]
  )

  return (
    <YStack gap="$sm">
      <Text fontSize={14} fontWeight="700" color="$text">{label}</Text>
      <SearchSelect
        multiple
        ariaLabel={label}
        leadingIcon="card-outline"
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        emptyMessage={emptyMessage}
        options={options}
        value={value}
        onChange={onChange}
      />
    </YStack>
  )
}
