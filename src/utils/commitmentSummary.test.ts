import { describe, expect, it } from 'vitest'

import type { PaymentMethod, Transaction } from '@/types'
import { getMonthlyInstallmentSummary } from '@/utils/commitmentSummary'
import { getInstallmentPlan } from '@/utils/installments'

const today = new Date(2026, 10, 26)
const method: PaymentMethod = {
  id: 'tarjeta',
  name: 'Tarjeta',
  user_id: 'usuario',
  type: 'credit',
  closing_day: 15,
  grace_days: 20,
  grace_days_type: 'natural',
  cardholder_name: null,
  created_at: '',
}

function makePlan(start: string, amount: number, count: number, settledAt: Date | null = null) {
  const transaction: Transaction = {
    id: start,
    user_id: 'usuario',
    amount,
    type: 'expense',
    breakdown_status: 'not_required',
    payment_method_id: method.id,
    merchant: null,
    note: null,
    date: '2026-09-01',
    latitude: null,
    longitude: null,
    created_at: '',
    purchase_type: 'installments',
    installments_count: count,
    installments_start_date: start,
    installments_settled_at: settledAt?.toISOString() ?? null,
  }
  const plan = getInstallmentPlan(transaction, method, today)
  if (!plan) throw new Error('No se generó el plan de prueba.')
  return plan
}

describe('getMonthlyInstallmentSummary', () => {
  it('usa el vencimiento e incluye parcialidades anteriores y posteriores a hoy dentro del mes', () => {
    const previous = makePlan('2026-09-15', 100.01, 3)
    const upcoming = makePlan('2026-11-07', 50.01, 2)

    expect(previous.installments[1].paid).toBe(true)
    expect(upcoming.installments[0].paid).toBe(false)
    expect(getMonthlyInstallmentSummary([previous, upcoming], today)).toEqual({ amount: 58.35, count: 2 })
  })

  it('mantiene los vencimientos del mes previos a una liquidación y cancela los posteriores', () => {
    const settledAt = new Date(2026, 10, 15, 12)
    const previous = makePlan('2026-10-15', 60, 3, settledAt)
    const canceled = makePlan('2026-11-07', 60, 3, settledAt)

    expect(getMonthlyInstallmentSummary([previous, canceled], today)).toEqual({ amount: 20, count: 1 })
  })

  it('devuelve cero cuando no hay vencimientos en ese mes y distingue el año', () => {
    const lastYear = makePlan('2025-10-15', 60, 2)

    expect(getMonthlyInstallmentSummary([lastYear], today)).toEqual({ amount: 0, count: 0 })
  })
})
