import { Fragment, useMemo, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { palette, radius, spacing } from '@/constants/theme'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useData } from '@/hooks/useData'
import { useMovementLedger } from '@/hooks/useMovementLedger'
import { addMonths, formatCurrency, formatDateLabel, formatMonthLabel, startOfMonth, toISODate } from '@/utils/format'
import { buildCardPeriodGroups } from '@/utils/paymentPeriods'

const concepts = [
  { key: 'payment', label: 'Pagos de tarjetas', color: palette.primary },
  { key: 'income', label: 'Ingresos', color: palette.income },
  { key: 'expense', label: 'Gastos', color: palette.expense },
] as const
type Concept = typeof concepts[number]['key']
type CalendarEvent = { concept: Concept; amount: number; label: string }
const preference = 'calendario.conceptosOcultos'

// El jueves determina el año ISO de la semana, incluso entre diciembre y enero.
function weekNumberForMonday(month: Date, monday: number) {
  const thursday = Date.UTC(month.getFullYear(), month.getMonth(), monday + 3)
  const yearStart = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1)
  return 1 + Math.floor((thursday - yearStart) / (7 * 86400000))
}

function readHidden(): Concept[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(preference) ?? '[]')
    return concepts.filter(({ key }) => Array.isArray(saved) && saved.includes(key)).map(({ key }) => key)
  } catch {
    return []
  }
}

