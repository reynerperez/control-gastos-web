import type { CardStatement, PaymentMethod, RecurringCharge } from '@/types'
import { confirmedDates, getMonthlyInstallmentSummary } from './commitmentSummary'
import type { HolidaySet } from './bankingDates'
import { summarizePeriod, type compareExpenses } from './dashboardInsights'
import { addMonths, endOfMonth, formatCurrency, formatMonthLabel, toISODate, toMonthKey } from './format'
import type { InstallmentPlan } from './installments'
import { getRecurringOccurrences } from './recurringCharges'

type Amounts = { label: string; current: number; previous: number }
export type ChartSeries = {
  title: string
  legend: string[]
  columns: string[]
  rows: string[][]
} & (
  | { view: 'pace'; points: { label: string; current: number | null; previous: number | null }[] }
  | { view: 'drivers'; points: (Amounts & { up: number | null; down: number | null })[] }
  | { view: 'plans'; points: { label: string; monthly: number; recurring: number }[] }
)

type Comparison = NonNullable<ReturnType<typeof compareExpenses>>
const cents = (amount: number) => Math.round(amount * 100)
const difference = (a: number, b: number) => (a > b ? '+' : '') + formatCurrency((cents(a) - cents(b)) / 100)
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000

export function spendingPace(comparison: Comparison): ChartSeries {
  const { start, through, previousStart, previousEnd } = comparison
  const last = daysBetween(start, through)
  const previousLast = daysBetween(previousStart, previousEnd)
  const length = Math.max(last, previousLast) + 1
  // Para rangos largos, conservar el acumulado al cierre de cada tramo.
  const step = Math.ceil(length / 31)
  function totals(entries: Comparison['currentEntries'], from: string) {
    const buckets = Array<number>(Math.ceil(length / step)).fill(0)
    for (const item of entries) buckets[Math.floor(daysBetween(from, item.date) / step)] += cents(item.displayAmount)
    let sum = 0
    return buckets.map(value => (sum += value) / 100)
  }
  const current = totals(comparison.currentEntries, start)
  const previous = totals(comparison.previousEntries, previousStart)
  const points = current.map((value, index) => ({
    label: String(Math.min(length, (index + 1) * step)),
    current: index * step <= last ? value : null,
    previous: index * step <= previousLast ? previous[index] : null,
  }))
  return {
    view: 'pace', title: 'Gasto acumulado por día del periodo', points,
    legend: ['Seleccionado', 'Anterior'], columns: ['Día', 'Actual', 'Anterior', 'Cambio'],
    rows: points.map(({ label, current, previous }) => [label, current == null ? '—' : formatCurrency(current),
      previous == null ? '—' : formatCurrency(previous),
      current == null || previous == null ? '—' : difference(current, previous)]),
  }
}

export function categoryChanges(comparison: Comparison): ChartSeries {
  const groups = new Map<string, Amounts>()
  for (const key of ['current', 'previous'] as const) {
    for (const category of summarizePeriod(comparison[`${key}Entries`]).categories) {
      const row = groups.get(category.id) ?? { label: category.label, current: 0, previous: 0 }
      row[key] = cents(category.value) / 100
      groups.set(category.id, row)
    }
  }
  const changes = [...groups.values()].map(row => {
    const delta = (cents(row.current) - cents(row.previous)) / 100
    return { ...row, delta, up: delta > 0 ? delta : null, down: delta < 0 ? delta : null }
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
  return {
    view: 'drivers', title: 'Cambio de gasto por categoría', legend: ['Aumentó', 'Disminuyó'],
    points: changes.filter(row => row.delta).slice(0, 5),
    columns: ['Categoría', 'Actual', 'Anterior', 'Cambio'],
    rows: changes.map(row => [row.label, formatCurrency(row.current), formatCurrency(row.previous), difference(row.current, row.previous)]),
  }
}

export function scheduledPayments(plans: InstallmentPlan[], charges: RecurringCharge[], methods: PaymentMethod[],
  statements: CardStatement[], today: Date, holidays: HolidaySet): ChartSeries {
  const months = Array.from({ length: 6 }, (_, i) => addMonths(today, i))
  const confirmed = confirmedDates(statements)
  const byMonth = new Map(months.map(date => [toMonthKey(date), {
    label: formatMonthLabel(date).slice(0, 3), monthly: getMonthlyInstallmentSummary(plans, date, confirmed).amount, recurring: 0,
  }]))
  // Los cortes confirmados corrigen la fecha de pago. Su importe ya incluye
  // las compras, por lo que nunca se suma como un compromiso adicional.
  const from = toISODate(addMonths(today, -2))
  const to = toISODate(endOfMonth(addMonths(today, 6)))
  for (const charge of charges) {
    const method = charge.payment_method ?? methods.find(m => m.id === charge.payment_method_id)
    for (const item of getRecurringOccurrences(charge, method, from, to, holidays)) {
      const date = confirmed.get(charge.payment_method_id + ':' + item.periodKey) ?? item.dueDate
      const month = byMonth.get(toMonthKey(date))
      if (month) month.recurring += cents(item.amount)
    }
  }
  const points = [...byMonth.values()].map(row => ({
    label: row.label, monthly: row.monthly, recurring: row.recurring / 100,
  }))
  return {
    view: 'plans', title: 'Pagos programados de ' + formatMonthLabel(months[0]) + ' a ' + formatMonthLabel(months[5]),
    points, legend: ['MSI', 'Recurrentes'], columns: ['Mes', 'MSI', 'Recurrentes', 'Total'],
    rows: points.map(row => [row.label, formatCurrency(row.monthly), formatCurrency(row.recurring),
      formatCurrency(row.monthly + row.recurring)]),
  }
}
