import type { PaymentMethod, Transaction } from '@/types'
import { toISODate } from './format'
import { getTransactionDisplayAmount, isInstallmentTransaction } from './installments'
import { getEntrySignedAmount, type MovementEntry } from './movementLedger'
import type { CardPeriodGroup } from './paymentPeriods'
import { getTransactionBreakdown } from './transactionBreakdown'

export interface ExportSource {
  entries: MovementEntry[]
  periods: CardPeriodGroup[] | null
  methods: PaymentMethod[]
  author: (id: string) => string
}

const status = { pending: 'Pendiente', completed: 'Completo', not_required: 'No requerido' }
type Row = Record<string, string | number>

export function buildMovementExport({ entries, periods, methods, author }: ExportSource) {
  const movements: Row[] = []
  const details: Row[] = []
  const descriptions = new Map<string, string>()
  const names = new Map(methods.map(method => [method.id, method.name]))

  function addPayment(tx: Transaction, date: string, amount: number, impact: number,
    installment?: number, closing = '', due = '') {
    const id = tx.operation_id ?? tx.id
    const items = getTransactionBreakdown(tx)
    const msi = isInstallmentTransaction(tx)
    const split = (tx.operation?.transactions.length ?? 1) > 1
    if (!descriptions.has(id)) {
      const lines = items.map(item => {
        const category = item.category?.name ?? 'Sin categoría'
        const description = item.description || 'Sin concepto'
        details.push({
          'Fecha de compra': tx.date, Comercio: tx.merchant ?? '', Concepto: description,
          Categoría: category, Cantidad: item.quantity, 'Precio unitario': item.unit_price,
          Subtotal: Math.round(item.quantity * item.unit_price * 100) / 100, 'ID operación': id,
        })
        return description + ' · ' + category + ' · ' + item.quantity + ' × ' + item.unit_price.toFixed(2)
      })
      descriptions.set(id, lines.join(' | '))
    }
    movements.push({
      Fecha: date, Tipo: tx.type === 'income' ? 'Ingreso' : 'Gasto',
      Registro: !msi ? 'Movimiento' : installment ? 'Parcialidad MSI' : 'Compra MSI informativa',
      Comercio: tx.merchant ?? '', Concepto: items.map(item => item.description).filter(Boolean).join(' | '),
      Categoría: [...new Set(items.map(item => item.category?.name ?? 'Sin categoría'))].join(' | '),
      Método: tx.payment_method?.name ?? names.get(tx.payment_method_id ?? '') ?? '',
      Importe: amount, 'Impacto en balance': impact,
      'Pago dividido': split ? 'Sí' : 'No', Parcialidad: installment ?? '', 'Plazo MSI': msi ? tx.installments_count : '',
      'Fecha de operación': tx.date, Corte: closing, Vencimiento: due,
      Desglose: status[tx.breakdown_status], Nota: tx.note ?? '', Autor: author(tx.user_id),
      'ID operación': id, 'ID pago': tx.id,
    })
  }

  if (periods) {
    for (const group of periods) {
      const due = toISODate(group.period.dueDate)
      for (const tx of group.transactions) {
        // El corte ya representa la primera parcialidad con la compra original.
        const amount = getTransactionDisplayAmount(tx)
        addPayment(tx, tx.date, amount, tx.type === 'income' ? amount : -amount,
          isInstallmentTransaction(tx) ? 1 : undefined, group.key, due)
      }
      for (const line of group.installmentLines) {
        addPayment(line.transaction, group.key, line.amount, -line.amount, line.installment.number, group.key, due)
      }
      for (const { charge, occurrence, amount } of group.recurringLines) {
        movements.push({
          Fecha: occurrence.occurrenceDate, Tipo: 'Gasto',
          Registro: occurrence.estimated ? 'Recurrente estimado' : 'Recurrente proyectado',
          Concepto: charge.name, Categoría: charge.category?.name ?? 'Sin categoría',
          Método: charge.payment_method?.name ?? names.get(charge.payment_method_id ?? '') ?? '',
          Importe: amount, 'Impacto en balance': -amount, Corte: group.key, Vencimiento: due,
          Nota: charge.note ?? '', Autor: author(charge.user_id), 'ID recurrente': charge.id,
        })
      }
    }
  } else {
    for (const entry of entries) {
      const part = entry.kind === 'msi-installment' ? entry.installment : null
      addPayment(entry.transaction, entry.date, entry.displayAmount, getEntrySignedAmount(entry),
        part?.number, part?.periodKey, part ? toISODate(part.dueDate) : '')
    }
  }
  return { movements, details, descriptions }
}

export type MovementExport = ReturnType<typeof buildMovementExport>
const headings = (rows: Row[]) => [...new Set(rows.flatMap(row => Object.keys(row)))]

function csvCell(value: string | number) {
  if (typeof value === 'number') return String(value)
  // Evitar que una hoja de cálculo ejecute texto de comercios, notas o tickets.
  const safe = /^[\s\p{Cc}]*[=+@\-＝＋＠－]/u.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function movementCsv({ movements, descriptions }: MovementExport) {
  const keys = headings(movements)
  const lines = [[...keys, 'Artículos de la operación'].map(csvCell).join(',')]
  for (const row of movements) {
    const cells = keys.map(key => row[key] ?? '')
    cells.push(descriptions.get(String(row['ID operación'])) ?? '')
    lines.push(cells.map(csvCell).join(','))
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

const currency = new Set(['Importe', 'Impacto en balance', 'Precio unitario', 'Subtotal'])
const dates = new Set(['Fecha', 'Corte', 'Vencimiento', 'Fecha de operación', 'Fecha de compra'])

export async function movementWorkbook({ movements, details }: MovementExport) {
  const { default: ExcelJS } = await import('exceljs')
  const book = new ExcelJS.Workbook()
  function addSheet(name: string, rows: Row[]) {
    const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
    const keys = headings(rows)
    sheet.columns = keys.map(key => ({
      header: key, key, width: key.startsWith('ID ') ? 39 : dates.has(key) ? 21 : 26,
      style: { numFmt: currency.has(key) ? '#,##0.00' : dates.has(key) ? 'yyyy-mm-dd' : 'General' },
    }))
    sheet.getRow(1).font = { bold: true }
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: keys.length } }
    for (const row of rows) {
      sheet.addRow(keys.map(key => {
        const value = row[key]
        if (dates.has(key) && value) return new Date(value + 'T00:00:00Z')
        return value ?? null
      }))
    }
  }
  addSheet('Movimientos', movements)
  if (details.length) addSheet('Desglose', details)
  return book.xlsx.writeBuffer()
}
