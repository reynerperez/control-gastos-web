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

export function summarizePeriod(entries: MovementEntry[]) {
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
      income += amount
      continue
    }
    expense += amount
    if (entry.kind === 'msi-installment') installments += amount
    weekdays[(new Date(entry.date).getUTCDay() + 6) % 7] += amount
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
    income, expense, balance: income - expense, installments, weekdays, peakDay, spendingDays: dates.size,
    categories: [...categories.values()].sort((a, b) => b.value - a.value),
  }
}

const dayMs = 86400000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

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

  let current = 0
  let previous = 0
  for (const entry of entries) {
    if (!entry.counted || entry.transaction.type !== 'expense') continue
    if (entry.date >= start && entry.date <= through) current += entry.displayAmount
    if (entry.date >= previousStart && entry.date <= previousEnd) previous += entry.displayAmount
  }
  return { current, previous, start, through, previousStart, previousEnd }
}
