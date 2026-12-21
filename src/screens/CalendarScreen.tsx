import { Fragment, type CSSProperties, useMemo, useState } from 'react'
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { AppIcon } from '@/components/ui/Icon'
import { useFilters } from '@/contexts/FiltersContext'
import { usePeriod } from '@/contexts/PeriodContext'
import { Text } from 'tamagui'
import { Card } from '@/components/ui/Card'
import { getPaymentMethodColor } from '@/constants/webTheme'
import { spacing } from '@/constants/theme'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useToday } from '@/hooks/useToday'
import { useData } from '@/hooks/useData'
import { useMovementLedger } from '@/hooks/useMovementLedger'
import { addMonths, formatCurrency, formatDateLabel, formatMonthLabel, startOfMonth, toISODate } from '@/utils/format'
import { parseISODate } from '@/utils/bankingDates'
import { cardPaymentLink } from '@/utils/cardPaymentLinks'
import { formatPaymentMethodName } from '@/utils/paymentMethod'
import { getCardPaymentPeriods } from '@/utils/upcomingCardPayments'

const concepts = [
  { key: 'payment', label: 'Pagos de tarjetas' },
  { key: 'income', label: 'Ingresos' },
  { key: 'expense', label: 'Gastos' },
] as const
type Concept = typeof concepts[number]['key']
type CalendarEvent = { concept: Concept; amount: number; label: string; href?: string; paid?: boolean; color?: string }
const eventStyle = ({ color }: CalendarEvent) => color ? { '--concept': color } as CSSProperties : undefined
const preference = 'calendario.conceptosOcultos'
const eventLabel = (event: CalendarEvent) => event.paid ? `${event.label} · Pagado` : event.label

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
  const navigate = useNavigate()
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
    const periods = getCardPaymentPeriods({ paymentMethods, transactions, recurringCharges, cardStatements, holidays, today })
    for (const { card, closingDate, dueDate, total, paid, remaining, statement, period } of periods) {
      const settled = paid > 0 && remaining === 0
      if (!settled && remaining <= 0) continue
      add(toISODate(dueDate), {
        concept: 'payment',
        color: getPaymentMethodColor(card.type),
        amount: settled ? total || paid : remaining,
        href: cardPaymentLink(card.id, closingDate),
        label: formatPaymentMethodName(card) + (!statement && period?.estimated ? ' · Fecha estimada' : ''),
        paid: settled,
      })
    }
    return result
  }, [entries, transactions, paymentMethods, recurringCharges, cardStatements, holidays, today])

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
  const selectedGroups = visible.flatMap((concept) => {
    const items = selectedEvents.filter(event => event.concept === concept.key)
    return items.length ? [{ ...concept, items }] : []
  })
  const weekday = selected.toLocaleDateString('es-MX', { weekday: 'long' })
  const selectedLabel = formatDateLabel(selectedISO)
  return <div className="calendar-layout" style={{ '--weeks': weeks } as CSSProperties}>
    <div className="calendar-layout-grid">
      <div className="calendar-toolbar">
        <div className="calendar-navigation">
          <strong aria-live="polite">{formatMonthLabel(month)}</strong>
          <div className="calendar-month-actions">
            <button type="button" aria-label="Mes anterior" onClick={() => setSelected(addMonths(month, -1))}>
              <AppIcon name="chevron-back" size={16} color="currentColor" />
            </button>
            <button type="button" aria-label="Hoy" onClick={() => setSelected(today)}>Hoy</button>
            <button type="button" aria-label="Mes siguiente" onClick={() => setSelected(addMonths(month, 1))}>
              <AppIcon name="chevron-forward" size={16} color="currentColor" />
            </button>
          </div>
        </div>
        <div className="calendar-filters" role="group" aria-label="Mostrar en el calendario">
          {concepts.map(({ key, label }) => <label key={key} data-concept={key}>
            <input type="checkbox" checked={!hidden.includes(key)} onChange={() => toggle(key)} />
            {label}
          </label>)}
        </div>
      </div>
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
              dateTime={iso} title={formatDateLabel(iso)} aria-current={iso === todayISO ? 'date' : undefined}
              style={position}>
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
            const markers = [0, 1, 2].flatMap(index => [payments[index], incomes[index]].filter(Boolean))
              .slice(0, markerCount > 3 ? 2 : 3)
            const hiddenMarkers = markerCount - markers.length
            return <button key={iso} className="calendar-day" onClick={() => setSelected(date)}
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
              {[{ concept: 'income', items: incomes }, { concept: 'payment', items: payments }].map(({ concept, items }) => (
                <Fragment key={concept}>
                  {items.slice(0, 3).map((item, index) => (
                    <span key={index} className={`calendar-event calendar-card-${concept}`} style={eventStyle(item)} data-paid={item.paid || undefined}>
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
      <Card className="calendar-day-details" noPadding minWidth={0}>
        <div className="calendar-detail-heading">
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
                  <strong>{key === 'payment' ? 'Tarjetas · Por pagar' : label}</strong>
                  <strong>{formatCurrency(items.reduce((sum, item) => sum + (item.paid ? 0 : item.amount), 0))}</strong>
                </div>
                {items.map((item, index) => item.href ? (
                  <Link key={item.href} to={item.href} className="calendar-detail-row payment-link"
                    style={eventStyle(item)} data-paid={item.paid || undefined}
                    aria-label={`Ver periodo de ${eventLabel(item)}, ${formatCurrency(item.amount)}`}>
                    <span>{item.label}</span>
                    {item.paid && <small>Pagado</small>}
                    <span>{formatCurrency(item.amount)}</span>
                    <AppIcon name="chevron-forward" size={16} color="currentColor" />
                  </Link>
                ) : (
                  <div key={index} className="calendar-detail-row" style={eventStyle(item)}>
                    <span>{eventLabel(item)}</span>
                    <span>{formatCurrency(item.amount)}</span>
                  </div>
                ))}
              </section>
            ))}
          </div>
        ) : (
          <div className="calendar-empty">
            <AppIcon name="calendar-outline" size={24} color="currentColor" />
            <span>{loading ? 'Cargando actividad…' : visible.length ? 'Sin actividad para los conceptos visibles.' : 'Activa un concepto para ver su actividad.'}</span>
          </div>
        )}
      </Card>
    </div>
  </div>
}
