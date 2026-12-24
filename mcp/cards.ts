import type { CardStatement, Transaction } from '@/types'
import { getCardStatementTotals } from '@/utils/cardStatementAmounts'
import { addDays } from '@/utils/bankingDates'
import { getStatementPeriod } from '@/utils/creditCardRecommendation'
import { isFinancedPaymentMethod } from '@/utils/financing'
import { toISODate } from '@/utils/format'
import { getTransactionDisplayAmount, isInstallmentTransaction } from '@/utils/installments'
import { buildCardPeriodGroups } from '@/utils/paymentPeriods'
import { getCardPaymentPeriods, getUpcomingCardPayments } from '@/utils/upcomingCardPayments'
import type { readHousehold } from './data'

type Data = Awaited<ReturnType<typeof readHousehold>>
const cents = (value: number) => Math.round(value * 100)

function inputs(data: Data, id?: string) {
  return {
    paymentMethods: data.methods.filter((m) => isFinancedPaymentMethod(m.type) && (!id || m.id === id)),
    transactions: data.transactions,
    recurringCharges: data.charges,
    cardStatements: data.statements,
    holidays: data.holidays,
    today: data.now,
  }
}

function statementInfo(s?: CardStatement) {
  if (!s) return null
  return {
    amount_due_cents: cents(s.amount_due),
    minimum_cents: s.minimum_payment == null ? null : cents(s.minimum_payment),
    payments: s.payments.map((p) => ({ id: p.id, paid_on: p.paid_on, cents: cents(p.amount) })),
    paid_cents: cents(getCardStatementTotals(s).paid),
  }
}

export function upcoming(data: Data, f: { payment_method_id?: string; include_overdue: boolean }) {
  const params = inputs(data, f.payment_method_id)
  return getUpcomingCardPayments({ ...params, includeOverdue: f.include_overdue }).map((p) => {
    const statement = data.statements.find(
      (s) => s.payment_method_id === p.card.id && s.closing_date === p.period.key,
    )
    return {
      payment_method_id: p.card.id,
      name: p.card.name,
      closing_date: p.period.key,
      due_date: toISODate(p.period.dueDate),
      days_until_due: p.daysUntilDue,
      due_status: p.daysUntilDue < 0 ? 'vencido' : p.daysUntilDue === 0 ? 'hoy' : 'futuro',
      closing_pending: p.pendingClosing,
      date_source: p.confirmed ? 'confirmed' : p.estimatedDate ? 'estimated' : 'calculated',
      amount_source: p.confirmed ? 'confirmed' : 'estimated',
      remaining_cents: cents(p.amount),
      carried_cents: cents(p.carried),
      minimum_remaining_cents: p.minimumRemaining == null ? null : cents(p.minimumRemaining),
      statement: statementInfo(statement),
    }
  })
}

function line(t: Transaction, adjacent = false) {
  const msi = isInstallmentTransaction(t)
  return {
    kind: adjacent ? 'adjacent' : msi ? 'installment' : t.type,
    operation_id: t.operation_id,
    payment_id: t.id,
    date: t.date,
    merchant: t.merchant,
    type: t.type,
    installment: msi ? 1 : undefined,
    installments_count: msi ? t.installments_count : undefined,
    cents: cents(getTransactionDisplayAmount(t)),
  }
}

export function cardPeriod(
  data: Data,
  f: { payment_method_id: string; closing_date?: string; boundary_days: number },
) {
  const params = inputs(data, f.payment_method_id)
  const card = params.paymentMethods[0]
  if (!card) return { found: false, reason: 'Tarjeta no disponible.', lines: [] }
  const groups = buildCardPeriodGroups({ ...params, card, mode: 'all', bounds: {} })
  const statements = data.statements.filter((s) => s.payment_method_id === card.id)
  const confirmedMonths = new Set(statements.map((s) => s.closing_date.slice(0, 7)))
  const unconfirmed = groups.map((g) => g.key).filter((d) => !confirmedMonths.has(d.slice(0, 7)))
  const dates = [...unconfirmed, ...statements.map((s) => s.closing_date)].sort().reverse()
  const key = f.closing_date ?? dates.find((d) => d <= data.context.today)
  const group = groups.find((g) => g.key === key)
  const statement = statements.find((s) => s.closing_date === key)
  const period = key ? getStatementPeriod(key, card, data.holidays) : null
  if (!key || (!statement && (confirmedMonths.has(key.slice(0, 7)) || (!group && period?.key !== key))))
    return { found: false, reason: 'Corte no identificado.', available_dates: dates.slice(0, 12), lines: [] }
  const payment = getCardPaymentPeriods(params).find((p) => toISODate(p.closingDate) === key)
  // Un corte guardado puede preceder a un cambio de calendario de la tarjeta.
  const matches = period && period.key === key
  const start = matches ? toISODate(period.startDate) : null
  const adjacent: ReturnType<typeof line>[] = []
  if (matches && start && f.boundary_days) {
    const before = toISODate(addDays(period.startDate, -f.boundary_days))
    const after = toISODate(addDays(period.closingDate, f.boundary_days))
    for (const t of data.transactions) {
      if (
        t.payment_method_id === card.id &&
        ((t.date >= before && t.date < start) || (t.date > key && t.date <= after))
      )
        adjacent.push(line(t, true))
    }
  }
  const recorded = (group?.transactions ?? []).map((t) => line(t))
  const quotas = (group?.installmentLines ?? []).map((l) => ({
    ...line(l.transaction),
    installment: l.installment.number,
    cents: cents(l.amount),
  }))
  const projected = (group?.recurringLines ?? []).map((l) => ({
    kind: 'projection',
    charge_id: l.charge.id,
    name: l.label,
    date: l.occurrence.occurrenceDate,
    cents: cents(l.amount),
  }))
  const lines = [...recorded, ...quotas, ...projected, ...adjacent]
  const remaining = payment?.remaining
  const minimum = payment?.minimumRemaining
  return {
    found: true,
    payment_method_id: card.id,
    closing_date: key,
    start_date: start,
    calendar_matches: !!matches,
    warning: matches
      ? undefined
      : 'El calendario actual no reproduce este cierre. No se puede confirmar el intervalo ni conciliar automáticamente.',
    amount_source: statement ? 'confirmed' : payment ? 'estimated' : null,
    due_date:
      statement?.due_date ??
      (group ? toISODate(group.period.dueDate) : period ? toISODate(period.dueDate) : null),
    date_source: statement ? 'confirmed' : (group?.period ?? period)?.estimated ? 'estimated' : 'calculated',
    statement: statementInfo(statement),
    remaining_cents: remaining == null ? null : cents(remaining),
    minimum_remaining_cents: minimum == null ? null : cents(minimum),
    carried_cents: cents(payment?.carried ?? 0),
    absorbed: payment?.absorbed ?? false,
    financed: payment?.financed ?? false,
    registered_net_cents: matches
      ? [...recorded, ...quotas].reduce((n, r) => n + (r.type === 'income' ? -r.cents : r.cents), 0)
      : null,
    projected_recurring_cents: projected.reduce((n, r) => n + r.cents, 0),
    lines,
  }
}
