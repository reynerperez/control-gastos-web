import type { MovementEntry } from './movementLedger'

type SelectionItem = { cents: number; overlaps: string[] }

// Se coteja el monto que muestra la fila, incluso al elegir la compra completa a MSI.
// El total y sus partes son formas alternativas de seleccionar el mismo cargo.
export function indexMovementSelection(entries: MovementEntry[]) {
  const items = new Map<string, SelectionItem>()
  for (const entry of entries) {
    const { id, transaction, displayAmount, kind } = entry
    const cents = Math.round(displayAmount * 100) * (transaction.type === 'income' ? 1 : -1)
    const operation = transaction.operation
    const overlaps: string[] = []
    if (kind === 'transaction' && operation && operation.transactions.length > 1) {
      const groupId = `operation:${operation.id}`
      const group = items.get(groupId) ?? { cents: 0, overlaps: [] }
      group.cents += cents
      group.overlaps.push(id)
      items.set(groupId, group)
      overlaps.push(groupId)
    } else if (kind === 'msi-purchase') {
      for (const part of entry.plan.installments) overlaps.push(`msi:${transaction.id}:${part.number}`)
    } else if (kind === 'msi-installment') {
      overlaps.push(`msi-purchase:${transaction.id}`)
    }
    items.set(id, { cents, overlaps })
  }
  return items
}

export function toggleSelection(
  previous: Set<string>,
  id: string,
  items: Map<string, SelectionItem>,
  range?: { anchor: string; order: string[] },
) {
  const next = new Set(previous)
  const start = range?.order.indexOf(range.anchor) ?? -1
  const end = range?.order.indexOf(id) ?? -1
  const extend = range && start >= 0 && end >= 0 && start !== end
  const ids = extend ? range.order.slice(Math.min(start, end), Math.max(start, end) + 1) : [id]
  const select = extend ? previous.has(range.anchor) : !previous.has(id)
  // Aplicar el mismo estado a todo el intervalo, incluso si ya había marcas intermedias.
  for (const current of ids) {
    if (select) {
      for (const other of items.get(current)?.overlaps ?? []) next.delete(other)
      next.add(current)
    } else {
      next.delete(current)
    }
  }
  return next
}

export function selectionSummary(ids: Set<string>, items: Map<string, SelectionItem>, visible: Set<string>) {
  let cents = 0
  let count = 0
  let hidden = 0
  for (const id of ids) {
    const item = items.get(id)
    if (!item) continue
    cents += item.cents
    count++
    if (!visible.has(id)) hidden++
  }
  return { count, hidden, total: cents / 100 }
}
