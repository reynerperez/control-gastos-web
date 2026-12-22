import { useMemo } from 'react'
import { Text, YStack } from 'tamagui'

import { FilterDialog, PaymentMethodFilter } from '@/components/filters/FilterControls'
import { MovementFilterOptions } from '@/components/filters/MovementFilterOptions'
import { SearchSelect, type SelectOption } from '@/components/ui/SearchSelect'
import { useFilters } from '@/contexts/FiltersContext'
import { useData } from '@/hooks/useData'

/**
 * Filtros de movimientos — igual que el sheet del móvil, aplicando los
 * cambios en vivo sobre la lista (estado compartido en FiltersContext).
 */
export function FiltersModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { categories, paymentMethods } = useData()
  const {
    typeFilter,
    selectedCategories,
    toggleCategory,
    selectedPaymentMethods,
    togglePaymentMethod,
    clearFilters,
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
      <MovementFilterOptions />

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
