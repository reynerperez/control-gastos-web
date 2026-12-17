import { describe, expect, it } from 'vitest'

import type { CardStatement, PaymentMethod, Transaction } from '@/types'
import { getInstallmentPlan } from '@/utils/installments'
import { getCardPaymentPeriods, getUpcomingCardPayments } from '@/utils/upcomingCardPayments'

const card = (id: string, closingDay: number): PaymentMethod => ({
  id,
  user_id: 'u',
  name: id,
  type: 'credit',
  closing_day: closingDay,
  grace_days: 20,
  grace_days_type: 'natural',
  cardholder_name: null,
  created_at: '',
})

const makeTransaction = (
  id: string,
  date: string,
  amount: number,
  paymentMethodId: string
): Transaction => ({
  id,
  user_id: 'u',
  amount,
  type: 'expense',
  breakdown_status: 'completed',
  payment_method_id: paymentMethodId,
  merchant: id,
  note: null,
  date,
  latitude: null,
  longitude: null,
  created_at: '',
  purchase_type: 'one_time',
})

describe('getUpcomingCardPayments', () => {
  it('usa el corte más reciente cuando su fecha límite aún no vence', () => {
    const cardA = card('A', 15)
    const transactions = [
      makeTransaction('oct10', '2026-10-10', 300, cardA.id),
      makeTransaction('oct20', '2026-10-20', 450, cardA.id),
    ]

    const payments = getUpcomingCardPayments({
      paymentMethods: [cardA],
      transactions,
      recurringCharges: [],
      today: new Date(2026, 9, 19), // 19 oct 2026
    })

    expect(payments).toHaveLength(1)
    expect(payments[0].period.key).toBe('2026-10-15')
    expect(payments[0].amount).toBe(300)
    expect(payments[0].daysUntilDue).toBe(16) // 4 nov 2026
    expect(payments[0].pendingClosing).toBe(false)
  })

  it('avanza al siguiente corte cuando la fecha límite ya venció', () => {
    const cardA = card('A', 15)
    const transactions = [
      makeTransaction('oct10', '2026-10-10', 300, cardA.id),
      makeTransaction('oct20', '2026-10-20', 450, cardA.id),
    ]

    const payments = getUpcomingCardPayments({
      paymentMethods: [cardA],
      transactions,
      recurringCharges: [],
      today: new Date(2026, 10, 5), // 5 nov 2026; el pago del 4 nov ya pasó
    })

    expect(payments).toHaveLength(1)
    expect(payments[0].period.key).toBe('2026-11-15')
    expect(payments[0].amount).toBe(450)
    expect(payments[0].pendingClosing).toBe(true)
    // 15 nov + 20 días = sábado 5 dic → se recorre al lunes 7 dic.
    expect(payments[0].period.dueDate).toEqual(new Date(2026, 11, 7))
  })

  it('salta un corte en $0 y muestra el siguiente con saldo', () => {
    const cardA = card('A', 15)
    const transactions = [makeTransaction('nov10', '2026-11-10', 300, cardA.id)]

    const payments = getUpcomingCardPayments({
      paymentMethods: [cardA],
      transactions,
      recurringCharges: [],
      today: new Date(2026, 10, 4), // día de pago del corte 15 oct (sin cargos)
    })

    expect(payments).toHaveLength(1)
    expect(payments[0].period.key).toBe('2026-11-15')
    expect(payments[0].amount).toBe(300)
    expect(payments[0].pendingClosing).toBe(true)
  })

  it.each(['credit', 'departmental'] as const)('calcula el próximo pago con día fijo de una tarjeta %s', (type) => {
    const fixed: PaymentMethod = {
      ...card('F', 9),
      type,
      due_day: 9,
      grace_days: null,
      grace_days_type: undefined,
    }
    const transactions = [makeTransaction('sep15', '2026-09-15', 300, fixed.id)]

    const payments = getUpcomingCardPayments({
      paymentMethods: [fixed],
      transactions,
      recurringCharges: [],
      today: new Date(2026, 9, 19), // 19 oct 2026
    })

    expect(payments).toHaveLength(1)
    expect(payments[0].period.key).toBe('2026-10-09')
    expect(payments[0].period.dueDate).toEqual(new Date(2026, 10, 9))
    expect(payments[0].period.dueDateMode).toBe('fixed_day')
    expect(payments[0].daysUntilDue).toBe(21)
  })

  it('ordena por fecha límite y omite tarjetas sin cargos', () => {
    const cardA = card('A', 15) // paga 4 nov
    const cardB = card('B', 20) // paga 9 nov
    const cardC = card('C', 10) // sin movimientos

    const payments = getUpcomingCardPayments({
      paymentMethods: [cardB, cardC, cardA],
      transactions: [
        makeTransaction('a', '2026-10-10', 100, cardA.id),
        makeTransaction('b', '2026-10-12', 200, cardB.id),
      ],
      recurringCharges: [],
      today: new Date(2026, 9, 19),
    })

    expect(payments.map((payment) => payment.card.id)).toEqual(['A', 'B'])
    expect(payments.map((payment) => payment.amount)).toEqual([100, 200])
  })
})


