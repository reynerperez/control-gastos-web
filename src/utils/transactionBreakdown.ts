import type { Operation, Transaction } from '@/types'

/** El desglose pertenece a la operación completa, independientemente de sus pagos. */
export function getTransactionBreakdown(transaction: Transaction) {
  return transaction.operation?.details ?? transaction.details ?? []
}

/** Distingue los productos capturados del concepto general creado al dar de alta. */
export function hasOperationBreakdown(operation: Operation | undefined): boolean {
  if (!operation || operation.details.length === 0) return false
  return operation.details.length > 1 || operation.details.some((detail) => detail.quantity !== 1) ||
    Math.round(operation.details.reduce((sum, detail) => sum + detail.quantity * detail.unit_price, 0) * 100) !== Math.round(operation.amount * 100)
}

/** Solo los desgloses solicitados y con conceptos capturados se muestran como lista. */
export function hasVisibleBreakdown(transaction: Transaction): boolean {
  if (transaction.breakdown_status === 'not_required') return false
  const details = getTransactionBreakdown(transaction)
  if (transaction.operation) {
    return hasOperationBreakdown(transaction.operation) ||
      (transaction.breakdown_status === 'completed' && details.length > 0)
  }
  return details.length > 1
}
