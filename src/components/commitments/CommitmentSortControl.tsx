import { palette } from '@/constants/webTheme'
import type { ReactNode } from 'react'
import { Text, XStack } from 'tamagui'

import { AppIcon } from '@/components/ui/Icon'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { COMPACT_CONTROL_HEIGHT, CSS_TRANSITION, focusOutline } from '@/constants/ui'
import { DEFAULT_COMMITMENT_ORDER, type CommitmentOrder } from '@/utils/commitmentFilters'

const CRITERIA = [
  { key: 'date', label: 'Inicio' },
  { key: 'end', label: 'Término' },
] as const

const CARD_CRITERIA = [
  { key: 'date', label: 'Corte' },
  { key: 'end', label: 'Vencimiento' },
] as const

const DIRECTION_LABELS = {
  'date-asc': 'Más antiguos',
  'date-desc': 'Más recientes',
  'end-asc': 'Más próximos',
  'end-desc': 'Más lejanos',
} satisfies Record<CommitmentOrder, string>

export function CommitmentSortControl({ value, onChange, trailingAction, cardStatements = false }: {
  value: CommitmentOrder
  onChange: (value: CommitmentOrder) => void
  trailingAction: ReactNode
  cardStatements?: boolean
}) {
  const criterion = value.startsWith('date-') ? 'date' : 'end'
  const ascending = value.endsWith('-asc')
  const opposite: CommitmentOrder = `${criterion}-${ascending ? 'desc' : 'asc'}`
  const toggleDirection = () => onChange(opposite)

  return (
    <XStack gap="$sm" alignItems="center" flexWrap="wrap" maxWidth="100%">
      <Text fontSize={11} fontWeight="600" color="$tabIconDefault">Ordenar por</Text>
      <XStack gap="$xs" alignItems="center" flexWrap="wrap" maxWidth="100%">
        <SegmentedControl
          label="Criterio de orden"
          options={cardStatements ? CARD_CRITERIA : CRITERIA}
          value={criterion}
          onChange={(next) => {
            if (next !== criterion) onChange(next === 'date' ? DEFAULT_COMMITMENT_ORDER : 'end-asc')
          }}
        />
        <XStack
          height={COMPACT_CONTROL_HEIGHT}
          paddingHorizontal="$sm"
          gap="$xs"
          alignItems="center"
          justifyContent="center"
          borderRadius="$md"
          borderWidth={1}
          borderColor="$border"
          backgroundColor="$card"
          cursor="pointer"
          style={{ transition: CSS_TRANSITION }}
          hoverStyle={{ borderColor: '$primary' }}
          pressStyle={{ opacity: 0.75 }}
          focusVisibleStyle={focusOutline}
          onPress={toggleDirection}
          onKeyDown={(event) => {
            const key = (event as unknown as { key?: string }).key
            if (key === 'Enter' || key === ' ') {
              event.preventDefault()
              toggleDirection()
            }
          }}
          tabIndex={0}
          role="button"
          aria-label={`${DIRECTION_LABELS[value]} primero. Cambiar a ${DIRECTION_LABELS[opposite].toLocaleLowerCase('es-MX')} primero`}>
          <AppIcon name={ascending ? 'arrow-up' : 'arrow-down'} size={13} color={palette.muted} />
          <Text fontSize={11} fontWeight="700" color="$textSecondary">
            {DIRECTION_LABELS[value]}
          </Text>
        </XStack>
        {trailingAction}
      </XStack>
    </XStack>
  )
}
