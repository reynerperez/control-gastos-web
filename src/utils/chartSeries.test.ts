import { describe, expect, it } from 'vitest'
import type { RecurringCharge, Transaction } from '@/types'
import { categoryChanges, scheduledPayments, spendingPace } from './chartSeries'
import { compareExpenses } from './dashboardInsights'
import { buildMovementEntries } from './movementLedger'
import { getInstallmentPlan } from './installments'

const today = new Date(2026, 11, 23)
const transaction = (date: string, amount: number): Transaction => ({
  id: date, date, amount, type: 'expense', breakdown_status: 'not_required',
  created_at: '', user_id: 'u', merchant: null, payment_method_id: null, note: null, latitude: null, longitude: null,
})
const recurring: RecurringCharge = {
  id: 'a', name: 'Servicio', amount: 50.25, active: true, start_date: '2026-12-01',
  charge_day: 1, frequency: 'monthly', end_date: null, is_variable_amount: false, user_id: 'u',
  payment_method_id: null, category_id: null, note: null, created_at: '', updated_at: '',
}

describe('Gráficas de gasto y compromisos', () => {
  it('acumula en centavos y deja sin dato los días que no existen', () => {
    const entries = buildMovementEntries({ transactions: [
      transaction('2026-02-01', 20), transaction('2026-03-01', 0.1), transaction('2026-03-31', 0.2),
    ], paymentMethods: [], today })
    const comparison = compareExpenses(entries, 'month', { start: '2026-03-01', end: '2026-03-31' }, today)!
    const series = spendingPace(comparison)
    expect(series.points[27]).toMatchObject({ current: 0.1, previous: 20 })
    expect(series.points[30]).toMatchObject({ current: 0.3, previous: null })
    expect(categoryChanges(comparison).points).toMatchObject([{ label: 'Sin categoría', down: -19.7 }])
  })

  it('muestra los cinco mayores cambios y mantiene todas las categorías en la tabla', () => {
    const entries = buildMovementEntries({ transactions: Array.from({ length: 7 }, (_, i) => ({
      ...transaction('2026-12-0' + (i + 1), i + 1),
      details: [{ id: String(i), category_id: String(i), operation_id: String(i), created_at: '',
        quantity: 1, unit_price: i + 1, description: 'Gasto' }],
    })), paymentMethods: [], today })
    const result = categoryChanges(compareExpenses(entries, 'month', { start: '2026-12-01', end: '2026-12-31' }, today)!)
    expect(result.points).toHaveLength(5)
    expect(result.rows).toHaveLength(7)
    expect(result.points[0]).toMatchObject({ up: 7 })
  })

  it('ubica los anuales sin prorrateo, omite pausados y respeta el fin del cargo', () => {
    const result = scheduledPayments([], [
      { ...recurring, end_date: '2027-01-30' },
      { ...recurring, frequency: 'yearly', start_date: '2025-01-01' },
      { ...recurring, active: false },
    ], [], [], today, new Set())
    expect(result.points).toHaveLength(6)
    expect(result.points.slice(0, 3)).toMatchObject([
      { label: 'Dic', recurring: 50.25 }, { label: 'Ene', recurring: 100.5 }, { label: 'Feb', recurring: 0 },
    ])
  })

  it('respeta el vencimiento confirmado de ambos componentes sin sumar el corte', () => {
    const card = { id: 'c', user_id: 'u', name: 'Crédito', type: 'credit' as const, closing_day: 15, due_day: 5, created_at: '' }
    const plan = getInstallmentPlan({ ...transaction('2026-12-02', 100.01), payment_method_id: 'c',
      purchase_type: 'installments', installments_count: 2, installments_start_date: '2026-12-15' }, card, today)!
    const result = scheduledPayments([plan], [{ ...recurring, payment_method_id: 'c', end_date: '2026-12-31' }],
      [card], [{ payment_method_id: 'c', closing_date: '2026-12-15', due_date: '2026-12-31', amount_due: 900, payments: [] }],
      today, new Set())
    expect(result.points.slice(0, 3)).toMatchObject([
      { monthly: 50.01, recurring: 50.25 }, { monthly: 0, recurring: 0 }, { monthly: 50, recurring: 0 },
    ])
  })
})
