export type ReviewPayment = { paid_on: string; amount_cents: number }
export type StatementExpense = {
  operation_id: string
  amount_cents: number
  date: string
  description: string | null
  category_id?: string | null
  category_name: string | null
  evidence: string
  before: {
    merchant: string | null
    amount_cents: number
    date: string
    description: string | null
    category_id?: string | null
    category_name: string | null
  }
}
export type StatementChange = {
  kind: 'statement'
  payment_method_id: string
  closing_date: string
  due_date: string
  amount_cents: number
  minimum_cents: number
  observed_remaining_cents?: number
  before: {
    name: string
    amount_cents: number
    minimum_cents: number | null
    due_date: string
    payments: (ReviewPayment & { id: string })[]
  }
  expenses: StatementExpense[]
  add_payments: ReviewPayment[]
  remove_payment_ids: string[]
  evidence: string
}

export function statementImpact(change: StatementChange) {
  const sum = (items: ReviewPayment[]) => items.reduce((n, p) => n + p.amount_cents, 0)
  const retained = change.before.payments.filter(p => !change.remove_payment_ids.includes(p.id))
  const paid = sum(retained) + sum(change.add_payments)
  const balance = change.amount_cents - paid
  return {
    previous: Math.max(0, change.before.amount_cents - sum(change.before.payments)),
    balance,
    minimum: Math.max(0, change.minimum_cents - paid),
    difference: change.observed_remaining_cents == null ? null : balance - change.observed_remaining_cents,
  }
}
