import type { Operation, OperationDetail, TransactionType } from '@/types'

export type HistorySuggestion = {
  label: string
  detail?: OperationDetail
}

export type HistoryScope = {
  type: TransactionType
  field: 'merchant' | 'concept'
  merchant?: string
  excludeId?: string
}

function normalize(value: string) {
  return value.trim().replace(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

export function getHistorySuggestions(
  operations: Operation[],
  value: string,
  { type, field, merchant = '', excludeId }: HistoryScope,
): HistorySuggestion[] {
  const query = normalize(value)
  const selectedMerchant = normalize(merchant)
  const candidates = new Map<string, {
    suggestion: HistorySuggestion
    match: number
    sameMerchant: boolean
    count: number
    latest: string
  }>()

  for (const operation of operations) {
    if (operation.type !== type || operation.id === excludeId) continue
    const sameMerchant = field === 'concept' && !!selectedMerchant &&
      normalize(operation.merchant ?? '') === selectedMerchant
    const latest = operation.date + operation.created_at
    const entries = field === 'merchant'
      ? [{ label: operation.merchant?.trim() ?? '' }]
      : operation.details.map((detail) => ({ label: detail.description?.trim() ?? '', detail }))
    const seen = new Set<string>()

    // Cada movimiento cuenta una vez por sugerencia, aunque repita un concepto.
    for (const suggestion of entries) {
      const key = normalize(suggestion.label)
      if (!key || !key.includes(query) || seen.has(key)) continue
      seen.add(key)
      const previous = candidates.get(key)
      if (!previous || (sameMerchant && !previous.sameMerchant)) {
        candidates.set(key, { suggestion, match: key.startsWith(query) ? 0 : 1, sameMerchant, count: 1, latest })
      } else if (sameMerchant === previous.sameMerchant) {
        previous.count++
        if (latest > previous.latest) {
          previous.latest = latest
          previous.suggestion = suggestion
        }
      }
    }
  }

  return [...candidates.values()]
    .sort((a, b) => a.match - b.match || Number(b.sameMerchant) - Number(a.sameMerchant) ||
      b.count - a.count || b.latest.localeCompare(a.latest) ||
      a.suggestion.label.localeCompare(b.suggestion.label, 'es'))
    .slice(0, 6)
    .map(({ suggestion }) => suggestion)
}
