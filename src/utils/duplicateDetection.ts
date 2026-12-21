import type { Operation, SplitPayment, TransactionType } from '@/types'

export const duplicateRules = {
  amount: { exact: 35, withinPeso: 25, withinPercent: 15, maxCents: 500 },
  date: [25, 18, 10, 5],
  merchant: [[100, 20], [90, 17], [80, 13], [70, 8]],
  payment: { exact: 10, partial: 5 },
  concept: { similarity: 90, points: 5 },
  category: 5,
  thresholds: { review: 70, warn: 80, confirm: 90 },
} as const

type Draft = {
  type: TransactionType
  date: string
  amountCents: number
  merchant: string
  concept: string
  categoryId: string | null
  payments: Pick<SplitPayment, 'method_id' | 'amount'>[]
  details?: Operation['details']
  excludeId?: string
}

const normalize = (text: string | null) => (text ?? '').normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const merchantName = (text: string | null) => normalize(text).replace(/\bwal mart\b/g, 'walmart')

/** Similitud de Levenshtein en escala 0–100. Se conserva una sola fila de la matriz. */
function similarity(a: string, b: string) {
  if (!a || !b) return 0
  if (a === b) return 100
  const length = Math.max(a.length, b.length)
  if (Math.min(a.length, b.length) < length * 0.7) return 0
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const previous = row[j]
      row[j] = Math.min(previous + 1, row[j - 1] + 1, diagonal + Number(a[i - 1] !== b[j - 1]))
      diagonal = previous
    }
  }
  return (length - row[b.length]) * 100 / length
}

function merchantScore(a: string, b: string) {
  const ordered = (text: string) => text.split(' ').sort().join(' ')
  const score = Math.max(similarity(a, b), similarity(ordered(a), ordered(b)))
  return duplicateRules.merchant.find(([minimum]) => score >= minimum)?.[1] ?? 0
}

function paymentScore(payments: Draft['payments'], operation: Operation) {
  const existing = operation.transactions
  const common = payments.some(p => existing.some(t => t.payment_method_id === p.method_id))
  if (!common) return 0
  const { exact, partial } = duplicateRules.payment
  if (payments.length === 1 && existing.length === 1) return exact
  const key = (id: string, amount: number) => id + ':' + Math.round(amount * 100)
  const saved = existing.map(p => key(p.payment_method_id, p.amount)).sort()
  const draft = payments.map(p => key(p.method_id, p.amount)).sort()
  return saved.length === draft.length && draft.every((p, i) => p === saved[i]) ? exact : partial
}

export function duplicateLevel(score: number): 'confirm' | 'warn' | 'review' | 'none' {
  const { confirm, warn, review } = duplicateRules.thresholds
  return score >= confirm ? 'confirm' : score >= warn ? 'warn' : score >= review ? 'review' : 'none'
}

function compare(draft: Draft, operation: Operation, days: number) {
  const { amount, date, concept, category, payment } = duplicateRules
  const saved = Math.round(operation.amount * 100)
  const delta = Math.abs(draft.amountCents - saved)
  const amountPoints = delta === 0 ? amount.exact : delta <= 100 ? amount.withinPeso
    : delta <= amount.maxCents && delta * 100 <= saved ? amount.withinPercent : 0
  if (!amountPoints) return null

  const a = merchantName(draft.merchant)
  const b = merchantName(operation.merchant)
  const merchantPoints = merchantScore(a, b)
  const paymentPoints = paymentScore(draft.payments, operation)
  const items = draft.details ?? [{ description: draft.concept, category_id: draft.categoryId }]
  const sameConcept = items.some(detail => {
    const description = normalize(detail.description)
    return description && operation.details.some(item =>
      similarity(description, normalize(item.description)) >= concept.similarity)
  })
  const sameCategory = items.some(detail => detail.category_id &&
    operation.details.some(item => item.category_id === detail.category_id))
  const score = amountPoints + date[days] + merchantPoints + paymentPoints +
    (sameConcept ? concept.points : 0) + (sameCategory ? category : 0)
  const level = duplicateLevel(score)
  if (level === 'none') return null
  const reasons = [delta ? 'monto similar' : 'mismo monto', days ? 'fecha cercana' : 'misma fecha']
  if (merchantPoints) reasons.push(a === b ? 'mismo comercio' : 'comercio similar')
  if (paymentPoints) reasons.push(paymentPoints === payment.exact ? 'mismo pago' : 'método en común')
  if (sameConcept) reasons.push('concepto similar')
  if (sameCategory) reasons.push('misma categoría')
  // Dos comercios explícitos y distintos nunca interrumpen la captura.
  return { operation, score, level, reasons, differentMerchants: !!(a && b && !merchantPoints) }
}

const day = (iso: string) => Date.parse(iso + 'T00:00:00Z') / 86400000

/** Índice del hogar actual. Solo compara operaciones reales, nunca proyecciones. */
function operationIndex() {
  const buckets = new Map<string, Operation[]>()
  function add(operation: Operation) {
    const key = operation.type + day(operation.date)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(operation)
    else buckets.set(key, [operation])
  }
  function find(draft: Draft) {
    const matches: NonNullable<ReturnType<typeof compare>>[] = []
    const center = day(draft.date)
    const radius = duplicateRules.date.length - 1
    for (let offset = -radius; offset <= radius; offset++) {
      for (const candidate of buckets.get(draft.type + (center + offset)) ?? []) {
        if (candidate.id === draft.excludeId) continue
        const match = compare(draft, candidate, Math.abs(offset))
        if (match) matches.push(match)
      }
    }
    return matches.sort((a, b) => b.score - a.score)
  }
  return { add, find }
}

export function indexOperations(operations: Operation[]) {
  const index = operationIndex()
  operations.forEach(index.add)
  return index.find
}

export function captureWarning(find: ReturnType<typeof indexOperations>, draft: Draft) {
  if (!(draft.amountCents > 0) || !draft.date || !(draft.merchant.trim() || draft.concept.trim())) return
  return find(draft).find(match => !match.differentMerchants && match.level !== 'review')
}

/** Reproduce cada alta contra las anteriores. Cada par se evalúa una sola vez. */
export function findDuplicatePairs(operations: Operation[]) {
  const index = operationIndex()
  const ordered = [...new Map(operations.map(op => [op.id, op])).values()]
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  const pairs = ordered.flatMap(second => {
    const matches = index.find({
      type: second.type, date: second.date, amountCents: Math.round(second.amount * 100),
      merchant: second.merchant ?? '', concept: '', categoryId: null, details: second.details,
      payments: second.transactions.map(p => ({ method_id: p.payment_method_id, amount: p.amount })),
    })
    index.add(second)
    return matches.filter(match => match.operation.household_id === second.household_id)
      .map(({ operation: first, ...match }) => ({
        ...match, first, second, key: first.id + ':' + second.id,
      }))
  })
  return pairs.sort((a, b) => b.score - a.score || b.second.date.localeCompare(a.second.date))
}

export type DuplicatePair = ReturnType<typeof findDuplicatePairs>[number]
