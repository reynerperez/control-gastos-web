import { useRef, useMemo, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/CategoryIcon'
import { DateField } from '@/components/ui/DateField'
import { Modal, type ModalHandle } from '@/components/ui/Modal'
import { CONTROL_HEIGHT, CSS_TRANSITION, focusOutline, TYPO } from '@/constants/ui'
import { usePeriod } from '@/contexts/PeriodContext'
import { useTouchInput } from '@/hooks/useTouchInput'
import { buttonKeys } from '@/utils/buttonKeys'
import { addMonths, formatMonthLabel, toISODate } from '@/utils/format'

const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

export function PeriodPickerModal({ onClose }: { onClose: () => void }) {
  const modal = useRef<ModalHandle>(null)
  const { period, setMonth, setRange, setAll } = usePeriod()
  const touch = useTouchInput()
  const now = useMemo(() => new Date(), [])
  const [year, setYear] = useState(period.rangeStart ? Number(period.rangeStart.slice(0, 4)) : period.month.getFullYear())
  const [rangeFrom, setRangeFrom] = useState(period.rangeStart ?? '')
  const [rangeTo, setRangeTo] = useState(period.rangeEnd ?? '')
  const [fromValid, setFromValid] = useState(true)
  const [toValid, setToValid] = useState(true)

  const choose = (apply: () => void) => {
    apply()
    modal.current?.()
  }
  const applyRange = () => {
    const [start, end] = [rangeFrom, rangeTo].sort()
    choose(() => setRange(start, end))
  }
  const thisYear = now.getFullYear()
  const presets = [
    { title: 'Este mes', apply: () => setMonth(now) },
    { title: 'Mes pasado', apply: () => setMonth(addMonths(now, -1)) },
    { title: 'Este año', apply: () => setRange(
      toISODate(new Date(thisYear, 0, 1)), toISODate(new Date(thisYear, 11, 31))
    ) },
    { title: 'Todo el historial', apply: setAll },
  ]

  return (
    <Modal ref={modal} open onClose={onClose} title="Elegir periodo"
      initialFocus={touch ? undefined : '[aria-label="Este mes"]'}
      subtitle="Resumen, Movimientos y Presupuestos comparten el periodo" width={620}>
      <div className="period-presets">
        {presets.map(({ title, apply }) => (
          <Button key={title} title={title} size="sm" variant="secondary" onPress={() => choose(apply)} />
        ))}
      </div>

      <XStack alignItems="center" justifyContent="space-between">
        <IconButton icon="chevron-back" ariaLabel="Año anterior" onPress={() => setYear(year - 1)} />
        <Text {...TYPO.section} color="$text" aria-live="polite">{year}</Text>
        <IconButton icon="chevron-forward" ariaLabel="Año siguiente" onPress={() => setYear(year + 1)} />
      </XStack>

      <div className="period-months" role="group" aria-label={`Meses de ${year}`}>
        {MONTHS_SHORT.map((name, index) => {
          const date = new Date(year, index, 1)
          const selected = period.mode === 'month' && period.month.getTime() === date.getTime()
          const current = thisYear === year && now.getMonth() === index
          const select = () => choose(() => setMonth(date))
          return (
            <YStack key={name} className="field-control" role="button" aria-label={formatMonthLabel(date)}
              aria-pressed={selected} data-active={selected || current || undefined} {...buttonKeys(select)} onPress={select}
              height={CONTROL_HEIGHT} alignItems="center" justifyContent="center"
              borderRadius="$md" borderWidth={1} cursor="pointer"
              focusVisibleStyle={focusOutline} hoverStyle={{ borderColor: '$primary' }}
              pressStyle={{ opacity: 0.75 }} style={{ transition: CSS_TRANSITION }}
              backgroundColor={selected ? '$primaryLight' : '$card'}
              borderColor={selected || current ? '$primary' : '$border'}>
              <Text {...TYPO.body} fontWeight={selected || current ? '700' : '500'} color={selected ? '$primary' : '$text'}>
                {name}
              </Text>
            </YStack>
          )
        })}
      </div>

      <YStack gap="$sm">
        <Text {...TYPO.bodyStrong} color="$text">Rango personalizado</Text>
        <XStack gap="$sm" flexWrap="wrap">
          <YStack flex={1} flexBasis={160} gap="$xs">
            <Text {...TYPO.caption} color="$textSecondary">Desde</Text>
            <DateField value={rangeFrom} onChange={setRangeFrom} onValidityChange={setFromValid} ariaLabel="Fecha inicial del rango" />
          </YStack>
          <YStack flex={1} flexBasis={160} gap="$xs">
            <Text {...TYPO.caption} color="$textSecondary">Hasta</Text>
            <DateField value={rangeTo} onChange={setRangeTo} onValidityChange={setToValid} ariaLabel="Fecha final del rango" />
          </YStack>
        </XStack>
        <XStack justifyContent="flex-end">
          <Button title="Aplicar rango" disabled={!rangeFrom || !rangeTo || !fromValid || !toValid}
            onPress={applyRange} />
        </XStack>
      </YStack>
    </Modal>
  )
}
