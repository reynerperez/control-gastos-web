import type { Category, Operation, OperationPayment, Transaction } from '@/types'

export function assembleTransactions(rows: (OperationPayment & { operation: Operation })[], cats: Category[]) {
  const loadedOperations = new Map<string, Operation>();
  for (const row of rows) {
    if (!row.operation) continue;
    let operation = loadedOperations.get(row.operation_id);
    if (!operation) {
      operation = {
        ...row.operation,
        details: row.operation.details.map((detail) => ({
          ...detail,
          category: cats.find((category) => category.id === detail.category_id) ?? null,
        })),
        transactions: [],
      };
      loadedOperations.set(operation.id, operation);
    }
    const { operation: _operation, ...payment } = row;
    operation.transactions.push(payment);
  }
  return rows.flatMap((row) => {
    const operation = loadedOperations.get(row.operation_id);
    if (!operation) return [];
    const { transactions: _payments, ...header } = operation;
    return [{ ...header, ...row, operation, details: operation.details } as Transaction];
  }).sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
}