export default function CalendarScreen() {
  const { transactions, paymentMethods, recurringCharges, loading } = useData()
  const { holidays } = useHolidays()
  const entries = useMovementLedger(transactions, paymentMethods, holidays)
  const [selected, setSelected] = useState(() => new Date())
  const [hidden, setHidden] = useState(readHidden)
  const todayISO = toISODate(new Date())
  const selectedISO = toISODate(selected)
  const month = startOfMonth(selected)
  const offset = (month.getDay() + 6) % 7
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const weeks = Math.ceil((offset + days) / 7)
  const events = useMemo(() => {
    const result = new Map<string, CalendarEvent[]>()
    function add(date: string, event: CalendarEvent) {
      const existing = result.get(date)
      if (existing) existing.push(event)
      else result.set(date, [event])
    }
    for (const entry of entries) {
      if (entry.counted) add(entry.date, {
        concept: entry.transaction.type,
        amount: entry.displayAmount,
        label: entry.transaction.merchant || entry.transaction.note || (entry.transaction.type === 'income' ? 'Ingreso' : 'Gasto'),
      })
    }
    for (const card of paymentMethods) {
      const groups = buildCardPeriodGroups({ card, transactions, paymentMethods, recurringCharges, holidays, mode: 'all', bounds: {} })
      for (const group of groups) {
        const amount = Math.round(-group.total * 100) / 100
        if (amount > 0) add(toISODate(group.period.dueDate), {
          concept: 'payment', amount,
          label: card.name + (group.period.estimated ? ' · Fecha estimada' : ''),
        })
      }
    }
    return result
  }, [entries, transactions, paymentMethods, recurringCharges, holidays])

  const monthKey = selectedISO.slice(0, 7)
  const monthlyExpenses = useMemo(() => {
    const totals = new Map<string, number>()
    for (const [date, dayEvents] of events) {
      if (!date.startsWith(monthKey)) continue
      for (const event of dayEvents) {
        if (event.concept === 'expense') totals.set(date, (totals.get(date) ?? 0) + event.amount)
      }
    }
    const positiveTotals = [...totals.values()].filter(total => total > 0)
    return {
      totals,
      min: positiveTotals.length ? Math.min(...positiveTotals) : 0,
      max: Math.max(0, ...positiveTotals),
    }
  }, [events, monthKey])

  const visible = concepts.filter(({ key }) => !hidden.includes(key))
  function toggle(key: Concept) {
    const next = hidden.includes(key) ? hidden.filter(item => item !== key) : [...hidden, key]
    setHidden(next)
    try { localStorage.setItem(preference, JSON.stringify(next)) } catch { /* La selección sigue activa en esta vista. */ }
  }
  const selectedEvents = events.get(selectedISO) ?? []
  return <div className="calendar-layout">
    <div className="calendar-layout-grid">
      <YStack gap="$md">
        <XStack gap="$sm" alignItems="center" flexWrap="wrap">
          <Text flex={1} fontSize={18} fontWeight="700" color="$text">{formatMonthLabel(month)}</Text>
          <Button title="‹" ariaLabel="Mes anterior" variant="secondary" size="sm" onPress={() => setSelected(addMonths(month, -1))} />
          <Button title="Hoy" variant="secondary" size="sm" onPress={() => setSelected(new Date())} />
          <Button title="›" ariaLabel="Mes siguiente" variant="secondary" size="sm" onPress={() => setSelected(addMonths(month, 1))} />
        </XStack>
        <XStack gap="$sm" flexWrap="wrap">
          {concepts.map(({ key, label, color }) => <label key={key} style={{
            display: 'inline-flex', alignItems: 'center', gap: spacing.xs, minHeight: 36,
            paddingInline: spacing.sm, borderRadius: radius.full, border: '1px solid',
            borderColor: hidden.includes(key) ? palette.borderStrong : color, cursor: 'pointer', fontSize: 13,
          }}>
            <input type="checkbox" checked={!hidden.includes(key)} onChange={() => toggle(key)} style={{ accentColor: color, margin: 0 }} /> {label}
          </label>)}
        </XStack>
      </YStack>
      <Card className="calendar-month" noPadding overflow="hidden" minWidth={0}>
        <div className="calendar-grid">
          {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(label =>
            <Text key={label} className="calendar-weekday" textAlign="center" color="$textSecondary" fontSize={12}>{label}</Text>)}
          <span aria-hidden="true" />
          {Array.from({ length: weeks }, (_, row) => {
            const week = weekNumberForMonday(month, 1 - offset + row * 7)
            return <Text key={row} className="calendar-week" textAlign="center" fontSize={12}
              aria-label={`Semana ${week}`} style={{ gridColumn: 8, gridRow: row + 2 }}>{week}</Text>
          })}
          {Array.from({ length: weeks * 7 }, (_, slot) => {
            const index = slot - offset
            const position = { gridColumn: 1 + slot % 7, gridRow: 2 + Math.floor(slot / 7) }
            const date = new Date(month.getFullYear(), month.getMonth(), index + 1)
            const iso = toISODate(date)
            if (index < 0 || index >= days) return <time key={iso} className="calendar-adjacent-day"
              dateTime={iso} title={formatDateLabel(iso)} style={position}>
              <span className="calendar-day-number">{date.getDate()}</span>
            </time>
            const dayEvents = events.get(iso) ?? []
            const payments = hidden.includes('payment') ? [] : dayEvents.filter(event => event.concept === 'payment')
            const expenseTotal = hidden.includes('expense') ? undefined : monthlyExpenses.totals.get(iso)
            const expenseRange = monthlyExpenses.max - monthlyExpenses.min
            const expenseRatio = expenseTotal !== undefined && expenseRange > 0
              ? (expenseTotal - monthlyExpenses.min) / expenseRange : 0
            const incomes = hidden.includes('income') ? [] : dayEvents.filter(event => event.concept === 'income')
            const incomeTotal = incomes.reduce((sum, event) => sum + event.amount, 0)
            const markerCount = payments.length + incomes.length
            const markers = [0, 1, 2].flatMap(index => [
              ...(index < payments.length ? ['payment'] : []),
              ...(index < incomes.length ? ['income'] : []),
            ]).slice(0, markerCount > 3 ? 2 : 3)
            const hiddenMarkers = markerCount - markers.length
            return <button key={iso} className="calendar-day" onClick={() => setSelected(date)}
              aria-label={[formatDateLabel(iso), ...payments.map(item => item.label + ' ' + formatCurrency(item.amount)), ...(expenseTotal !== undefined ? ['Gastos ' + formatCurrency(expenseTotal)] : []), ...(incomes.length ? ['Ingresos ' + formatCurrency(incomeTotal)] : [])].join(', ')}
              aria-pressed={iso === selectedISO} aria-current={iso === todayISO ? 'date' : undefined}
              style={position}>
              <span className="calendar-day-number">{index + 1}</span>
              <span className="calendar-expense-track" aria-hidden="true">
                {expenseTotal !== undefined && expenseTotal > 0 && <span style={{
                  width: `calc(${expenseRatio * 100}% + ${spacing.xs * (1 - expenseRatio)}px)`,
                }} />}
              </span>
              <span className="calendar-markers" aria-hidden="true">
                {markers.map((concept, index) => <span key={index} className="calendar-marker" data-concept={concept} />)}
                {hiddenMarkers > 0 && <span className="calendar-marker-overflow">+{hiddenMarkers}</span>}
              </span>
              {[{ concept: 'income', items: incomes }, { concept: 'payment', items: payments }].map(({ concept, items }) => (
                <Fragment key={concept}>
                  {items.slice(0, 3).map((item, index) => (
                    <span key={index} className={`calendar-event calendar-card-${concept}`}>
                      <strong title={item.label}>{item.label}</strong>
                      <span>{formatCurrency(item.amount)}</span>
                    </span>
                  ))}
                  {items.length > 3 && <span className="calendar-event-overflow" data-concept={concept} aria-hidden="true">
                    +{items.length - 3}
                  </span>}
                </Fragment>
              ))}
              {expenseTotal !== undefined && <span className="calendar-expense">{formatCurrency(-Math.abs(expenseTotal))}</span>}
            </button>
          })}
        </div>
      </Card>
      <Card className="calendar-day-details" gap="$md" minWidth={0}>
        <Text fontWeight="700" fontSize={17} color="$text">{formatDateLabel(selectedISO)}</Text>
        {visible.map(({ key, label, color }) => {
          const items = selectedEvents.filter(event => event.concept === key)
          if (!items.length) return null
          return <YStack key={key} gap="$xs">
            <XStack justifyContent="space-between" gap="$sm">
              <Text color="$text" fontWeight="700">{label}</Text>
              <Text color={color} fontWeight="700">{formatCurrency(items.reduce((sum, item) => sum + item.amount, 0))}</Text>
            </XStack>
            {items.map((item, index) => <XStack key={index} gap="$sm" justifyContent="space-between">
              <Text flex={1} color="$textSecondary">{item.label}</Text>
              <Text color="$textSecondary">{formatCurrency(item.amount)}</Text>
            </XStack>)}
          </YStack>
        })}
        {!selectedEvents.some(event => !hidden.includes(event.concept)) &&
          <Text color="$textSecondary">{loading ? 'Cargando actividad…' : visible.length ? 'Sin actividad para los conceptos visibles.' : 'Activa un concepto para ver su actividad.'}</Text>}
      </Card>
    </div>
  </div>
}
