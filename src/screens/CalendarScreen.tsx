import { type CSSProperties, type KeyboardEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { AppIcon } from '@/components/ui/Icon'
import { useFilters } from '@/contexts/FiltersContext'
import { usePeriod } from '@/contexts/PeriodContext'
import { Text, XStack, YStack } from 'tamagui'
import { BreakdownCount, MovementCategoryBadge } from '@/components/transaction/MovementSummary'
import { Card } from '@/components/ui/Card'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { TransactionLink } from '@/components/ui/TransactionLink'
import { getPaymentMethodColor } from '@/constants/webTheme'
import { spacing } from '@/constants/theme'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useToday } from '@/hooks/useToday'
import { useData } from '@/hooks/useData'
import { useMovementLedger } from '@/hooks/useMovementLedger'
import type { Transaction } from '@/types'
import { addMonths, formatCurrency, formatDateLabel, formatMonthLabel, startOfMonth, toISODate } from '@/utils/format'
import { addDays, clampDay, parseISODate } from '@/utils/bankingDates'
import { CardPeriodModal } from '@/components/commitments/CardPaymentsSection'
import { formatPaymentMethodName } from '@/utils/paymentMethod'
import { getCardPaymentPeriods } from '@/utils/upcomingCardPayments'
import { getMovementPresentation } from '@/utils/movementPresentation'

const concepts = [
  { key: 'payment', label: 'Pagos de tarjetas' },
  { key: 'income', label: 'Ingresos' },
  { key: 'expense', label: 'Gastos' },
] as const
type Concept = typeof concepts[number]['key']
type CalendarEvent = { amount: number; label: string; paid?: boolean; color?: string } & (
  | { concept: 'payment'; periodKey: string }
  | { concept: 'expense' | 'income'; transaction: Transaction }
)
const eventStyle = ({ color }: CalendarEvent) => color ? { '--concept': color } as CSSProperties : undefined
const preference = 'calendario.conceptosOcultos'
const eventLabel = (event: CalendarEvent) => event.paid ? `${event.label} · Pagado` : event.label

function CalendarMovement({ item }: { item: Extract<CalendarEvent, { transaction: Transaction }> }) {
  const { title, category, categoryLabel, breakdown } = getMovementPresentation(item.transaction)
  const label = breakdown ? title : item.label
  const amount = formatCurrency(item.amount)
  return (
    <TransactionLink transactionId={item.transaction.id} ariaLabel={`Ver movimiento de ${label}, ${amount}`}>
      <div className="calendar-detail-row">
        {breakdown ? (
          <>
            <CategoryIcon icon={category.icon} color={category.color} size={34} categories={breakdown.categories} />
            <YStack className="calendar-row-name" gap="$xs" alignItems="flex-start">
              <XStack alignItems="baseline" gap="$xs" maxWidth="100%">
                <Text color="$text" fontWeight="600" numberOfLines={1} flexShrink={1}>{label}</Text>
                <BreakdownCount count={breakdown.details.length} />
              </XStack>
              <MovementCategoryBadge color={category.color} label={categoryLabel} />
            </YStack>
          </>
        ) : <span className="calendar-row-name">{label}</span>}
        <span>{amount}</span>
        <AppIcon name="chevron-forward" size={16} color="currentColor" />
      </div>
    </TransactionLink>
  )
}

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

// Solo consultamos los días del mes visible, incluso con varios años de historial.
function getMonthlyExpenses(events: ReadonlyMap<string, CalendarEvent[]>, monthKey: string, days: number) {
  const totals = new Map<string, number>()
  for (let day = 1; day <= days; day++) {
    const date = `${monthKey}-${String(day).padStart(2, '0')}`
    for (const event of events.get(date) ?? []) {
      if (event.concept === 'expense') totals.set(date, (totals.get(date) ?? 0) + event.amount)
    }
  }
  const positiveTotals = [...totals.values()].filter(total => total > 0)
  return {
    totals,
    min: positiveTotals.length ? Math.min(...positiveTotals) : 0,
    max: Math.max(0, ...positiveTotals),
  }
}

