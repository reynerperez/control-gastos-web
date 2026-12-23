import type { PeriodBounds, PeriodMode } from '@/contexts/PeriodContext'
import { getEntryCategoryAmounts, type MovementEntry } from './movementLedger'
import { addMonths, endOfMonth, toISODate } from './format'

export type CategorySpend = {
  id: string
  label: string
  color?: string
  value: number
  items: { entry: MovementEntry; amount: number }[]
}

export const weekdayIndex = (date: string) => (new Date(date).getUTCDay() + 6) % 7

export function summarizePeriod(entries: MovementEntry[]) {
  const expenses: MovementEntry[] = []
  const incomes: MovementEntry[] = []
  const categories = new Map<string, CategorySpend>()
  const weekdays = Array<number>(7).fill(0)
  const dates = new Map<string, number>()
  let peakDay = { date: '', amount: 0 }
  let income = 0
  let expense = 0
  let installments = 0

  for (const entry of entries) {
    if (!entry.counted) continue
    const amount = entry.displayAmount
    if (entry.transaction.type === 'income') {
      incomes.push(entry)
      income += amount
      continue
    }
    expenses.push(entry)
    expense += amount
    if (entry.kind === 'msi-installment') installments += amount
    weekdays[weekdayIndex(entry.date)] += amount
    const daily = (dates.get(entry.date) ?? 0) + amount
    dates.set(entry.date, daily)
    if (daily > peakDay.amount) peakDay = { date: entry.date, amount: daily }

    const allocations = getEntryCategoryAmounts(entry)
    const missing = amount - allocations.reduce((sum, part) => sum + part.amount, 0)
    if (missing >= 0.005) allocations.push({ categoryId: null, category: null, amount: missing })
    for (const part of allocations) {
      if (part.amount <= 0) continue
      const id = part.categoryId ?? 'none'
      let group = categories.get(id)
      if (!group) {
        group = { id, label: part.category?.name ?? 'Sin categoría', color: part.category?.color, value: 0, items: [] }
        categories.set(id, group)
      }
      group.value += part.amount
      // Un ticket puede repetir categoría en varios renglones.
      const last = group.items.at(-1)
      if (last?.entry === entry) last.amount += part.amount
      else group.items.push({ entry, amount: part.amount })
    }
  }

  return {
    expenses, incomes, income, expense, balance: income - expense, installments, weekdays, peakDay, spendingDays: dates.size,
    categories: [...categories.values()].sort((a, b) => b.value - a.value),
  }
}

const dayMs = 86400000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function currentWeekExpenses(entries: MovementEntry[], today: Date) {
  const date = toISODate(today)
  const monday = Date.parse(date) - weekdayIndex(date) * dayMs
  const dates = Array.from({ length: 7 }, (_, i) => iso(monday + i * dayMs))
  const expenses = entries.filter(entry => entry.counted && entry.transaction.type === 'expense'
    && entry.date >= dates[0] && entry.date <= dates[6])
  const values = Array<number>(7).fill(0)
  for (const entry of expenses) values[weekdayIndex(entry.date)] += entry.displayAmount
  return { dates, expenses, values }
}

export const monthDayIndex = (date: string) => Number(date.slice(8, 10)) - 1

export function monthDayExpenses(expenses: MovementEntry[], bounds: PeriodBounds) {
  // En rangos de varios meses, el día 1 agrupa todos los primeros de mes.
  const { start, end } = bounds
  const singleMonth = start && end && start.slice(0, 7) === end.slice(0, 7)
  const count = singleMonth ? new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).getUTCDate() : 31
  const values = Array<number>(count).fill(0)
  for (const entry of expenses) values[monthDayIndex(entry.date)] += entry.displayAmount
  return values
}

