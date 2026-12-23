import { describe, expect, it } from 'vitest'
import type { Transaction } from '@/types'
import { buildMovementEntries } from './movementLedger'
import { explainExpenses, compareExpenses, currentWeekExpenses, monthDayExpenses, summarizePeriod } from './dashboardInsights'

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
  it('incluye de lunes a domingo aunque cambie el año y excluye ingresos', () => {
    const week = currentWeekExpenses(ledger(transaction('2025-12-28', 5), transaction('2025-12-29', 7),
      transaction('2026-01-01', 20, { type: 'income' }), transaction('2026-01-04', 15),
      transaction('2026-01-05', 4)), new Date(2026, 0, 4))
    expect(week.values).toEqual([7, 0, 0, 0, 0, 0, 15])
    expect(week.expenses).toHaveLength(2)
    expect(week.dates[0]).toBe('2025-12-29')
    expect(week.dates[6]).toBe('2026-01-04')
  })

  it('respeta febrero bisiesto y acumula por número de día en el historial', () => {
    const feb = ledger(transaction('2024-02-29', 10))
    const values = monthDayExpenses(feb, { start: '2024-02-01', end: '2024-02-29' })
    expect(values).toHaveLength(29)
    expect(values[28]).toBe(10)
    const history = monthDayExpenses([...feb, ...ledger(transaction('2024-03-29', 15), transaction('2024-03-31', 50))], {})
    expect(history.slice(28)).toEqual([25, 0, 50])
  })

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

  it('desglosa solo los movimientos que aportan a cada cifra', () => {
    const entries = ledger(transaction('2026-02-08', 50), transaction('2026-03-08', 25),
      transaction('2026-03-09', 40, { type: 'income' }), transaction('2026-03-15', 10))
    const bounds = { start: '2026-03-01', end: '2026-03-31' }
    const comparison = compareExpenses(entries, 'month', bounds, today)
    expect(comparison?.currentEntries.map(entry => entry.displayAmount)).toEqual([25])
    expect(comparison?.previousEntries.map(entry => entry.displayAmount)).toEqual([50])
    const summary = summarizePeriod(entries.filter(entry => entry.date >= bounds.start))
    expect(summary.expenses.map(entry => entry.displayAmount).sort((a, b) => a - b)).toEqual([10, 25])
    expect(summary.incomes.map(entry => entry.displayAmount)).toEqual([40])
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
    const summary = summarizePeriod(entries)
    expect(summary).toMatchObject({ expense: 100, installments: 100 })
    expect(summary.expenses.map(entry => entry.kind)).toEqual(Array(3).fill('msi-installment'))
  })
})

describe('Explicación del cambio en gastos', () => {
  const bounds = { start: '2026-03-01', end: '2026-03-31' }
  const explain = (...rows: Transaction[]) => explainExpenses(compareExpenses(ledger(...rows), 'month', bounds, today)!)
  const cafe = { merchant: 'Café Luna' }

  it('distingue el cambio del comercio del neto y cuenta una compra dividida una sola vez', () => {
    const result = explain(
      transaction('2026-02-01', 40, cafe), transaction('2026-02-02', 10, { merchant: 'Otro' }),
      transaction('2026-03-01', 15, { ...cafe, operation_id: 'a' }),
      transaction('2026-03-01', 25, { merchant: ' CAFÉ   luna ', operation_id: 'a' }),
      transaction('2026-03-02', 40, cafe), transaction('2026-03-15', 500, { merchant: 'Futuro' }))
    expect(result).toMatchObject({ kind: 'merchant', delta: 40, now: { purchases: 2, average: 40, total: 80 },
      before: { purchases: 1, average: 40 } })
    expect(result?.now.items).toHaveLength(3)
  })

  it('explica una baja por la parte del ticket que corresponde a la categoría', () => {
    const category = { id: 'a', name: 'Fruta', icon: '', type: 'expense' as const, color: '', user_id: 'u',
      created_at: '', requires_breakdown: false }
    const details = [{ id: 'i', operation_id: 't', description: 'Kiwi', category_id: 'a', category,
      quantity: 2, unit_price: 12.50, created_at: '' }]
    const result = explain(transaction('2026-02-01', 100, { details }), transaction('2026-03-01', 80))
    expect(result).toMatchObject({ label: 'Fruta', kind: 'category', delta: -25, now: { total: 0 },
      before: { total: 25, items: [{ amount: 25 }] } })
  })

  it('omite conclusiones sin base, sin variación o sin grupos identificados', () => {
    const current = transaction('2026-03-01', 15, cafe)
    expect(explain(current)).toBeNull()
    expect(explain(current, transaction('2026-02-01', 15))).toBeNull()
    expect(explain(transaction('2026-02-01', 20), transaction('2026-03-01', 15))).toBeNull()
  })

  it('incluye solo la mensualidad vencida en el intervalo y evita tratarla como una visita', () => {
    const result = explain(transaction('2026-02-01', 10), transaction('2026-02-15', 120, {
      ...cafe, purchase_type: 'installments', installments_count: 3, installments_start_date: '2026-03-01',
      payment_method: { id: 'c', user_id: 'u', name: 'Tarjeta', type: 'credit', closing_day: 1, due_day: 5, created_at: '' },
    }))
    expect(result).toMatchObject({ delta: 40, now: { total: 40, purchases: null, average: null } })
  })
})
