import { cardPaymentLink } from '@/utils/cardPaymentLinks'
import { toISODate } from '@/utils/format'
import type { CardPaymentPeriod } from '@/utils/upcomingCardPayments'

/** Usa el día local del hogar, no la fecha UTC del servidor. */
export function closingReminder(householdId: string, localDay: string, period: CardPaymentPeriod) {
  if (period.statement || period.remaining <= 0 || toISODate(period.closingDate) !== localDay) return null

  return {
    title: 'Hoy es tu fecha de corte',
    body: 'Revisa tu estado de cuenta y confirma el corte en Compromisos.',
    data: { url: cardPaymentLink(period.card.id, period.closingDate) },
    tag: `closing:${householdId}:${period.card.id}:${localDay}`,
  }
}
