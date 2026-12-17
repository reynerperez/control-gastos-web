import type { CardStatement } from '@/types'

export function getCardStatementTotals(statement: Pick<CardStatement, 'amount_due' | 'minimum_payment' | 'payments'>) {
  const totalCents = Math.round(statement.amount_due * 100)
  const paidCents = statement.payments.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0)
  return {
    paid: paidCents / 100,
    remaining: Math.max(0, totalCents - paidCents) / 100,
    minimumRemaining: statement.minimum_payment == null
      ? null
      : Math.max(0, Math.round(statement.minimum_payment * 100) - paidCents) / 100,
  }
}
