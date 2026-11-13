import { describe, expect, it } from 'vitest'
import type { Operation, Transaction } from '@/types'
import { hasOperationBreakdown, hasVisibleBreakdown } from './transactionBreakdown'
import { distributeCents, getOperationCategoryAmounts } from './operationAmounts'
import { buildMovementEntries, getEntryCategoryAmounts, groupOperationEntries } from './movementLedger'

function operation(amount = 1000, payments = [600, 400], details = [750, 250]): Operation {
  return {
    id: 'operation', household_id: 'household', user_id: 'user', amount, type: 'expense',
    date: '2026-01-05', merchant: 'Supermercado', note: null, latitude: null, longitude: null,
    breakdown_status: 'completed', version: 1, created_at: '2026-01-05T12:00:00Z',
    details: details.map((value, index) => ({
      id: `detail-${index}`, operation_id: 'operation', category_id: `category-${index}`,
      description: `Producto ${index}`, quantity: 1, unit_price: value, created_at: '',
    })),
    transactions: payments.map((value, index) => ({
      id: `payment-${index}`, operation_id: 'operation', amount: value,
      payment_method_id: `method-${index}`, purchase_type: 'one_time',
    })),
  }
}

function transactions(op: Operation): Transaction[] {
  return op.transactions.map((payment) => ({ ...op, ...payment, operation: op }))
}

describe('reportes del modelo de operaciones', () => {
  it('atribuye categorías por cargo sin duplicar el desglose de la operación', () => {
    const op = operation()
    const amounts = transactions(op).map(getOperationCategoryAmounts)
    expect(amounts.map((items) => items.map((item) => item.amount))).toEqual([[450, 150], [300, 100]])
    expect(op.details.map((item) => item.unit_price)).toEqual([750, 250])
  })

  it('conserva los centavos por categoría y por medio con importes pequeños', () => {
    const op = operation(0.03, [0.01, 0.02], [0.01, 0.01, 0.01])
    const amounts = transactions(op).map(getOperationCategoryAmounts)
    expect(amounts.map((items) => items.reduce((sum, item) => sum + Math.round(item.amount * 100), 0))).toEqual([1, 2])
    for (let index = 0; index < 3; index++) {
      expect(amounts.reduce((sum, items) => sum + Math.round(items[index].amount * 100), 0)).toBe(1)
    }
    expect(amounts.flat().every((item) => item.amount >= 0)).toBe(true)
  })

  it('incluye el saldo sin categoría cuando el desglose está pendiente', () => {
    const op = operation(1000, [600, 400], [400])
    op.breakdown_status = 'pending'
    const amounts = transactions(op).map(getOperationCategoryAmounts)
    expect(amounts.map((items) => items.map((item) => item.amount))).toEqual([[240, 360], [160, 240]])
    expect(amounts[0][1].categoryId).toBeNull()
  })

  it('funciona igual para un ingreso con conceptos y un solo abono', () => {
    const op = operation(15000, [15000], [14000, 1000])
    op.type = 'income'
    expect(getOperationCategoryAmounts(transactions(op)[0]).map((item) => item.amount)).toEqual([14000, 1000])
  })

  it('conserva los totales de las categorías a lo largo de un cargo a MSI', () => {
    const op = operation(1000, [600, 400], [750, 250])
    op.transactions[1] = { ...op.transactions[1], purchase_type: 'installments',
      installments_count: 3, installments_start_date: '2026-01-15', installments_paid: 0 }
    const method = { id: 'method-1', user_id: 'user', name: 'Crédito', type: 'credit' as const,
      closing_day: 15, grace_days: 20, grace_days_type: 'natural' as const, created_at: '' }
    const entries = buildMovementEntries({ transactions: transactions(op), paymentMethods: [method] })
    const installments = entries.filter((entry) => entry.kind === 'msi-installment')
    expect(installments).toHaveLength(3)
    for (const entry of installments) {
      expect(getEntryCategoryAmounts(entry).reduce((sum, item) => sum + Math.round(item.amount * 100), 0))
        .toBe(Math.round(entry.displayAmount * 100))
    }
    const totals = entries.flatMap(getEntryCategoryAmounts)
    expect(totals.filter((item) => item.categoryId === 'category-0').reduce((sum, item) => sum + Math.round(item.amount * 100), 0)).toBe(75000)
    expect(totals.filter((item) => item.categoryId === 'category-1').reduce((sum, item) => sum + Math.round(item.amount * 100), 0)).toBe(25000)
  })

  it('agrupa solo la presentación sin modificar los cargos que suman los reportes', () => {
    const entries = buildMovementEntries({ transactions: transactions(operation()), paymentMethods: [] })
    const grouped = groupOperationEntries(entries)
    expect(grouped).toHaveLength(1)
    expect(grouped[0].displayAmount).toBe(1000)
    expect(entries.map((entry) => entry.displayAmount).sort((a, b) => a - b)).toEqual([400, 600])
  })

  it('conserva como desglose los productos de un borrador parcial', () => {
    const op = operation(1000, [600, 400], [250])
    op.breakdown_status = 'pending'
    expect(hasOperationBreakdown(op)).toBe(true)
    op.details[0].unit_price = 1000
    expect(hasOperationBreakdown(op)).toBe(false)
  })

  it('oculta el desglose de una operación simple, aunque tenga varios pagos', () => {
    const op = operation(1000, [600, 400], [1000])
    op.breakdown_status = 'not_required'
    expect(transactions(op).map(hasVisibleBreakdown)).toEqual([false, false])
  })

  it('distingue el concepto general pendiente de productos ya capturados', () => {
    const op = operation(1000, [1000], [1000])
    op.breakdown_status = 'pending'
    expect(hasVisibleBreakdown(transactions(op)[0])).toBe(false)
    op.details[0].unit_price = 250
    expect(hasVisibleBreakdown(transactions(op)[0])).toBe(true)
    op.details[0].unit_price = 1000
    op.breakdown_status = 'completed'
    expect(hasVisibleBreakdown(transactions(op)[0])).toBe(true)
  })

  it('reparte un saldo completo sin pérdidas', () => {
    expect(distributeCents(3, [1, 1, 1])).toEqual([1, 1, 1])
    expect(distributeCents(1, [0, 0])).toEqual([0, 0])
  })
})
