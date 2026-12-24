import { toISODate } from '@/utils/format'
import { savings } from './analytics'
import type { readHousehold } from './data'

type Context = Awaited<ReturnType<typeof readHousehold>>['context']
type Totals = {
  from: string
  to: string
  includes_future: boolean
  categories: { category_id: string | null; cents: number }[]
  income_cents: number
  expense_cents: number
  distinct_expense_operations: number
}

export function monthToDate(today: string) {
  const [year, month, day] = today.split('-').map(Number)
  const last = new Date(year, month - 1, 0)
  const end = new Date(year, month - 2, Math.min(day, last.getDate()))
  return {
    period: { from: today.slice(0, 8) + '01', to: today },
    previous: { from: toISODate(new Date(year, month - 2, 1)), to: toISODate(end) },
  }
}

// Unificar por ID antes de mostrar nombres. Incluir categorías que desaparecieron.
export function compactSummary(context: Context, current: Totals, previous?: Totals, simulateCategories = false) {
  const names = new Map(context.categories.map((c) => [c.id, c.name]))
  const amounts = (s?: Totals) => new Map(s?.categories.map((c) => [c.category_id, c.cents]))
  const now = amounts(current)
  const before = amounts(previous)
  const rows = [...new Set([...now.keys(), ...before.keys()])]
    .map((id) => {
      const amount = now.get(id) ?? 0
      const prior = before.get(id) ?? 0
      return {
        category: id === null ? 'Sin categoría' : (names.get(id) ?? 'Categoría desconocida'),
        cents: amount,
        previous_cents: previous && prior,
        change: previous && (amount > prior ? 'aumento' : amount < prior ? 'disminución' : 'sin cambio'),
        delta_cents: previous && amount - prior,
        scenarios: simulateCategories && amount > 0 ? savings(amount).scenarios : undefined,
      }
    })
    .sort((a, b) => (b.delta_cents ?? b.cents) - (a.delta_cents ?? a.cents))
  const totals = ({ categories: _, ...rest }: Totals) => rest
  return {
    current: totals(current),
    previous: previous && totals(previous),
    expense_delta_cents: previous && current.expense_cents - previous.expense_cents,
    categories: rows,
    note: simulateCategories
      ? 'Para recortar solo una categoría usa sus propios escenarios. La simulación global abarca todas.'
      : undefined,
  }
}
