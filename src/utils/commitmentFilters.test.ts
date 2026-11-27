import { describe, expect, it } from 'vitest'

import type { PaymentMethod, RecurringCharge, Transaction } from '@/types'
import { DEFAULT_COMMITMENT_ORDER, getVisibleCommitments, type CommitmentOrder } from '@/utils/commitmentFilters'
import { getInstallmentPlan } from '@/utils/installments'

const card: PaymentMethod = {
  id: 'credito',
  user_id: 'usuario',
  name: 'Crédito',
  type: 'credit',
  closing_day: 15,
  grace_days: 20,
  grace_days_type: 'natural',
  cardholder_name: null,
  created_at: '',
}
const storeCard: PaymentMethod = { ...card, id: 'departamental', type: 'departmental' }

function plan(id: string, date: string, count: number, method = card, settledAt: string | null = null) {
  const transaction: Transaction = {
    id,
    user_id: 'usuario',
    amount: 1200,
    type: 'expense',
    breakdown_status: 'not_required',
    payment_method_id: method.id,
    merchant: null,
    note: null,
    date,
    latitude: null,
    longitude: null,
    created_at: '',
    purchase_type: 'installments',
    installments_count: count,
    installments_settled_at: settledAt,
  }
  const result = getInstallmentPlan(transaction, method, new Date(2026, 0, 1))
  if (!result) throw new Error('No se generó el plan de prueba.')
  return result
}

function charge(id: string, start: string, end: string | null, methodId: string | null): RecurringCharge {
  return {
    id,
    user_id: 'usuario',
    name: id,
    category_id: null,
    payment_method_id: methodId,
    amount: 100,
    is_variable_amount: false,
    frequency: 'monthly',
    charge_day: 12,
    start_date: start,
    end_date: end,
    active: true,
    note: null,
    created_at: '',
    updated_at: '',
  }
}

const recent = plan('reciente', '2026-02-10', 2, storeCard)
const older = plan('anterior', '2026-01-10', 12)
const settledEarly = plan('liquidado', '2026-01-03', 12, storeCard, '2026-02-20T18:00:00Z')
const settledLater = plan('liquidado-despues', '2026-01-05', 2, card, '2026-03-20T18:00:00Z')

const groups = {
  activePlans: [recent, older],
  previousPlans: [settledLater, settledEarly],
  recurringCharges: [
    charge('sin-fin', '2026-01-01', null, card.id),
    charge('fin-lejano', '2026-02-01', '2026-12-31', storeCard.id),
    charge('fin-proximo', '2026-03-01', '2026-05-31', null),
  ],
}

describe('getVisibleCommitments', () => {
  it('filtra por tarjeta en activos, anteriores y recurrentes', () => {
    const visible = getVisibleCommitments(groups, [storeCard.id], DEFAULT_COMMITMENT_ORDER)

    expect(visible.activePlans).toEqual([recent])
    expect(visible.previousPlans).toEqual([settledEarly])
    expect(visible.recurringCharges.map((item) => item.id)).toEqual(['fin-lejano'])
  })

  it.each([
    ['date-asc', ['anterior', 'reciente'], ['sin-fin', 'fin-lejano', 'fin-proximo']],
    ['date-desc', ['reciente', 'anterior'], ['fin-proximo', 'fin-lejano', 'sin-fin']],
    ['end-asc', ['reciente', 'anterior'], ['fin-proximo', 'fin-lejano', 'sin-fin']],
    ['end-desc', ['anterior', 'reciente'], ['fin-lejano', 'fin-proximo', 'sin-fin']],
  ] satisfies [CommitmentOrder, string[], string[]][])('aplica %s sin reordenar los datos de origen', (order, planIds, chargeIds) => {
    const visible = getVisibleCommitments(groups, [], order)

    expect(visible.activePlans.map((item) => item.transaction.id)).toEqual(planIds)
    expect(visible.recurringCharges.map((item) => item.id)).toEqual(chargeIds)
    expect(groups.activePlans).toEqual([recent, older])
  })

  it('ordena los planes liquidados por su fecha de liquidación', () => {
    const visible = getVisibleCommitments(groups, [], 'end-asc')

    expect(visible.previousPlans).toEqual([settledEarly, settledLater])
  })
})
