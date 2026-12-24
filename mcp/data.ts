import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  Budget,
  CardStatement,
  RecurringCharge,
  Category,
  Operation,
  OperationPayment,
  PaymentMethod,
} from '@/types'
import { assembleTransactions } from '@/utils/assembleTransactions'
import { loadHistory } from '@/utils/loadHistory'
import { buildMovementEntries } from '@/utils/movementLedger'
import { toISODate } from '@/utils/format'

export type Request =
  | { cards: true; methodId?: string }
  | 'context'
  | 'history'
  | 'installments'
  | 'recurring'
  | { month: string }
  | { operationId: string }

export async function verifiedHousehold(db: SupabaseClient) {
  async function identity() {
    const { data, error } = await db.rpc('mcp_read', { p_resource: 'identity' })
    const member = Array.isArray(data) && data.length === 1 ? data[0] : null
    if (error || typeof member?.user_id !== 'string' || typeof member.household_id !== 'string') throw Error()
    return member
  }
  const first = await identity()
  return async () => {
    const last = await identity()
    if (first.household_id !== last.household_id || first.user_id !== last.user_id) throw Error()
  }
}

export async function readHousehold(db: SupabaseClient, request: Request, now = new Date()) {
  const verify = await verifiedHousehold(db)
  function read<T extends { id: string }>(resource: string, id?: string, month?: string) {
    return loadHistory<T>((a, b) =>
      db.rpc('mcp_read', { p_resource: resource, p_id: id, p_month: month }, { count: 'exact' }).range(a, b),
    )
  }
  const [categories, methods] = await Promise.all([
    read<Category>('categories'),
    read<PaymentMethod>('payment_methods'),
  ])
  if (!categories || !methods) throw Error()
  const context = {
    today: toISODate(now),
    currency: 'MXN',
    categories: categories.map(({ id, name, type, archived }) => ({ id, name, type, archived })),
    methods: methods.map(({ id, name, type, last_four_digits, closing_day }) => ({
      id,
      name,
      type,
      last_four_digits,
      closing_day,
    })),
  }
  const month = typeof request === 'object' && 'month' in request ? request.month : undefined
  const operationId =
    typeof request === 'object' && 'operationId' in request ? request.operationId : undefined
  const history = request === 'history' || !!month
  const plans = request === 'installments'
  const cards = typeof request === 'object' && 'cards' in request
  const cardId = cards ? request.methodId : undefined
  const selectedMethods = cardId ? methods.filter((m) => m.id === cardId) : methods
  const recurring = cards || request === 'recurring'
  const [rows, calendar, budgets, charges, statements] = await Promise.all([
    cards || history || plans || operationId
      ? read<OperationPayment & { operation: Operation }>(
          operationId ? 'operation' : plans ? 'installments' : 'transactions', operationId ?? cardId,
        )
      : [],
    history || plans || recurring ? read<{ id: string; holiday_date: string }>('holidays') : [],
    month ? read<Pick<Budget, 'id' | 'category_id' | 'amount'>>('budgets', undefined, month + '-01') : [],
    recurring ? read<RecurringCharge>('recurring_charges', cardId) : [],
    (cards || plans) && selectedMethods.length ? read<CardStatement & { id: string }>('card_statements', cardId) : [],
  ])
  if (
    !rows ||
    !calendar ||
    !budgets ||
    !charges ||
    !statements ||
    rows.some((r) => !r.operation || !Array.isArray(r.operation.details))
  )
    throw Error()
  const holidays = new Set(calendar.map((d) => d.holiday_date))
  const transactions = assembleTransactions(rows, categories)
  const entries = history
    ? buildMovementEntries({
        transactions,
        paymentMethods: methods,
        today: now,
        holidays,
        includeMsiPurchaseInfo: false,
      })
    : []
  await verify()
  return { context, entries, budgets, charges, statements, transactions, methods, holidays, now }
}
