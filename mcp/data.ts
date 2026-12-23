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

export async function readHousehold(db: SupabaseClient, request: Request) {
  const {
    data: { user },
  } = await db.auth.getUser()
  if (!user) throw Error()
  async function membership() {
    const { data } = await db
      .from('household_members')
      .select('household_id')
      .eq('user_id', user!.id)
      .order('joined_at')
      .limit(1)
      .single()
    if (!data?.household_id) throw Error()
    return data.household_id as string
  }
  const household = await membership()
  const [categories, methods] = await Promise.all([
    loadHistory<Category>((a, b) =>
      db
        .from('categories')
        .select('*', { count: 'exact' })
        .eq('household_id', household)
        .order('id')
        .range(a, b),
    ),
    loadHistory<PaymentMethod>((a, b) =>
      db
        .from('payment_methods')
        .select('*', { count: 'exact' })
        .eq('household_id', household)
        .order('id')
        .range(a, b),
    ),
  ])
  if (!categories || !methods) throw Error()
  const now = new Date()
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
      ? loadHistory<OperationPayment & { operation: Operation }>((a, b) => {
          const query = db
            .from('transactions')
            .select(
              operationId
                ? '*,operation:operations(id,date,amount,type,merchant,created_at,details:operation_details(id,category_id,description,quantity,unit_price))'
                : '*,operation:operations(id,date,amount,type,merchant,created_at,details:operation_details(id,category_id,quantity,unit_price))',
              { count: 'exact' },
            )
            .eq('household_id', household)
          if (cardId) query.eq('payment_method_id', cardId)
          if (operationId) query.eq('operation_id', operationId)
          if (plans) query.eq('purchase_type', 'installments')
          return query.order('created_at', { ascending: false }).order('id', { ascending: false }).range(a, b)
        })
      : [],
    history || plans || recurring
      ? loadHistory<{ id: string; holiday_date: string }>((a, b) =>
          db
            .from('holidays')
            .select('id,holiday_date', { count: 'exact' })
            .eq('country_code', 'MX')
            .order('id')
            .range(a, b),
        )
      : [],
    month
      ? loadHistory<Pick<Budget, 'id' | 'category_id' | 'amount'>>((a, b) =>
          db
            .from('budgets')
            .select('id,category_id,amount', { count: 'exact' })
            .eq('household_id', household)
            .eq('month', month + '-01')
            .order('id')
            .range(a, b),
        )
      : [],
    recurring
      ? loadHistory<RecurringCharge>((a, b) => {
          const query = db
            .from('recurring_charges')
            .select('*', { count: 'exact' })
            .eq('household_id', household)
          if (cardId) query.eq('payment_method_id', cardId)
          return query.order('name').order('id').range(a, b)
        })
      : [],
    (cards || plans) && selectedMethods.length
      ? loadHistory<CardStatement & { id: string }>(async (a, b) => {
          // La clave del estado de cuenta combina tarjeta y corte.
          const result = await db
            .from('card_statements')
            .select(
              'payment_method_id,closing_date,due_date,amount_due,minimum_payment,payments:card_payments(id,amount,paid_on)',
              { count: 'exact' },
            )
            .in(
              'payment_method_id',
              selectedMethods.map((m) => m.id),
            )
            .order('payment_method_id')
            .order('closing_date')
            .range(a, b)
          return {
            ...result,
            data: result.data?.map((s) => ({ ...s, id: s.payment_method_id + ':' + s.closing_date })) ?? null,
          }
        })
      : [],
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
  if ((await membership()) !== household || (await db.auth.getUser()).data.user?.id !== user.id) throw Error()
  return { context, entries, budgets, charges, statements, transactions, methods, holidays, now }
}
