import { isFinancedPaymentMethod } from '@/utils/paymentMethod'
import type { CardStatement, PaymentMethod, RecurringCharge, Transaction } from '@/types'
import {
  EMPTY_HOLIDAYS,
  type HolidaySet,
  clampDay,
  daysBetween,
  parseISODate,
  startOfDay,
} from '@/utils/bankingDates'
import {
  getStatementPeriod,
  nextClosingDate,
  nextDueDate,
  type StatementPeriod,
} from '@/utils/creditCardRecommendation'
import { getCardStatementTotals } from '@/utils/cardStatementAmounts'
import { toISODate } from '@/utils/format'
import {
  buildCardPeriodGroups,
  RECURRING_PROJECTION_MONTHS,
} from '@/utils/paymentPeriods'

export interface UpcomingCardPayment {
  card: PaymentMethod
  period: StatementPeriod
  /** Saldo del estado de cuenta (siempre positivo). */
  amount: number
  minimumRemaining: number | null
  /** Días naturales desde hoy hasta la fecha límite. */
  daysUntilDue: number
  /** El corte aún no cierra: el monto todavía puede cambiar. */
  pendingClosing: boolean
  /** La fecha límite usa los días de gracia por defecto de la tarjeta. */
  estimatedDate: boolean
}

interface GetUpcomingCardPaymentsParams {
  paymentMethods: PaymentMethod[]
  transactions: Transaction[]
  recurringCharges: RecurringCharge[]
  cardStatements?: CardStatement[]
  holidays?: HolidaySet
  today?: Date
}

/**
 * Corte al que corresponde el próximo pago de la tarjeta.
 * - Si el corte más reciente aún no vence, ese es el próximo pago.
 * - Si ya venció, se avanza al siguiente corte.
 */
export function getNextPaymentPeriod(
  card: PaymentMethod,
  today: Date = new Date(),
  holidays: HolidaySet = EMPTY_HOLIDAYS
): StatementPeriod | null {
  if (!isFinancedPaymentMethod(card.type) || card.closing_day == null) return null

  const reference = startOfDay(today)
  const year = reference.getFullYear()
  const month = reference.getMonth()

  // Corte más reciente (hoy inclusive si hoy es día de corte).
  const closingThisMonth = new Date(
    year,
    month,
    clampDay(year, month, card.closing_day)
  )
  const recentClosing =
    reference.getDate() >= closingThisMonth.getDate()
      ? closingThisMonth
      : new Date(year, month - 1, clampDay(year, month - 1, card.closing_day))

  const recentDue = nextDueDate(recentClosing, card, holidays)
  const closing =
    recentDue.dueDate >= reference
      ? recentClosing
      : nextClosingDate(reference, card.closing_day)

  return getStatementPeriod(toISODate(closing), card, holidays)
}

export type CardPaymentPeriod = ReturnType<typeof getCardStatementTotals> & {
  card: PaymentMethod
  closingDate: Date
  dueDate: Date
  total: number
  statement?: CardStatement
  period?: StatementPeriod
}

