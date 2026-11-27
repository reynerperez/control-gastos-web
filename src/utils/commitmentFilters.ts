import type { RecurringCharge } from '@/types'
import { toISODate } from '@/utils/format'
import type { InstallmentPlan } from '@/utils/installments'

export type CommitmentOrder = 'date-asc' | 'date-desc' | 'end-asc' | 'end-desc'

export const DEFAULT_COMMITMENT_ORDER: CommitmentOrder = 'date-desc'

type CommitmentGroups = {
  activePlans: InstallmentPlan[]
  previousPlans: InstallmentPlan[]
  recurringCharges: RecurringCharge[]
}

function sortByDate<T>(items: T[], getDate: (item: T) => string | null, ascending: boolean) {
  return items.sort((a, b) => {
    const first = getDate(a)
    const second = getDate(b)
    // Los compromisos sin fecha de término quedan al final en ambos sentidos.
    if (first === null) return second === null ? 0 : 1
    if (second === null) return -1
    return ascending ? first.localeCompare(second) : second.localeCompare(first)
  })
}

function getPlanEndDate(plan: InstallmentPlan) {
  const settledAt = plan.transaction.installments_settled_at
  const lastDueDate = plan.installments.at(-1)?.dueDate
  if (settledAt) return toISODate(new Date(settledAt))
  return lastDueDate ? toISODate(lastDueDate) : null
}

export function getVisibleCommitments(
  groups: CommitmentGroups,
  selectedCards: string[],
  order: CommitmentOrder
): CommitmentGroups {
  const cardIds = new Set(selectedCards)
  const matchesCard = (id: string | null) => cardIds.size === 0 || (id !== null && cardIds.has(id))
  const activePlans = groups.activePlans.filter((plan) => matchesCard(plan.method.id))
  const previousPlans = groups.previousPlans.filter((plan) => matchesCard(plan.method.id))
  const recurringCharges = groups.recurringCharges.filter((charge) => matchesCard(charge.payment_method_id))
  const byEnd = order.startsWith('end-')
  const ascending = order.endsWith('-asc')
  const planDate = byEnd ? getPlanEndDate : (plan: InstallmentPlan) => plan.transaction.date
  sortByDate(activePlans, planDate, ascending)
  sortByDate(previousPlans, planDate, ascending)
  sortByDate(recurringCharges, (charge) => byEnd ? charge.end_date : charge.start_date, ascending)

  return { activePlans, previousPlans, recurringCharges }
}
