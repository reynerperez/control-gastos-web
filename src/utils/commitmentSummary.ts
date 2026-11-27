import { addMonths, startOfMonth } from '@/utils/format'
import type { InstallmentPlan } from '@/utils/installments'

/** Suma los vencimientos programados, incluso los que ya pasaron dentro del mes. */
export function getMonthlyInstallmentSummary(plans: InstallmentPlan[], month: Date) {
  const firstDay = startOfMonth(month)
  const nextMonth = addMonths(firstDay, 1)
  let cents = 0
  let count = 0

  for (const plan of plans) {
    const settledAt = plan.transaction.installments_settled_at
    const settlementDate = settledAt ? new Date(settledAt) : null

    for (const installment of plan.installments) {
      const { dueDate, amount } = installment
      if (dueDate < firstDay || dueDate >= nextMonth) continue
      // La liquidación anticipada cancela los vencimientos posteriores.
      if (settlementDate && dueDate > settlementDate) continue

      cents += Math.round(amount * 100)
      count += 1
    }
  }

  return { amount: cents / 100, count }
}
