import { Text, XStack, YStack } from 'tamagui'
import { BorderedChip } from '@/components/ui/BorderedStack'
import { AppIcon } from '@/components/ui/Icon'
import { CSS_TRANSITION, focusOutline, TYPO } from '@/constants/ui'
import { palette, translucent } from '@/constants/webTheme'
import { useFilters } from '@/contexts/FiltersContext'
import { buttonKeys } from '@/utils/buttonKeys'

const types = [
  { value: 'all', label: 'Todos' },
  { value: 'expense', label: 'Gastos' },
  { value: 'income', label: 'Ingresos' },
] as const

function Option({ label, active, pending, onPress }: {
  label: string
  active: boolean
  pending?: boolean
  onPress: () => void
}) {
  const warning = pending && active
  return (
    <BorderedChip className="ui-press filter-option" flex={1} size="sm" paddingHorizontal="$sm" cursor="pointer"
      role="button" aria-label={label} aria-pressed={active}
      {...buttonKeys(onPress)} onPress={onPress} focusVisibleStyle={focusOutline}
      pressStyle={{ opacity: 0.75 }} style={{ transition: CSS_TRANSITION }}
      hoverStyle={{ borderColor: warning ? palette.warning : '$primary' }}
      backgroundColor={warning ? translucent(palette.warning, 12) : active ? '$primaryLight' : '$card'}
      borderColor={warning ? palette.warning : active ? '$primary' : '$border'}>
      {pending && <AppIcon name="time" size={14} color={active ? palette.warning : palette.muted} />}
      <Text fontSize={13} fontWeight="700" color={warning ? palette.warningText : active ? '$primary' : '$textSecondary'}>
        {label}
      </Text>
    </BorderedChip>
  )
}

export function MovementFilterOptions() {
  const { typeFilter, setTypeFilter, onlyPending, setOnlyPending, hideMsi, setHideMsi } = useFilters()
  return <>
    <YStack gap="$sm" role="group" aria-label="Tipo de movimiento">
      <Text {...TYPO.bodyStrong} color="$text">Tipo</Text>
      <XStack gap="$sm">
        {types.map(({ value, label }) => (
          <Option key={value} label={label} active={typeFilter === value} onPress={() => {
            if (value === 'income') {
              setOnlyPending(false)
              setHideMsi(false)
            }
            setTypeFilter(value)
          }} />
        ))}
      </XStack>
    </YStack>
    {typeFilter !== 'income' && (
      <YStack gap="$sm" role="group" aria-label="Estado del desglose">
        <Text {...TYPO.bodyStrong} color="$text">Estado</Text>
        <XStack gap="$sm">
          <Option label="Todos" active={!onlyPending} onPress={() => setOnlyPending(false)} />
          <Option label="Pendientes" pending active={onlyPending} onPress={() => setOnlyPending(true)} />
        </XStack>
      </YStack>
    )}
    {typeFilter !== 'income' && (
      <YStack gap="$sm" role="group" aria-label="Meses sin intereses">
        <Text {...TYPO.bodyStrong} color="$text">Meses sin intereses</Text>
        <XStack gap="$sm">
          <Option label="Incluir MSI" active={!hideMsi} onPress={() => setHideMsi(false)} />
          <Option label="Ocultar MSI" active={hideMsi} onPress={() => setHideMsi(true)} />
        </XStack>
      </YStack>
    )}
  </>
}
