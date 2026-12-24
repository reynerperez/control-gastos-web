import type { upcoming } from './cards'
import type { readHousehold } from './data'

type Context = Awaited<ReturnType<typeof readHousehold>>['context']
type CategoryFilter = { category_id?: string; category_name?: string; type?: 'income' | 'expense' }

function normalize(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function resolveCategory(context: Context, filter: CategoryFilter) {
  if (!filter.category_name) return { category_id: filter.category_id }
  if (filter.category_id) return { error: 'Usa solo category_name o category_id.' }
  const query = normalize(filter.category_name)
  if (!query) return { error: 'Indica un nombre de categoría válido.' }
  const categories = context.categories.filter((c) => !filter.type || c.type === filter.type)
  const aliases = ['despensa', 'supermercado', 'supermercados', 'super']
  let matches = categories.filter((c) => normalize(c.name) === query)
  if (!matches.length && aliases.includes(query)) {
    matches = categories.filter((c) => aliases.includes(normalize(c.name)))
  }
  if (!matches.length) matches = categories.filter((c) => normalize(c.name).includes(query))
  if (matches.length !== 1)
    return {
      error: matches.length
        ? 'Categoría ambigua. Pide una elección.'
        : 'Categoría no encontrada. Consulta las categorías disponibles.',
      options: matches.map(({ id, name, type }) => ({ id, name, type })),
    }
  return { category_id: matches[0].id, matched_category: matches[0].name }
}

export function savings(base: number) {
  return {
    kind: 'Simulación hipotética sobre el gasto registrado, no una predicción',
    base_cents: base,
    scenarios: [5, 10, 20].map((percent) => {
      const saved = Math.round((base * percent) / 100)
      return { percent, savings_cents: saved, after_cents: base - saved }
    }),
  }
}

// Cada corte ya incluye los arrastres aplicables y descuenta los abonos.
export function paymentTotals(rows: ReturnType<typeof upcoming>) {
  function group(items: typeof rows) {
    const confirmed = items.reduce((n, r) => n + (r.amount_source === 'confirmed' ? r.remaining_cents : 0), 0)
    const estimated = items.reduce((n, r) => n + (r.amount_source === 'estimated' ? r.remaining_cents : 0), 0)
    return { confirmed_cents: confirmed, estimated_cents: estimated, total_cents: confirmed + estimated }
  }
  const months = [...new Set(rows.map((r) => r.due_date.slice(0, 7)))].sort()
  const totals = group(rows)
  const overdue = rows.reduce((n, r) => n + (r.days_until_due < 0 ? r.remaining_cents : 0), 0)
  const today = rows.reduce((n, r) => n + (r.days_until_due === 0 ? r.remaining_cents : 0), 0)
  return {
    ...totals,
    overdue_cents: overdue,
    due_today_cents: today,
    future_cents: totals.total_cents - overdue - today,
    after_paying_overdue_cents: totals.total_cents - overdue,
    by_due_month: months.map((month) => ({
      month,
      ...group(rows.filter((r) => r.due_date.startsWith(month))),
    })),
  }
}