export default function CalendarScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const activePeriod: string | undefined = location.state?.calendarPeriod
  const paymentTrigger = useRef<HTMLButtonElement | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const focusDay = useRef(false)
  const today = useToday()
  const { resetMovements } = useOutletContext<{ resetMovements: () => void }>()
  const { setRange } = usePeriod()
  const { clearFilters } = useFilters()
  const { transactions, paymentMethods, recurringCharges, cardStatements, loading } = useData()
  const { holidays } = useHolidays()
  const entries = useMovementLedger(transactions, paymentMethods, holidays)
  const [search, setSearch] = useSearchParams()
  const selected = parseISODate(search.get('dia') ?? '') ?? today
  const setSelected = (date: Date) => setSearch({ dia: toISODate(date) }, { replace: true })
  const [hidden, setHidden] = useState(readHidden)
  const todayISO = toISODate(today)
  const selectedISO = toISODate(selected)
  const month = startOfMonth(selected)
  const offset = (month.getDay() + 6) % 7
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const weeks = Math.ceil((offset + days) / 7)
  function changeMonth(delta: number) {
    const next = addMonths(month, delta)
    next.setDate(clampDay(next.getFullYear(), next.getMonth(), selected.getDate()))
    setSelected(next)
  }

  function moveDay(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const offset = offsets[event.key]
    if (!offset) return
    event.preventDefault()
    focusDay.current = true
    setSelected(addDays(date, offset))
  }

  useLayoutEffect(() => {
    if (focusDay.current) {
      grid.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
      focusDay.current = false
    }
    if (!activePeriod && paymentTrigger.current) {
      paymentTrigger.current.focus({ preventScroll: true })
      paymentTrigger.current = null
    }
  }, [selectedISO, activePeriod])

  const { events, periods } = useMemo(() => {
    const result = new Map<string, CalendarEvent[]>()
    function add(date: string, event: CalendarEvent) {
      const existing = result.get(date)
      if (existing) existing.push(event)
      else result.set(date, [event])
    }
    for (const entry of entries) {
      if (entry.counted) add(entry.date, {
        concept: entry.transaction.type,
        transaction: entry.transaction,
        amount: entry.displayAmount,
        label: entry.transaction.merchant || entry.transaction.note || (entry.transaction.type === 'income' ? 'Ingreso' : 'Gasto'),
      })
    }
    const cardPeriods = getCardPaymentPeriods({ paymentMethods, transactions, recurringCharges, cardStatements, holidays, today })
    const periods = new Map<string, typeof cardPeriods[number]>()
    for (const entry of cardPeriods) {
      const { card, closingDate, dueDate, total, paid, remaining, statement, period } = entry
      const periodKey = card.id + ':' + toISODate(closingDate)
      periods.set(periodKey, entry)
      const settled = paid > 0 && remaining === 0
      if (entry.absorbed || entry.financed || (!settled && remaining <= 0)) continue
      add(toISODate(dueDate), {
        concept: 'payment',
        color: getPaymentMethodColor(card.type),
        amount: settled ? total || paid : remaining,
        periodKey,
        label: formatPaymentMethodName(card) + (!statement && period?.estimated ? ' · Fecha estimada' : ''),
        paid: settled,
      })
    }
    return { events: result, periods }
  }, [entries, transactions, paymentMethods, recurringCharges, cardStatements, holidays, today])

  const monthKey = selectedISO.slice(0, 7)
  const monthlyExpenses = getMonthlyExpenses(events, monthKey, days)

  function updateHidden(next: Concept[]) {
    setHidden(next)
    try { localStorage.setItem(preference, JSON.stringify(next)) } catch { /* La selección sigue activa en esta vista. */ }
  }

  const visible = concepts.filter(({ key }) => !hidden.includes(key))
  const selectedEvents = events.get(selectedISO) ?? []
  const selectedGroups = visible.flatMap((concept) => {
    const items = selectedEvents.filter(event => event.concept === concept.key)
    return items.length ? [{ ...concept, items }] : []
  })
  const weekday = selected.toLocaleDateString('es-MX', { weekday: 'long' })
  const selectedLabel = formatDateLabel(selectedISO)
  const currentPeriod = activePeriod ? periods.get(activePeriod) : undefined
  return <div className="calendar-layout" style={{ '--weeks': weeks } as CSSProperties}>
    <div className="calendar-layout-grid" inert={Boolean(currentPeriod)}>
      <div className="calendar-toolbar">
        <div className="calendar-navigation">
          <strong aria-live="polite">{formatMonthLabel(month)}</strong>
          <div className="calendar-month-actions">
            <button type="button" aria-label="Mes anterior" onClick={() => changeMonth(-1)}>
              <AppIcon name="chevron-back" size={16} color="currentColor" />
            </button>
            <button type="button" aria-label="Hoy" onClick={() => setSelected(today)}>Hoy</button>
            <button type="button" aria-label="Mes siguiente" onClick={() => changeMonth(1)}>
              <AppIcon name="chevron-forward" size={16} color="currentColor" />
            </button>
          </div>
        </div>
        <div className="calendar-filters" role="group" aria-label="Mostrar en el calendario">
          {concepts.map(({ key, label }) => <label key={key} data-concept={key}>
            <input type="checkbox" checked={!hidden.includes(key)} onChange={() => updateHidden(hidden.includes(key) ? hidden.filter(item => item !== key) : [...hidden, key])} />
            {label}
          </label>)}
        </div>
      </div>
      <Card className="calendar-month" noPadding overflow="hidden" minWidth={0}>
        <div className="calendar-grid" key={monthKey} ref={grid}>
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
            if (index < 0 || index >= days) return <button type="button" key={iso} className="calendar-adjacent-day"
              tabIndex={-1} onClick={() => setSelected(date)}
              aria-label={formatDateLabel(iso)} title={formatDateLabel(iso)} aria-current={iso === todayISO ? 'date' : undefined}
              style={position}>
              <span className="calendar-day-number">{date.getDate()}</span>
            </button>
            const dayEvents = events.get(iso) ?? []
            const payments = hidden.includes('payment') ? [] : dayEvents.filter(event => event.concept === 'payment')
            const expenseTotal = hidden.includes('expense') ? undefined : monthlyExpenses.totals.get(iso)
            const expenseRange = monthlyExpenses.max - monthlyExpenses.min
            const expenseRatio = expenseTotal !== undefined && expenseRange > 0
              ? (expenseTotal - monthlyExpenses.min) / expenseRange : 0
            const incomes = hidden.includes('income') ? [] : dayEvents.filter(event => event.concept === 'income')
            const incomeTotal = incomes.reduce((sum, event) => sum + event.amount, 0)
            // En escritorio reservamos las primeras filas para los pagos.
            const rows = [...payments, ...incomes]
            const markers = [0, 1, 2].flatMap(index => [payments[index], incomes[index]].filter(Boolean))
              .slice(0, rows.length > 3 ? 2 : 3)
            const hiddenMarkers = rows.length - markers.length
            return <button key={iso} className="calendar-day" onClick={() => setSelected(date)}
              tabIndex={iso === selectedISO ? 0 : -1} onKeyDown={event => moveDay(event, date)}
              data-payment-list={payments.length > 0 && rows.length > 1 ? true : undefined}
              aria-label={[formatDateLabel(iso), ...payments.map(item => eventLabel(item) + ' ' + formatCurrency(item.amount)), ...(expenseTotal !== undefined ? ['Gastos ' + formatCurrency(expenseTotal)] : []), ...(incomes.length ? ['Ingresos ' + formatCurrency(incomeTotal)] : [])].join(', ')}
              aria-pressed={iso === selectedISO} aria-current={iso === todayISO ? 'date' : undefined}
              style={position}>
              <span className="calendar-day-number">{index + 1}</span>
              <span className="calendar-expense-track" aria-hidden="true">
                {expenseTotal !== undefined && expenseTotal > 0 && <span style={{
                  width: `calc(${expenseRatio * 100}% + ${spacing.xs * (1 - expenseRatio)}px)`,
                }} />}
              </span>
              <span className="calendar-markers" aria-hidden="true">
                {markers.map((item, index) => (
                  <span key={index} className="calendar-marker" style={eventStyle(item)} data-concept={item.concept} data-paid={item.paid || undefined} />
                ))}
                {hiddenMarkers > 0 && <span className="calendar-marker-overflow">+{hiddenMarkers}</span>}
              </span>
              {rows.slice(0, 3).map((item, index) => (
                <span key={index} className={`calendar-event calendar-card-${item.concept}`} style={eventStyle(item)}
                  data-paid={item.paid || undefined} title={`${eventLabel(item)} · ${formatCurrency(item.amount)}`}>
                  <strong title={item.label}>{item.label}</strong>
                  <span>{formatCurrency(item.amount)}</span>
                </span>
              ))}
              {rows.length > 2 && <span className="calendar-event-overflow" aria-hidden="true"
                data-after-two={`+${rows.length - 2}`} data-after-three={rows.length > 3 ? `+${rows.length - 3}` : ''} />}
              {expenseTotal !== undefined && <span className="calendar-expense">{formatCurrency(-Math.abs(expenseTotal))}</span>}
            </button>
          })}
        </div>
      </Card>
      <Card className="calendar-day-details" noPadding minWidth={0}>
        <div className="calendar-detail-heading">
          <i className="calendar-date-badge" aria-hidden="true">{selected.getDate()}</i>
          <div aria-live="polite">
            <strong>{selectedISO === todayISO ? 'Hoy' : weekday}</strong>
            <time dateTime={selectedISO}>{selectedLabel}</time>
          </div>
          <button type="button" aria-label={`Ver movimientos del ${selectedLabel}`} title="Ver movimientos del día"
            onClick={() => {
              clearFilters()
              setRange(selectedISO, selectedISO)
              resetMovements()
              navigate('/movimientos')
            }}>
            <span>Movimientos</span>
            <AppIcon name="open-outline" size={16} color="currentColor" />
          </button>
        </div>
        {selectedGroups.length ? (
          <div key={selectedISO} className="calendar-detail-groups" role="region" aria-label={`Actividad del ${selectedLabel}`} tabIndex={0}>
            {selectedGroups.map(({ key, label, items }) => (
              <section key={key} data-concept={key}>
                <div className="calendar-group-heading">
                  <strong>{key === 'payment' ? 'Tarjetas por pagar' : label}</strong>
                  <strong>{formatCurrency(items.reduce((sum, item) => sum + (item.paid ? 0 : item.amount), 0))}</strong>
                </div>
                {items.map(item => item.concept === 'payment' ? (
                  <button type="button" key={item.periodKey} className="calendar-detail-row payment-link"
                    aria-haspopup="dialog" onClick={event => {
                      paymentTrigger.current = event.currentTarget
                      navigate(location.pathname + location.search, { state: { calendarPeriod: item.periodKey } })
                    }}
                    style={eventStyle(item)} data-paid={item.paid || undefined}
                    aria-label={`Ver periodo de ${eventLabel(item)}, ${formatCurrency(item.amount)}`}>
                    <i aria-hidden="true"><AppIcon name={item.paid ? 'checkmark-circle' : 'card'} size={17} color="currentColor" /></i>
                    <div className="calendar-row-name"><span>{item.label}</span>
                      {item.paid && <small>Pagado</small>}
                    </div>
                    <span>{formatCurrency(item.amount)}</span>
                    <AppIcon name="chevron-forward" size={16} color="currentColor" />
                  </button>
                ) : (
                  <CalendarMovement key={item.transaction.id} item={item} />
                ))}
              </section>
            ))}
          </div>
        ) : (
          <div className="calendar-empty" key={selectedISO}>
            <AppIcon name="calendar-outline" size={24} color="currentColor" />
            <span>{loading ? 'Cargando actividad…' : !hidden.length ? 'Sin actividad este día.' : 'Sin actividad para los conceptos visibles.'}</span>
            {!loading && hidden.length > 0 && <button type="button" onClick={() => updateHidden([])}>Mostrar todo</button>}
          </div>
        )}
      </Card>
    </div>
    {currentPeriod && <CardPeriodModal period={currentPeriod} today={today} onClose={() => navigate(-1)} />}
  </div>
}
