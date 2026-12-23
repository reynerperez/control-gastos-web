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
  carried: number
  confirmed: boolean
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

/** Último cierre del calendario de la tarjeta, incluido hoy aunque no tenga movimientos. */
function mostRecentClosing(reference: Date, closingDay: number): Date {
  const year = reference.getFullYear()
  const month = reference.getMonth()
  const day = clampDay(year, month, closingDay)
  return reference.getDate() >= day
    ? new Date(year, month, day)
    : new Date(year, month - 1, clampDay(year, month - 1, closingDay))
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
  const recentClosing = mostRecentClosing(reference, card.closing_day)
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
  financed: boolean
  carried: number
  absorbed: boolean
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
  const reference = startOfDay(today)
  return paymentMethods.flatMap((card) => {
    const groups = buildCardPeriodGroups({
      card, transactions, recurringCharges, paymentMethods,
      mode: 'all', bounds: {}, holidays, today,
      projectionMonths: RECURRING_PROJECTION_MONTHS,
    })
    // Solo estimamos los dos últimos ciclos cerrados y los que siguen en curso o proyectados.
    // El historial guardado se incorpora aparte, sin límite de antigüedad.
    const recent = card.closing_day == null ? null : mostRecentClosing(today, card.closing_day)
    const earliest = recent && new Date(recent.getFullYear(), recent.getMonth() - 1, 1)
    const statements = cardStatements.filter((statement) => statement.payment_method_id === card.id)
    const statementsByDate = new Map(statements.map((statement) => [statement.closing_date, statement]))
    const groupsByDate = new Map(groups
      .filter(group => statementsByDate.has(group.key) || (earliest && group.period.closingDate >= earliest))
      .map(group => [group.key, group]))
    const confirmedMonths = new Set(statements.map(({ closing_date }) => closing_date.slice(0, 7)))
    const dates = new Set([...groupsByDate.keys(), ...statementsByDate.keys()])

    // El total del banco ya incluye cualquier deuda anterior. Solo el último
    // corte confirmado puede aportar saldo a una estimación, nunca a otra confirmación.
    const latest = [...statementsByDate.keys()].sort().at(-1)
    const source = latest && statementsByDate.get(latest)
    let carryPeriod: StatementPeriod | null = null
    let balance = 0
    if (source && card.closing_day != null && source.due_date < toISODate(reference)) {
      const totals = getCardStatementTotals(source)
      const closing = parseISODate(source.closing_date)
      if (closing && totals.minimumRemaining === 0 && totals.remaining > 0) {
        const following = new Date(closing.getFullYear(), closing.getMonth() + 1, 1)
        const target = nextClosingDate(earliest && earliest > following ? earliest : following, card.closing_day)
        carryPeriod = getStatementPeriod(toISODate(target), card, holidays)
        if (carryPeriod) {
          dates.add(carryPeriod.key)
          balance = totals.remaining
        }
      }
    }

    return [...dates].flatMap((date) => {
      const statement = statementsByDate.get(date)
      // Un cambio al día de corte puede recalcular el mismo mes con otra fecha.
      if (!statement && confirmedMonths.has(date.slice(0, 7))) return []
      const group = groupsByDate.get(date)
      const period = group?.period ?? (carryPeriod?.key === date ? carryPeriod : undefined)
      const closingDate = period?.closingDate ?? parseISODate(date)
      const dueDate = statement ? parseISODate(statement.due_date) : period?.dueDate
      const carried = !statement && carryPeriod?.key === date ? balance : 0
      const charges = Math.max(0, -(group?.total ?? 0))
      const total = statement?.amount_due ?? (Math.round(charges * 100) + Math.round(carried * 100)) / 100
      if (!closingDate || !dueDate || (!statement && total <= 0)) return []

      const totals = getCardStatementTotals(statement ?? { amount_due: total, payments: [] })
      return [{
        card, closingDate, dueDate, total, statement, period, carried,
        // Un mínimo explícitamente incumplido sigue requiriendo revisión.
        absorbed: !!statement && date !== latest && totals.remaining > 0 && totals.paid > 0 &&
          (totals.minimumRemaining == null || totals.minimumRemaining === 0),
        ...totals,
        financed: dueDate < reference && totals.remaining > 0 && totals.minimumRemaining === 0,
      }]
    })
  }).sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
}

/** Siguiente corte con saldo por tarjeta y, si se solicitan, los vencidos. */
export function getUpcomingCardPayments(
  params: GetUpcomingCardPaymentsParams & { includeOverdue?: boolean }
): UpcomingCardPayment[] {
  const { today = new Date(), holidays = EMPTY_HOLIDAYS, includeOverdue = false } = params
  const reference = startOfDay(today)
  const periods = getCardPaymentPeriods({ ...params, today })
  const upcomingCards = new Set<string>()

  return periods.flatMap((payment) => {
    const { card, closingDate, dueDate, remaining, statement } = payment
    const isPastDue = dueDate < reference
    if (payment.absorbed || payment.financed || remaining <= 0 || (isPastDue ? !includeOverdue : upcomingCards.has(card.id))) return []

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
      carried: payment.carried,
      confirmed: Boolean(statement),
      minimumRemaining: payment.minimumRemaining,
      daysUntilDue: daysBetween(reference, dueDate),
      pendingClosing: closingDate > reference,
      estimatedDate: !statement && period.estimated,
    }]
  })
}