export function compareExpenses(entries: MovementEntry[], mode: PeriodMode, bounds: PeriodBounds, today: Date) {
  const { start, end } = bounds
  const now = toISODate(today)
  if (!start || !end || start > now || mode === 'all') return null

  // Excluye fechas futuras de la comparación, incluidas las parcialidades programadas.
  let through = end < now ? end : now
  let previousStart: string
  let previousEnd: string
  if (mode === 'month') {
    const [year, month] = start.split('-').map(Number)
    const previous = addMonths(new Date(year, month - 1, 1), -1)
    previousStart = toISODate(previous)
    previousEnd = toISODate(endOfMonth(previous))
    if (through < end) {
      const day = Math.min(today.getDate(), endOfMonth(previous).getDate()).toString().padStart(2, '0')
      through = start.slice(0, 8) + day
      previousEnd = previousStart.slice(0, 8) + day
    }
  } else {
    previousEnd = iso(Date.parse(start) - dayMs)
    previousStart = iso(Date.parse(previousEnd) - (Date.parse(through) - Date.parse(start)))
  }

  const currentEntries: MovementEntry[] = []
  const previousEntries: MovementEntry[] = []
  let current = 0
  let previous = 0
  for (const entry of entries) {
    if (!entry.counted || entry.transaction.type !== 'expense') continue
    if (entry.date >= start && entry.date <= through) {
      currentEntries.push(entry)
      current += entry.displayAmount
    }
    if (entry.date >= previousStart && entry.date <= previousEnd) {
      previousEntries.push(entry)
      previous += entry.displayAmount
    }
  }
  return { currentEntries, previousEntries, current, previous, start, through, previousStart, previousEnd }
}

type Comparison = NonNullable<ReturnType<typeof compareExpenses>>

function merchantGroups(entries: MovementEntry[]) {
  const groups = new Map<string, CategorySpend>()
  for (const entry of entries) {
    const label = entry.transaction.merchant?.trim().replace(/\s+/g, ' ')
    if (!label) continue
    const id = label.toLocaleLowerCase('es-MX')
    const group = groups.get(id) ?? { id, label, value: 0, items: [] as CategorySpend['items'] }
    group.value += entry.displayAmount
    group.items.push({ entry, amount: entry.displayAmount })
    groups.set(id, group)
  }
  return groups
}

function breakdown(group?: CategorySpend) {
  const items = group?.items ?? []
  const operations = new Set(items.map(({ entry: { transaction } }) =>
    transaction.operation_id ?? transaction.operation?.id ?? transaction.id))
  const total = Math.round((group?.value ?? 0) * 100) / 100
  // Una mensualidad no equivale a una visita al comercio.
  const purchases = items.some(({ entry }) => entry.kind !== 'transaction') ? null : operations.size
  return { items, total, purchases, average: purchases ? total / purchases : null }
}

/** Una sola variación en la dirección del cambio neto. Nunca sumar categorías y comercios entre sí. */
export function explainExpenses(comparison: Comparison) {
  const { current, previous, currentEntries, previousEntries } = comparison
  const net = Math.round(current * 100) - Math.round(previous * 100)
  if (!net || !previous || !current) return null
  const categories = (entries: MovementEntry[]) => new Map(summarizePeriod(entries).categories
    .filter(group => group.id !== 'none' && group.label !== 'Sin categoría')
    .map(group => [group.id, group]))
  const candidates = [
    { kind: 'category', now: categories(currentEntries), before: categories(previousEntries) },
    { kind: 'merchant', now: merchantGroups(currentEntries), before: merchantGroups(previousEntries) },
  ] as const
  let best: { kind: 'category' | 'merchant'; label: string; delta: number; now?: CategorySpend; before?: CategorySpend } | null = null
  for (const groups of candidates) {
    for (const id of new Set([...groups.now.keys(), ...groups.before.keys()])) {
      const now = groups.now.get(id)
      const before = groups.before.get(id)
      const delta = (Math.round((now?.value ?? 0) * 100) - Math.round((before?.value ?? 0) * 100)) / 100
      if (delta * net <= 0) continue
      // En un empate preferimos el comercio si se puede comparar su frecuencia.
      if (best && (Math.abs(delta) < Math.abs(best.delta) ||
        (Math.abs(delta) === Math.abs(best.delta) && !(groups.kind === 'merchant' && now && before && best.kind === 'category')))) continue
      best = { kind: groups.kind, label: (now ?? before!).label, delta, now, before }
    }
  }
  if (!best) return null
  return { ...best, now: breakdown(best.now), before: breakdown(best.before) }
}
