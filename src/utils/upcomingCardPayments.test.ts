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
    expect(payments[0].confirmed).toBe(false)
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
    expect(upcoming[0]).toMatchObject({ amount: 299.75, confirmed: true, minimumRemaining: null, period: { key: '2026-10-15' } })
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

  it('al día siguiente del vencimiento incluye el saldo financiado una vez hasta confirmar el total real', () => {
    const params = {
      paymentMethods: [method], transactions: [first, next], recurringCharges: [], includeOverdue: true,
      cardStatements: [{ ...statement, minimum_payment: 100 }],
      today: new Date(2026, 10, 3, 23, 59),
    }
    expect(getUpcomingCardPayments(params).map(p => p.amount)).toEqual([299.75])
    const after = { ...params, today: new Date(2026, 10, 4) }
    expect(getCardPaymentPeriods(after)[0]).toMatchObject({ financed: true, remaining: 299.75 })
    expect(getUpcomingCardPayments(after)).toMatchObject([{ amount: 749.75, carried: 299.75 }])
    expect(getUpcomingCardPayments({ ...after, transactions: [] })).toMatchObject([
      { amount: 299.75, carried: 299.75, period: { key: '2026-11-15' } },
    ])
    const confirmed = { ...statement, closing_date: '2026-11-15', due_date: '2026-12-07', amount_due: 780, payments: [] }
    expect(getUpcomingCardPayments({
      ...after, today: new Date(2026, 10, 20), cardStatements: [...params.cardStatements, confirmed],
    }).map(p => p.amount)).toEqual([780])
  })

  it('recalcula el saldo con abonos extra y solo traslada el último saldo confirmado', () => {
    const october = { ...statement, minimum_payment: 100 }
    const november = { ...statement, closing_date: '2026-11-15', due_date: '2026-12-07',
      amount_due: 780, minimum_payment: 80, payments: [{ id: 'b', amount: 100, paid_on: '2026-11-20' }] }
    const params = { paymentMethods: [method], transactions: [], recurringCharges: [], includeOverdue: true,
      today: new Date(2026, 11, 8), cardStatements: [november, october] }
    expect(getUpcomingCardPayments(params)).toMatchObject([{ amount: 680, carried: 680 }])
    const extra = { id: 'c', amount: 680, paid_on: '2026-12-08' }
    expect(getUpcomingCardPayments({ ...params, cardStatements: [october,
      { ...november, payments: [...november.payments, extra] }] })).toEqual([])
    expect(getUpcomingCardPayments({ ...params, cardStatements: [statement, november] }))
      .toMatchObject([{ amount: 680 }])
    const overdue = { ...statement, minimum_payment: 700 }
    expect(getUpcomingCardPayments({ ...params, cardStatements: [overdue, november] }))
      .toMatchObject([{ amount: 299.75, minimumRemaining: 99.75 }, { amount: 680 }])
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

  it('omite años sin seguimiento aunque no haya compras recientes y conserva los cortes guardados', () => {
    const params = {
      paymentMethods: [method], recurringCharges: [], includeOverdue: true,
      transactions: [makeTransaction('antigua', '2023-07-01', 500, method.id)],
      today: new Date(2026, 11, 20),
    }
    expect(getCardPaymentPeriods(params)).toEqual([])
    expect(getUpcomingCardPayments(params)).toEqual([])

    const paid = {
      ...statement, closing_date: '2022-08-15', due_date: '2022-09-05', minimum_payment: 50,
      payments: [{ id: 'old', amount: 900, paid_on: '2022-08-30' }],
    }
    const partial = { ...statement, minimum_payment: 700 }
    const tracked = { ...params, transactions: [...params.transactions, first], cardStatements: [partial, paid] }
    expect(getCardPaymentPeriods(tracked).map(p => [p.statement, p.remaining])).toEqual([
      [paid, 0], [partial, 299.75],
    ])
    expect(getCardPaymentPeriods(tracked)[1].period?.key).toBe(partial.closing_date)
    expect(getUpcomingCardPayments(tracked).map(p => p.period.key)).toEqual(['2026-10-15'])
  })

  it('conserva diciembre vencido al confirmar enero y descarta noviembre sin confirmar', () => {
    const params = {
      paymentMethods: [method], recurringCharges: [], includeOverdue: true,
      transactions: [
        makeTransaction('noviembre', '2026-11-10', 300, method.id),
        makeTransaction('diciembre', '2026-12-10', 400, method.id),
        makeTransaction('enero', '2027-01-10', 500, method.id),
        makeTransaction('en curso', '2027-01-17', 600, method.id),
      ],
      today: new Date(2027, 0, 20),
    }
    const january = {
      ...statement, closing_date: '2027-01-15', due_date: '2027-02-04',
      minimum_payment: 50, amount_due: 500, payments: [],
    }
    for (const cardStatements of [[], [january]]) {
      const cuts = getCardPaymentPeriods({ ...params, cardStatements })
      expect(cuts.map(p => p.total)).toEqual([400, 500, 600])
      const payments = getUpcomingCardPayments({ ...params, cardStatements })
      expect(payments.map(p => p.period.key)).toEqual(['2026-12-15', '2027-01-15'])
      expect(payments[0].daysUntilDue).toBeLessThan(0)
    }
  })

  it('avanza el seguimiento el día del corte incluso en febrero con día configurado 31', () => {
    const params = {
      paymentMethods: [card(method.id, 31)], recurringCharges: [], includeOverdue: true,
      transactions: [
        makeTransaction('diciembre', '2026-12-01', 100, method.id),
        makeTransaction('enero', '2027-01-01', 200, method.id),
        makeTransaction('febrero', '2027-02-01', 300, method.id),
      ],
    }
    const before = getUpcomingCardPayments({ ...params, today: new Date(2027, 1, 27) })
    expect(before.map(p => p.amount)).toEqual([100, 200, 300])
    expect(before.slice(0, 2).every(p => p.daysUntilDue < 0)).toBe(true)
    const after = getCardPaymentPeriods({ ...params, today: new Date(2027, 1, 28) })
    expect(after.map(p => p.total)).toEqual([200, 300])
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

  it('confirmar noviembre conserva octubre vencido sin reactivar septiembre', () => {
    const november = {
      ...statement, closing_date: '2026-11-15', due_date: '2026-12-07',
      amount_due: 450, minimum_payment: 50, payments: [],
    }
    const params = {
      paymentMethods: [method], recurringCharges: [], includeOverdue: true,
      transactions: [makeTransaction('septiembre', '2026-09-10', 200, method.id), first, next],
      cardStatements: [november],
    }
    for (const today of [new Date(2026, 10, 20), new Date(2026, 11, 10)]) {
      const payments = getUpcomingCardPayments({ ...params, today })
      expect(payments.map(p => [p.period.key, p.amount, p.minimumRemaining])).toEqual([
        ['2026-10-15', 1000, null], ['2026-11-15', 450, 50],
      ])
      expect(payments[0].daysUntilDue).toBeLessThan(0)
    }
    const paid = { ...statement, payments: [{ id: 'p', amount: 900, paid_on: '2026-11-20' }] }
    const after = getUpcomingCardPayments({
      ...params, cardStatements: [november, paid], today: new Date(2026, 10, 21),
    })
    expect(after.map(p => p.period.key)).toEqual(['2026-11-15'])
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
