import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import type { Operation, PaymentMethod, RecurringCharge, Transaction } from '@/types'
import { buildMovementEntries } from './movementLedger'
import { buildCardPeriodGroups } from './paymentPeriods'
import { buildMovementExport, movementCsv, movementWorkbook } from './movementExport'

const card: PaymentMethod = {
  id: 'card', type: 'credit', name: 'Crédito', closing_day: 15, due_day: 25, created_at: '', user_id: 'u',
}
const cash: PaymentMethod = { ...card, id: 'cash', name: 'Efectivo', type: 'cash', closing_day: null }
const methods = [card, cash]
const operation: Operation = {
  id: 'op', user_id: 'u', household_id: 'h', date: '2026-12-02', merchant: 'Café, "El Sol"',
  type: 'expense', amount: 150, breakdown_status: 'completed', note: '  =1+1\nsegunda línea',
  latitude: null, longitude: null, created_at: '', version: 1,
  details: ['Leche', 'Pan'].map((description, i) => ({
    description, quantity: i + 1, unit_price: 50, category_id: null, operation_id: 'op', created_at: '', id: String(i),
  })),
  transactions: [
    { id: 'a', operation_id: 'op', amount: 50, payment_method_id: 'cash' },
    { id: 'b', operation_id: 'op', amount: 100, payment_method_id: 'card', purchase_type: 'installments',
      installments_count: 3, installments_start_date: '2026-12-15' },
  ],
}
const transactions: Transaction[] = operation.transactions.map(payment => ({ ...operation, ...payment, operation }))
const today = new Date(2026, 11, 1)
const entries = buildMovementEntries({ transactions, paymentMethods: methods, today })
const source = { entries, periods: null, methods, author: () => 'José' }
const data = buildMovementExport(source)

describe('Exportación de movimientos', () => {
  it('conserva los pagos, el desglose único y el balance con centavos de las parcialidades', () => {
    expect(data.movements).toHaveLength(5)
    expect(data.details).toHaveLength(2)
    expect(data.movements.every(row => row['Pago dividido'] === 'Sí' && row['ID operación'] === 'op')).toBe(true)
    expect(data.movements.find(row => row.Registro === 'Compra MSI informativa')?.['Impacto en balance']).toBe(0)
    expect(data.movements.reduce((sum, row) => sum + Number(row['Impacto en balance']), 0)).toBeCloseTo(-150)
    expect(data.movements.filter(row => row.Parcialidad).map(row => row.Parcialidad)).toEqual([3, 2, 1])
  })

  it('exporta solo el método y mes seleccionados, conservando los artículos de la operación', () => {
    const filtered = buildMovementExport({ ...source, entries: entries.filter(entry => entry.transaction.id === 'a') })
    expect(filtered.movements).toHaveLength(1)
    expect(filtered.movements[0]).toMatchObject({ Método: 'Efectivo', 'Impacto en balance': -50 })
    expect(filtered.details).toHaveLength(2)
    expect(movementCsv(filtered)).not.toContain('Crédito')
  })

  it('el CSV conserva tildes, comillas y saltos y protege el texto que parece una fórmula', () => {
    const csv = movementCsv(data)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"Café, ""El Sol"""')
    expect(csv).toContain('"\'  =1+1\nsegunda línea"')
    expect(csv).toContain('Pan · Sin categoría · 2 × 50.00')
    expect(csv).toContain(',-50,')
  })

  it('calcula los cortes como la pantalla, con primer pago y recurrentes sin duplicados', () => {
    const charge: RecurringCharge = {
      id: 'r', user_id: 'u', name: 'Teléfono', amount: 40, category_id: null, is_variable_amount: true,
      payment_method_id: card.id, frequency: 'monthly', charge_day: 5, active: true, start_date: '2026-12-01',
      end_date: null, note: null, created_at: '', updated_at: '',
    }
    const periods = buildCardPeriodGroups({ transactions, paymentMethods: methods, card, today,
      mode: 'range', bounds: { start: '2026-12-01', end: '2027-01-31' }, filterBy: 'closing',
      recurringCharges: [charge] })
    const { movements } = buildMovementExport({ ...source, periods })
    expect(movements.filter(row => row.Parcialidad).map(row => row.Parcialidad).sort()).toEqual([1, 2])
    expect(movements.filter(row => row.Registro === 'Recurrente estimado')).toHaveLength(2)
    for (const group of periods) {
      const total = movements.filter(row => row.Corte === group.key)
        .reduce((sum, row) => sum + Number(row['Impacto en balance']), 0)
      expect(total).toBeCloseTo(group.total)
    }
  })

  it('genera un libro XLSX legible con fechas, importes numéricos y texto literal', async () => {
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await movementWorkbook(data))
    const sheet = book.getWorksheet('Movimientos')!
    expect(sheet.rowCount).toBe(6)
    expect(sheet.getCell('A2').value).toBeInstanceOf(Date)
    expect(sheet.getCell('I2').value).toBeTypeOf('number')
    expect(sheet.getCell('Q2').value).toBe(operation.note)
    expect(book.getWorksheet('Desglose')?.rowCount).toBe(3)
  })
})
