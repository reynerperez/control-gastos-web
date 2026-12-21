import { toISODate } from '@/utils/format'

export function cardPaymentLink(cardId: string, closing: Date) {
  const params = new URLSearchParams({ vista: 'pagos', tarjeta: cardId, corte: toISODate(closing) })
  return `/compromisos?${params}`
}

const dates = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })

export function paymentPeriodLabel(start: Date, end: Date) {
  return dates.formatRange(start, end)
}
