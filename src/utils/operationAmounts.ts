import type { Transaction } from '@/types'

/** Reparte centavos sin perderlos por redondeo y sin superar cada saldo. */
export function distributeCents(total: number, balances: number[]): number[] {
  const available = balances.reduce((sum, balance) => sum + balance, 0)
  if (available === 0) return balances.map(() => 0)
  const shares = balances.map((balance) => Math.floor(total * balance / available))
  const order = balances.map((balance, index) => ({ index, remainder: total * balance % available }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index)
  const remaining = total - shares.reduce((sum, share) => sum + share, 0)
  for (let index = 0; index < remaining; index++) shares[order[index].index]++
  return shares
}

/** Atribución proporcional para reportes. Los productos siguen perteneciendo a la operación. */
export function getOperationCategoryAmounts(transaction: Transaction) {
  const operation = transaction.operation
  if (!operation) return []
  const categories = operation.details.map((detail) => ({
    categoryId: detail.category_id, category: detail.category ?? null,
    amount: Math.round(detail.quantity * detail.unit_price * 100),
  }))
  const detailed = categories.reduce((sum, detail) => sum + detail.amount, 0)
  const total = Math.round(operation.amount * 100)
  if (detailed < total) categories.push({ categoryId: null, category: null, amount: total - detailed })
  const balances = categories.map((detail) => detail.amount)
  const payments = [...operation.transactions].sort((a, b) => a.id.localeCompare(b.id))
  for (const payment of payments) {
    const shares = distributeCents(Math.round(payment.amount * 100), balances)
    if (payment.id === transaction.id) {
      return categories.map((category, index) => ({ ...category, amount: shares[index] / 100 }))
    }
    for (let index = 0; index < balances.length; index++) balances[index] -= shares[index]
  }
  return []
}