/** Cargos proyectados y cortes confirmados, incluso si cambia el día de corte de la tarjeta. */
export function getCardPaymentPeriods({
  paymentMethods,
  transactions,
  recurringCharges,
  cardStatements = [],
  holidays = EMPTY_HOLIDAYS,
  today = new Date(),
}: GetUpcomingCardPaymentsParams): CardPaymentPeriod[] {
  return paymentMethods.flatMap((card) => {
    const groups = buildCardPeriodGroups({
      card, transactions, recurringCharges, paymentMethods,
      mode: 'all', bounds: {}, holidays, today,
      projectionMonths: RECURRING_PROJECTION_MONTHS,
    })
    const groupsByDate = new Map(groups.map((group) => [group.key, group]))
    const statements = cardStatements.filter((statement) => statement.payment_method_id === card.id)
    const statementsByDate = new Map(statements.map((statement) => [statement.closing_date, statement]))
    const confirmedMonths = new Set(statements.map(({ closing_date }) => closing_date.slice(0, 7)))
    const dates = new Set([...groupsByDate.keys(), ...statementsByDate.keys()])

    return [...dates].flatMap((date) => {
      const statement = statementsByDate.get(date)
      // Un cambio al día de corte puede recalcular el mismo mes con otra fecha.
      if (!statement && confirmedMonths.has(date.slice(0, 7))) return []
      const group = groupsByDate.get(date)
      const closingDate = group?.period.closingDate ?? parseISODate(date)
      const dueDate = statement ? parseISODate(statement.due_date) : group?.period.dueDate
      const total = statement?.amount_due ?? Math.max(0, -(group?.total ?? 0))
      if (!closingDate || !dueDate || (!statement && total <= 0)) return []

      return [{
        card, closingDate, dueDate, total, statement, period: group?.period,
        ...getCardStatementTotals(statement ?? { amount_due: total, payments: [] }),
      }]
    })
  }).sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
}

/** Conserva los vencidos bajo seguimiento y el vencido más reciente de cada tarjeta sin seguimiento. */
export function getOverdueCardPaymentPeriods(periods: CardPaymentPeriod[], today: Date): CardPaymentPeriod[] {
  const reference = startOfDay(today)
  const firstTracked = new Map<string, Date>()
  const latestOverdue = new Map<string, CardPaymentPeriod>()

  for (const period of periods) {
    const { card, closingDate, dueDate, statement } = period
    const first = firstTracked.get(card.id)
    if (statement && (!first || closingDate < first)) firstTracked.set(card.id, closingDate)

    const latest = latestOverdue.get(card.id)
    if (dueDate < reference && (!latest || closingDate > latest.closingDate)) {
      latestOverdue.set(card.id, period)
    }
  }

  return periods.filter((period) => {
    if (period.remaining <= 0 || period.dueDate >= reference) return false
    if (period.statement) return true
    // Los cortes anteriores al seguimiento quedan en el historial sin confirmar.
    const first = firstTracked.get(period.card.id)
    return first ? period.closingDate >= first : latestOverdue.get(period.card.id) === period
  })
}

/** Siguiente corte con saldo por tarjeta y, si se solicitan, los vencidos. */
export function getUpcomingCardPayments(
  params: GetUpcomingCardPaymentsParams & { includeOverdue?: boolean }
): UpcomingCardPayment[] {
  const { today = new Date(), holidays = EMPTY_HOLIDAYS, includeOverdue = false } = params
  const reference = startOfDay(today)
  const periods = getCardPaymentPeriods({ ...params, today })
  const overdue = new Set(includeOverdue ? getOverdueCardPaymentPeriods(periods, reference) : [])
  const upcomingCards = new Set<string>()

  return periods.flatMap((payment) => {
    const { card, closingDate, dueDate, remaining, statement } = payment
    const isPastDue = dueDate < reference
    if (remaining <= 0 || (isPastDue ? !overdue.has(payment) : upcomingCards.has(card.id))) return []

    const firstPeriod = !isPastDue && !statement ? getNextPaymentPeriod(card, reference, holidays) : null
    const period = payment.period ?? (statement ? getStatementPeriod(
      statement.closing_date, { ...card, closing_day: closingDate.getDate() }, holidays
    ) : null)
    if (!period) return []
    if (firstPeriod && closingDate >= new Date(
      firstPeriod.closingDate.getFullYear(), firstPeriod.closingDate.getMonth() + 6, 1
    )) return []

    if (!isPastDue) upcomingCards.add(card.id)
    return [{
      card,
      period: {
        ...period,
        key: toISODate(closingDate),
        closingDate,
        dueDate,
      },
      amount: remaining,
      minimumRemaining: payment.minimumRemaining,
      daysUntilDue: daysBetween(reference, dueDate),
      pendingClosing: closingDate > reference,
      estimatedDate: !statement && period.estimated,
    }]
  })
}
