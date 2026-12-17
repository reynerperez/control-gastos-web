import { useMemo, useState, type ReactNode } from 'react'
import { XStack, YStack } from 'tamagui'

import { CommitmentSortControl } from '@/components/commitments/CommitmentSortControl'
import { ActiveFilterChips, PaymentMethodFilterChips } from '@/components/filters/ActiveFilterChips'
import { FilterButton, FilterDialog, PaymentMethodFilter } from '@/components/filters/FilterControls'
import type { PaymentMethod } from '@/types'
import type { CommitmentOrder } from '@/utils/commitmentFilters'

export function CommitmentFiltersControl({
  paymentMethods,
  cardIds,
  onChange,
  order,
  onOrderChange,
  children,
  cardStatements = false,
}: {
  paymentMethods: PaymentMethod[]
  cardIds: string[]
  onChange: (ids: string[]) => void
  order: CommitmentOrder
  onOrderChange: (order: CommitmentOrder) => void
  children: ReactNode
  cardStatements?: boolean
}) {
  const [open, setOpen] = useState(false)
  const cards = useMemo(() => paymentMethods.filter((method) => method.type !== 'cash'), [paymentMethods])
  const clearFilters = () => onChange([])

  return (
    <YStack gap="$sm">
      <XStack gap="$sm" alignItems="center" justifyContent="space-between" flexWrap="wrap">
        {children}
        <CommitmentSortControl
          cardStatements={cardStatements}
          value={order}
          onChange={onOrderChange}
          trailingAction={<FilterButton size="sm" count={cardIds.length} onPress={() => setOpen(true)} />}
        />
      </XStack>
      {cardIds.length > 0 ? (
        <ActiveFilterChips onClear={clearFilters}>
          <PaymentMethodFilterChips
            methods={cards}
            selectedIds={cardIds}
            onRemove={(id) => onChange(cardIds.filter((cardId) => cardId !== id))}
          />
        </ActiveFilterChips>
      ) : null}
      <FilterDialog open={open} onClose={() => setOpen(false)} onClear={clearFilters}>
        <PaymentMethodFilter
          methods={cards}
          label="Tarjeta"
          placeholder="Todas las tarjetas"
          searchPlaceholder="Buscar tarjeta…"
          emptyMessage="Sin tarjetas todavía."
          value={cardIds}
          onChange={onChange}
        />
      </FilterDialog>
    </YStack>
  )
}
