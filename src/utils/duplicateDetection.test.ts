import { describe, expect, it } from 'vitest'
import type { Operation } from '@/types'
import { captureWarning, duplicateLevel, findDuplicatePairs, indexOperations } from './duplicateDetection'

const operation: Operation = {
  id: 'op', household_id: 'casa', user_id: 'otro', type: 'expense', amount: 850,
  merchant: 'Walmart México', date: '2026-12-31', note: null, latitude: null, longitude: null,
  breakdown_status: 'completed', version: 1, created_at: '2027-01-19',
  details: [{ id: 'd', operation_id: 'op', description: 'Despensa semanal', category_id: 'cat',
    quantity: 1, unit_price: 850, created_at: '' }],
  transactions: [{ id: 'p', operation_id: 'op', payment_method_id: 'nu', amount: 850 }],
}
const draft = {
  type: operation.type, amountCents: 85000, merchant: '  WAL-MART   Mexico ', date: operation.date,
  concept: 'despensa semanal', categoryId: 'cat', payments: [{ method_id: 'nu', amount: 850 }],
}
const find = indexOperations([operation])

describe('Posibles movimientos duplicados', () => {
  it.each([[69, 'none'], [70, 'review'], [79, 'review'], [80, 'warn'], [89, 'warn'],
    [90, 'confirm'], [100, 'confirm']] as const)('clasifica %i puntos', (score, level) => {
    expect(duplicateLevel(score)).toBe(level)
  })

  it('normaliza variantes de comercio y compara autores distintos por fecha de operación', () => {
    expect(captureWarning(find, draft)).toMatchObject({ score: 100, level: 'confirm' })
    expect(find({ ...draft, merchant: 'México Walmart' })[0].score).toBe(100)
    expect(find({ ...draft, merchant: 'Walmart Mexco' })[0].score).toBe(97)
    expect(captureWarning(find, { ...draft, date: '2027-01-01', concept: 'Compras' }))
      .toMatchObject({ score: 88, level: 'warn' })
  })

  it.each([['2027-01-02', 85], ['2026-12-28', 80], ['2027-01-04', undefined]] as const)(
    'usa días naturales dentro de la ventana para %s', (date, score) => {
      expect(find({ ...draft, date })[0]?.score).toBe(score)
    })

  it.each([[85100, 90], [85101, 80], [84500, 80], [85501, undefined]] as const)(
    'compara en centavos con el límite de cinco pesos para %i', (amountCents, score) => {
      expect(find({ ...draft, amountCents })[0]?.score).toBe(score)
    })

  it('aplica el uno por ciento sobre el importe registrado', () => {
    const match = indexOperations([{ ...operation, amount: 200 }])
    expect(match({ ...draft, amountCents: 20200 })[0].score).toBe(80)
    expect(match({ ...draft, amountCents: 20201 })).toEqual([])
  })

  it('no avisa con comercios diferentes aunque el resto sume 80', () => {
    const other = { ...draft, merchant: 'Oxxo' }
    expect(find(other)[0]).toMatchObject({ score: 80, differentMerchants: true })
    expect(captureWarning(find, other)).toBeUndefined()
  })

  it('no otorga puntos por datos vacíos ni muestra coincidencias débiles', () => {
    const lookup = indexOperations([{ ...operation, merchant: null, details: [] }])
    const input = { ...draft, merchant: '', concept: 'Alimentos', categoryId: null }
    expect(lookup(input)[0]).toMatchObject({ score: 70, level: 'review' })
    expect(captureWarning(lookup, input)).toBeUndefined()
  })

  it('excluye la propia operación y separa ingresos de gastos', () => {
    expect(find({ ...draft, excludeId: 'op' })).toEqual([])
    expect(find({ ...draft, type: 'income' })).toEqual([])
    expect(indexOperations([{ ...operation, type: 'income' }])({ ...draft, type: 'income' })[0].score).toBe(100)
  })

  it('compara pagos divididos sin importar el orden y excluye las parcialidades', () => {
    const split = indexOperations([{ ...operation, transactions: [
      { ...operation.transactions[0], amount: 600, purchase_type: 'installments', installments_count: 6 },
      { id: 'b', operation_id: 'op', payment_method_id: 'cash', amount: 250 },
    ] }])
    const payments = [{ method_id: 'cash', amount: 250 }, { method_id: 'nu', amount: 600 }]
    expect(split({ ...draft, payments })).toHaveLength(1)
    expect(split({ ...draft, payments })[0].score).toBe(100)
    expect(split(draft)[0].score).toBe(95)
    expect(split({ ...draft, amountCents: 10000 })).toEqual([])
    expect(split({ ...draft, amountCents: 25000 })).toEqual([])
  })

  it('elige la mejor coincidencia que sí debe mostrarse', () => {
    const lookup = indexOperations([{ ...operation, id: 'otra', date: '2026-12-30' }, operation])
    expect(captureWarning(lookup, draft)?.operation.id).toBe('op')
  })
})

describe('Revisión de duplicados en el historial', () => {
  const copy = { ...operation, id: 'copy', user_id: 'u', created_at: '2027-01-20' }
  const weak = { ...operation, id: 'weak', merchant: 'Cine', details: [], created_at: '2027-01-21' }

  it('no genera pares con una sola operación aunque aparezca varias veces', () => {
    expect(findDuplicatePairs([])).toEqual([])
    expect(findDuplicatePairs([operation, operation])).toEqual([])
  })

  it('genera tres pares distintos para tres registros y ordena por puntuación', () => {
    const pairs = findDuplicatePairs([weak, copy, operation, copy])
    expect(pairs.map(pair => pair.score)).toEqual([100, 70, 70])
    expect(new Set(pairs.map(pair => pair.key)).size).toBe(3)
    expect(pairs[0]).toMatchObject({ first: operation, second: copy, level: 'confirm' })
    expect(pairs[1]).toMatchObject({ differentMerchants: true, level: 'review' })
    expect(findDuplicatePairs([operation, copy, weak])).toEqual(pairs)
  })

  it('busca coincidencias en todo el desglose sin multiplicar puntos', () => {
    const other = { ...operation.details[0], description: 'Papelería', category_id: 'libros' }
    const [pair] = findDuplicatePairs([operation, { ...copy, details: [other, ...operation.details, ...operation.details] }])
    expect(pair.score).toBe(100)
    expect(pair.reasons).toContain('concepto similar')
    expect(pair.reasons).toContain('misma categoría')
  })

  it('respeta el hogar, tipo, ventana natural y límites de importe', () => {
    for (const change of [{ household_id: 'fuera' }, { type: 'income' as const }, { date: '2027-01-04' }, { amount: 855.01 }]) {
      expect(findDuplicatePairs([operation, { ...copy, ...change }])).toEqual([])
    }
    expect(findDuplicatePairs([operation, { ...copy, date: '2027-01-03' }])[0].score).toBe(80)
  })

  it('compara los pagos de un ticket dividido por el total incluso si cambia el orden', () => {
    const payments = [
      { ...operation.transactions[0], amount: 400, purchase_type: 'installments' as const, installments_count: 4 },
      { ...operation.transactions[0], id: 'cash', amount: 450, payment_method_id: 'cash' },
    ]
    const pairs = findDuplicatePairs([{ ...operation, transactions: payments },
      { ...copy, transactions: [...payments].reverse() }, { ...weak, amount: 100 }])
    expect(pairs).toHaveLength(1)
    expect(pairs[0].score).toBe(100)
  })
})
