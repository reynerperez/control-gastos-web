import { describe, expect, it } from 'vitest'
import type { PaymentMethod, Transaction } from '@/types'
import { closingReminder } from './closingReminder'
import { getCardPaymentPeriods } from './upcomingCardPayments'

const card: PaymentMethod = {
  id: 'tarjeta-a', name: 'Tarjeta privada', user_id: 'usuario', type: 'credit',
  closing_day: 31, grace_days: 20, grace_days_type: 'natural', cardholder_name: null, created_at: '',
}
const purchase: Transaction = {
  id: 'compra', amount: 850, type: 'expense', payment_method_id: card.id, date: '2026-02-10',
  purchase_type: 'one_time', breakdown_status: 'completed', user_id: 'usuario', merchant: null,
  note: null, latitude: null, longitude: null, created_at: '',
}
const day = '2026-02-28'
const input = {
  paymentMethods: [card], transactions: [purchase], recurringCharges: [], today: new Date(2026, 1, 28),
}
const [period] = getCardPaymentPeriods(input)

describe('Recordatorio de confirmación de corte', () => {
  it('abre la tarjeta y el periodo correctos incluso si el mes termina antes del día configurado', () => {
    const message = closingReminder('hogar', day, period)
    expect(message?.data.url).toBe('/compromisos?vista=pagos&tarjeta=tarjeta-a&corte=2026-02-28')
    expect(message?.body).toContain('confirma el corte')
    expect(JSON.stringify(message)).not.toMatch(/850|Tarjeta privada/)
  })

  it('conserva la clave de entrega en reintentos y distingue tarjetas del mismo día', () => {
    const key = closingReminder('hogar', day, period)?.tag
    expect(key).toBe('closing:hogar:tarjeta-a:2026-02-28')
    expect(closingReminder('hogar', day, period)?.tag).toBe(key)
    expect(closingReminder('hogar', day, { ...period, card: { ...card, id: 'b' } })?.tag).not.toBe(key)
  })

  it.each(['2026-02-27', '2026-03-01'])('omite días distintos al corte (%s)', localDay => {
    expect(closingReminder('hogar', localDay, period)).toBeNull()
  })

  it('omite cortes sin saldo o ya confirmados aunque quede un pago pendiente', () => {
    expect(closingReminder('hogar', day, { ...period, remaining: 0 })).toBeNull()
    const [confirmed] = getCardPaymentPeriods({ ...input, cardStatements: [{
      payment_method_id: card.id, closing_date: day, due_date: '2026-03-20', amount_due: 850, payments: [],
    }] })
    expect(confirmed.remaining).toBe(850)
    expect(closingReminder('hogar', day, confirmed)).toBeNull()
  })
})
