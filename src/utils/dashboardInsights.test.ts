import { describe, expect, it } from 'vitest'
import type { Transaction } from '@/types'
import { buildMovementEntries } from './movementLedger'
import { compareExpenses, summarizePeriod } from './dashboardInsights'

const today = new Date(2026, 2, 11)
function transaction(date: string, amount: number, changes: Partial<Transaction> = {}): Transaction {
  return {
    id: date + amount, user_id: 'u', date, amount, type: 'expense', breakdown_status: 'completed',
    merchant: null, note: null, payment_method_id: null, latitude: null, longitude: null,
    created_at: '', details: [], ...changes,
  }
}
const ledger = (...transactions: Transaction[]) => buildMovementEntries({ transactions, paymentMethods: [], today })

describe('Indicadores de Resumen', () => {
  it('compara hasta hoy sin adelantar gastos futuros ni sumar ingresos', () => {
    const entries = ledger(transaction('2026-03-11', 30), transaction('2026-02-11', 50),
      transaction('2026-03-12', 20), transaction('2026-02-12', 80), transaction('2026-03-01', 100, { type: 'income' }))
    const bounds = { start: '2026-03-01', end: '2026-03-31' }
    expect(compareExpenses(entries, 'month', bounds, today)).toMatchObject({ current: 30, previous: 50 })
    expect(compareExpenses(entries, 'month', bounds, new Date(2026, 2, 30))).toMatchObject({
      through: '2026-03-28', previousEnd: '2026-02-28',
    })
    expect(compareExpenses(entries, 'month', bounds, new Date(2026, 3, 5))).toMatchObject({
      through: '2026-03-31', previousEnd: '2026-02-28',
    })
  })

  it('usa rangos consecutivos de igual longitud incluso al cambiar de año', () => {
    expect(compareExpenses([], 'range', { start: '2026-01-02', end: '2026-01-04' }, today))
      .toMatchObject({ previousStart: '2025-12-30', previousEnd: '2026-01-01' })
    expect(compareExpenses([], 'all', {}, today)).toBeNull()
  })

  it('agrupa detalles repetidos y conserva el gasto pendiente de clasificar', () => {
    const details = [20, 15].map(unit_price => ({
      id: String(unit_price), operation_id: 't', description: 'Artículo', category_id: 'a', unit_price,
      quantity: 1, created_at: '',
    }))
    const summary = summarizePeriod(ledger(transaction('2026-03-09', 35, { details }),
      transaction('2026-03-09', 20), transaction('2026-03-08', 45), transaction('2026-03-10', 120, { type: 'income' })))
    expect(summary).toMatchObject({
      spendingDays: 2, weekdays: [55, 0, 0, 0, 0, 0, 45], peakDay: { date: '2026-03-09', amount: 55 },
      income: 120, expense: 100, balance: 20,
    })
    expect(summary.categories.map(group => [group.id, group.value, group.items.length])).toEqual([
      ['none', 65, 2], ['a', 35, 1],
    ])
  })

  it('suma las parcialidades sin duplicar la compra informativa', () => {
    const entries = ledger(transaction('2026-02-15', 100, {
      purchase_type: 'installments', installments_count: 3, installments_start_date: '2026-03-01',
      payment_method: { id: 'c', user_id: 'u', name: 'Tarjeta', type: 'credit', closing_day: 1, due_day: 15, created_at: '' },
    }))
    expect(summarizePeriod(entries)).toMatchObject({ expense: 100, installments: 100 })
  })
})
