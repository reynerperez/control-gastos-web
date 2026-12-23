import type { CardStatement } from '@/types'
import { parseISODate } from './bankingDates'
import { addMonths, startOfMonth } from '@/utils/format'
import type { InstallmentPlan } from '@/utils/installments'

export function confirmedDates(statements: CardStatement[]) {
  return new Map(statements.map(item => [item.payment_method_id + ':' + item.closing_date, parseISODate(item.due_date)]))
}

/** Suma los vencimientos programados, incluso los que ya pasaron dentro del mes. */
export function getMonthlyInstallmentSummary(plans: InstallmentPlan[], month: Date, confirmed = new Map<string, Date | null>()) {
  const firstDay = startOfMonth(month)
  const nextMonth = addMonths(firstDay, 1)
  let cents = 0
  let count = 0

  for (const plan of plans) {
    const settledAt = plan.transaction.installments_settled_at
    const settlementDate = settledAt ? new Date(settledAt) : null

    for (const installment of plan.installments) {
      const { amount } = installment
      const dueDate = confirmed.get(plan.method.id + ':' + installment.periodKey) ?? installment.dueDate
      if (dueDate < firstDay || dueDate >= nextMonth) continue
      // La liquidación anticipada cancela los vencimientos posteriores.
      if (settlementDate && dueDate > settlementDate) continue

      cents += Math.round(amount * 100)
      count += 1
    }
  }

  return { amount: cents / 100, count }
}