describe('abonos por corte de tarjeta', () => {
  const method = card('A', 15)
  const first = makeTransaction('compra', '2026-10-10', 1000, method.id)
  const next = makeTransaction('siguiente', '2026-10-20', 450, method.id)
  const statement: CardStatement = {
    payment_method_id: method.id,
    closing_date: '2026-10-15',
    due_date: '2026-11-03',
    amount_due: 900,
    payments: [{ id: 'a', amount: 600.25, paid_on: '2026-10-19' }],
  }

  it('aplica un abono por fecha de corte y usa el importe confirmado', () => {
    const upcoming = getUpcomingCardPayments({
      paymentMethods: [method],
      transactions: [first, next],
      recurringCharges: [],
      cardStatements: [statement],
      today: new Date(2026, 9, 20),
    })
    expect(upcoming[0]).toMatchObject({ amount: 299.75, minimumRemaining: null, period: { key: '2026-10-15' } })
    expect(upcoming[0].period.dueDate).toEqual(new Date(2026, 10, 3))
  })

  it('descuenta los abonos del mínimo y conserva el saldo del corte cuando se cubre', () => {
    const params = {
      paymentMethods: [method], transactions: [first], recurringCharges: [], today: new Date(2026, 9, 21),
    }
    const cut = { ...statement, minimum_payment: 600.30 }
    const [partial] = getUpcomingCardPayments({ ...params, cardStatements: [cut] })
    expect(partial).toMatchObject({ minimumRemaining: 0.05, amount: 299.75 })

    const [covered] = getUpcomingCardPayments({
      ...params,
      cardStatements: [{ ...cut, payments: [...cut.payments, { id: 'b', amount: 0.06, paid_on: '2026-10-20' }] }],
    })
    expect(covered).toMatchObject({ minimumRemaining: 0, amount: 299.69 })
  })

  it('conserva un corte con su fecha y pagos al cambiar el día de corte', () => {
    const periods = getCardPaymentPeriods({
      paymentMethods: [{ ...method, closing_day: 18 }],
      transactions: [first],
      recurringCharges: [],
      cardStatements: [statement],
      today: new Date(2026, 10, 10),
    })
    expect(periods).toHaveLength(1)
    expect(periods[0]).toMatchObject({ paid: 600.25, remaining: 299.75 })
    expect(periods[0].closingDate).toEqual(new Date(2026, 9, 15))
  })

  it('omite el corte pagado y conserva íntegro el saldo del siguiente', () => {
    const upcoming = getUpcomingCardPayments({
      paymentMethods: [method],
      transactions: [first, next],
      recurringCharges: [],
      cardStatements: [{
        ...statement,
        payments: [...statement.payments, { id: 'b', amount: 299.75, paid_on: '2026-10-20' }],
      }],
      today: new Date(2026, 9, 21),
    })
    expect(upcoming[0]).toMatchObject({ amount: 450, period: { key: '2026-11-15' } })
  })

  it('muestra el vencido más reciente sin seguimiento junto al próximo corte de la misma tarjeta', () => {
    const payments = getUpcomingCardPayments({
      paymentMethods: [method],
      transactions: [makeTransaction('septiembre', '2026-09-10', 200, method.id), first, next],
      recurringCharges: [],
      includeOverdue: true,
      today: new Date(2026, 10, 20),
    })
    expect(payments.map((payment) => [payment.period.key, payment.amount])).toEqual([
      ['2026-10-15', 1000],
      ['2026-11-15', 450],
    ])
    expect(payments[0].daysUntilDue).toBeLessThan(0)
  })

  it('muestra el saldo parcial vencido y quita el corte cuando se cubre', () => {
    const params = {
      paymentMethods: [method],
      transactions: [first, next],
      recurringCharges: [],
      includeOverdue: true,
      today: new Date(2026, 10, 20),
    }
    const partial = getUpcomingCardPayments({ ...params, cardStatements: [statement] })
    expect(partial[0]).toMatchObject({ amount: 299.75, period: { key: '2026-10-15' } })
    expect(partial[0].daysUntilDue).toBeLessThan(0)

    const paid = getUpcomingCardPayments({
      ...params,
      cardStatements: [{
        ...statement, payments: [...statement.payments, { id: 'b', amount: 299.75, paid_on: '2026-11-20' }],
      }],
    })
    expect(paid.map((payment) => payment.period.key)).toEqual(['2026-11-15'])
  })

  it('conserva varios cortes vencidos a partir del primer corte confirmado', () => {
    const payments = getUpcomingCardPayments({
      paymentMethods: [method],
      transactions: [first, next],
      recurringCharges: [],
      cardStatements: [statement],
      includeOverdue: true,
      today: new Date(2026, 11, 10),
    })
    expect(payments.map((payment) => [payment.period.key, payment.amount])).toEqual([
      ['2026-10-15', 299.75],
      ['2026-11-15', 450],
    ])
    expect(payments.every((payment) => payment.daysUntilDue < 0)).toBe(true)
  })

  it('usa la confirmación del corte para las parcialidades bajo seguimiento', () => {
    const installmentPurchase: Transaction = {
      ...first, amount: 300, purchase_type: 'installments', installments_count: 3,
    }
    const fullyPaidNovember = {
      ...statement,
      closing_date: '2026-11-15',
      due_date: '2026-12-07',
      amount_due: 100,
      payments: [{ id: 'b', amount: 100, paid_on: '2026-11-20' }],
    }
    const plan = getInstallmentPlan(installmentPurchase, method, new Date(2026, 10, 21), undefined, [
      statement, fullyPaidNovember,
    ])
    expect(plan?.installments.map((installment) => installment.paid)).toEqual([false, true, false])
    expect(plan?.paidCount).toBe(1)
    expect(plan?.remainingAmount).toBe(200)
  })
})
