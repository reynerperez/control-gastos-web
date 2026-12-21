import { palette } from '@/constants/webTheme'
import type { Transaction } from '@/types'
import { formatNumber } from './format'
import { capitalizeLabel, getTransactionLabel } from './text'
import { getTransactionBreakdown, hasVisibleBreakdown } from './transactionBreakdown'

type CategoryAppearance = { name: string; icon: string; color: string }

const uncategorized = { name: 'Sin categoría', icon: 'pricetag', color: palette.muted }

export function getMovementPresentation(
  transaction: Transaction,
  fallback?: CategoryAppearance,
  fallbackTitle?: string,
) {
  const isIncome = transaction.type === 'income'
  const category = transaction.details?.[0]?.category ?? fallback ?? (
    isIncome
      ? { name: 'Ingreso', icon: 'cash', color: palette.income }
      : { name: 'Gasto', icon: 'pricetag', color: palette.expense }
  )

  if (!hasVisibleBreakdown(transaction)) {
    return {
      ...getTransactionLabel(transaction, fallbackTitle ?? category.name),
      category,
      categoryLabel: category.name,
      breakdown: null,
    }
  }

  const details = getTransactionBreakdown(transaction)
  const frequencies = new Map<string | null, { category: CategoryAppearance; count: number }>()
  for (const detail of details) {
    const frequency = frequencies.get(detail.category_id)
    if (frequency) frequency.count += 1
    else frequencies.set(detail.category_id, { category: detail.category ?? uncategorized, count: 1 })
  }

  // En caso de empate, se respeta el orden de aparición en el ticket.
  const categories = [...frequencies.values()]
    .sort((a, b) => b.count - a.count)
    .map((entry) => entry.category)
  const main = categories[0]
  const otherCategories = categories.length - 1
  const title = capitalizeLabel(transaction.operation?.merchant ?? transaction.merchant ?? '') || 'Sin comercio'

  return {
    title,
    secondary: '',
    label: title,
    category: main,
    categoryLabel: otherCategories ? `${main.name} +${formatNumber(otherCategories)}` : main.name,
    breakdown: { details, categories },
  }
}
