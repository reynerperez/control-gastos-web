import { palette, translucent } from '@/constants/webTheme'
import { useMemo } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { FilterDialog, PaymentMethodFilter } from '@/components/filters/FilterControls'
import { BorderedChip } from '@/components/ui/BorderedStack'
import { AppIcon } from '@/components/ui/Icon'
import { SearchSelect, type SelectOption } from '@/components/ui/SearchSelect'
import { CSS_TRANSITION } from '@/constants/ui'
import { useFilters, type TypeFilter } from '@/contexts/FiltersContext'
import { useData } from '@/hooks/useData'

const TYPE_OPTIONS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'expense', label: 'Gastos' },
  { value: 'income', label: 'Ingresos' },
]

/**
 * Filtros de movimientos — igual que el sheet del móvil, aplicando los
 * cambios en vivo sobre la lista (estado compartido en FiltersContext).
 */
export function FiltersModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { categories, paymentMethods } = useData()
  const {
    typeFilter,
    setTypeFilter,
    selectedCategories,
    toggleCategory,
    selectedPaymentMethods,
    togglePaymentMethod,
    clearFilters,
    onlyPending,
    setOnlyPending,
  } = useFilters()

  const visibleCategories = categories.filter(
    (category) => typeFilter === 'all' || category.type === typeFilter
  )

  const categoryOptions = useMemo<SelectOption[]>(
    () =>
      visibleCategories.map((category) => ({
        id: category.id,
        label: category.name,
        icon: category.icon,
        color: category.color,
      })),
    [visibleCategories]
  )

  /** El contexto solo expone toggle; aplicamos la diferencia del multi-select */
  const syncSelection = (
    next: string[],
    current: string[],
    toggle: (id: string) => void
  ) => {
    current.filter((id) => !next.includes(id)).forEach(toggle)
    next.filter((id) => !current.includes(id)).forEach(toggle)
  }

  return (
    <FilterDialog open={open} onClose={onClose} onClear={clearFilters}>
      {/* Tipo */}
      <YStack gap="$sm">
        <Text fontSize={14} fontWeight="700" color="$text">
          Tipo
        </Text>
        <XStack gap="$sm">
          {TYPE_OPTIONS.map((option) => {
            const active = typeFilter === option.value
            return (
              <BorderedChip
                key={option.value}
                flex={1}
                size="sm"
                cursor="pointer"
                pressStyle={{ opacity: 0.75 }}
                onPress={() => setTypeFilter(option.value)}
                backgroundColor={active ? '$primaryLight' : '$card'}
                borderColor={active ? '$primary' : '$border'}
                style={{ transition: CSS_TRANSITION }}>
                <Text fontSize={13} fontWeight="700" color={active ? '$primary' : '$tabIconDefault'}>
                  {option.label}
                </Text>
              </BorderedChip>
            )
          })}
        </XStack>
      </YStack>

      {/* Estado del desglose */}
      {typeFilter !== 'income' && (
        <YStack gap="$sm">
          <Text fontSize={14} fontWeight="700" color="$text">
            Estado
          </Text>
          <XStack gap="$sm">
            <BorderedChip
              flex={1}
              size="sm"
              cursor="pointer"
              pressStyle={{ opacity: 0.75 }}
              onPress={() => setOnlyPending(false)}
              backgroundColor={!onlyPending ? '$primaryLight' : '$card'}
              borderColor={!onlyPending ? '$primary' : '$border'}
              style={{ transition: CSS_TRANSITION }}>
              <Text fontSize={13} fontWeight="700" color={!onlyPending ? '$primary' : '$tabIconDefault'}>
                Todos
              </Text>
            </BorderedChip>
            <BorderedChip
              flex={1}
              size="sm"
              cursor="pointer"
              pressStyle={{ opacity: 0.75 }}
              onPress={() => setOnlyPending(true)}
              backgroundColor={onlyPending ? translucent(palette.warning, 12) : '$card'}
              borderColor={onlyPending ? palette.warning : '$border'}
              style={{ transition: CSS_TRANSITION }}>
              <AppIcon name="time" size={14} color={onlyPending ? palette.warning : palette.muted} />
              <Text fontSize={13} fontWeight="700" color={onlyPending ? palette.warningText : '$tabIconDefault'}>
                Pendientes
              </Text>
            </BorderedChip>
          </XStack>
        </YStack>
      )}

      <PaymentMethodFilter
        methods={paymentMethods}
        value={selectedPaymentMethods}
        onChange={(next) => syncSelection(next, selectedPaymentMethods, togglePaymentMethod)}
      />

      {/* Categorías */}
      <YStack gap="$sm">
        <Text fontSize={14} fontWeight="700" color="$text">
          Categorías
        </Text>
        <SearchSelect
          multiple
          ariaLabel="Categorías"
          leadingIcon="pricetag"
          placeholder="Todas"
          searchPlaceholder="Buscar categoría…"
          emptyMessage="Sin categorías para este tipo."
          options={categoryOptions}
          value={selectedCategories}
          onChange={(next) => syncSelection(next, selectedCategories, toggleCategory)}
        />
      </YStack>
    </FilterDialog>
  )
}
