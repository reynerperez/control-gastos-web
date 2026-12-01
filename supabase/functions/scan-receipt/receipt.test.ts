import { describe, expect, it } from 'vitest'

import { applyReceiptDiscounts } from '../../../src/utils/receiptDiscounts'
import { normalizeReceipt } from './receipt'

const categories = new Map([['c1', { id: 'categoria-despensa', name: 'Supermercado' }]])

describe('sugerencias del escáner de tickets', () => {
  it('traduce una clave permitida y conserva el monto en centavos', () => {
    expect(normalizeReceipt('```json\n{"merchant":" Mercado ", "description":" Leche y pan ", "date":"2024-02-29","totalCents":18990,"currency":"MXN","categoryKey":"c1"}\n```', categories))
      .toMatchObject({ description: 'Leche y pan', merchant: 'Mercado', date: '2024-02-29', totalCents: 18990, currency: 'MXN', categoryId: 'categoria-despensa' })
  })

  it('descarta claves ajenas al espacio y valores inválidos sin perder los campos válidos', () => {
    expect(normalizeReceipt('{"merchant":"Mercado","date":"2026-02-29","totalCents":99.5,"currency":"$","categoryKey":"categoria-despensa"}', categories))
      .toMatchObject({ description: null, merchant: 'Mercado', date: null, totalCents: null, currency: null, categoryId: null })
  })

  it('reconoce una clave permitida con espacios y mayúsculas', () => {
    expect(normalizeReceipt('{"categoryKey":" C1 "}', categories).categoryId).toBe('categoria-despensa')
  })

  it('conserva pagos parciales y artículos legibles sin inventar identificadores o importes', () => {
    const result = normalizeReceipt(JSON.stringify({
      categoryKey: 'c1',
      payments: [{ kind: 'other', lastFour: '0042', amountCents: 1200 }, { cash: true, lastFour: null, amountCents: null }],
      items: [
        { description: 'Pan', quantity: 2, amountCents: 900, categoryKey: 'c1' },
        { description: 'Leche', amountCents: '100', categoryKey: 'ajena' },
      ],
    }), categories)
    expect(result.payments).toEqual([
      { kind: 'card', lastFour: '0042', amountCents: 1200 },
      { kind: 'cash', lastFour: null, amountCents: null },
    ])
    expect(result.items).toEqual([
      { description: 'Pan', quantity: 2, amountCents: 900, categoryId: 'categoria-despensa' },
      { description: 'Leche', quantity: null, amountCents: null, categoryId: null },
    ])
  })

  it('conserva los descuentos impresos sin modificar el importe del artículo', () => {
    const discounts = [
      { label: 'CUPON DE DESCUENTO', value: '20.47-A', itemDescription: 'Papas' },
      { label: 'Dto. fidelidad', value: '5%', itemDescription: null },
    ]
    const result = normalizeReceipt(JSON.stringify({ categoryKey: 'c1', discounts,
      items: [{ description: 'Papas', amountCents: 10220 }],
    }), categories)
    expect(result.discounts).toEqual(discounts)
    expect(result.items[0].amountCents).toBe(10220)
  })

  it('rechaza respuestas que no sean un objeto JSON', () => {
    expect(() => normalizeReceipt('[]', categories)).toThrow()
    expect(() => normalizeReceipt('No se lee.', categories)).toThrow()
  })
})

it('vincula las rebajas de cada bloque y descarta el resumen de ahorro', () => {
  const ticket = {
    categoryKey: 'c1',
    items: [
      { description: 'SCLARALIGH', discounts: [{ label: 'Rebaja 1X$33', value: '-4.00' }] },
      { description: 'PAN PITA', discounts: [{ label: 'Rebaja 1X$47', value: '-6.00' }] },
    ],
    discounts: [{ label: 'AHORRASTE', value: '$10.00' }],
  }
  expect(normalizeReceipt(JSON.stringify(ticket), categories).discounts).toEqual([
    { label: 'Rebaja 1X$33', value: '-4.00', itemDescription: 'SCLARALIGH' },
    { label: 'Rebaja 1X$47', value: '-6.00', itemDescription: 'PAN PITA' },
  ])
})

it('asocia el cupón entre códigos a las papas y conserva ambos precios de venta', () => {
  const result = normalizeReceipt(JSON.stringify({
    categoryKey: 'c1',
    productos: [
      ['PAPAS MIGUELI 500G', '102.20', 1, null, [['CUPON DE DESCUENTO', '20.47-A']]],
      ['BABY BELLA. 500 GR', '86.85', 1, null, []],
    ],
  }), categories)
  expect(result.items.map(item => item.amountCents)).toEqual([10220, 8685])
  expect(result.discounts).toEqual([
    { label: 'CUPON DE DESCUENTO', value: '20.47-A', itemDescription: 'PAPAS MIGUELI 500G' },
  ])
  expect(applyReceiptDiscounts(result).items.map(item => item.amountCents)).toEqual([8173, 8685])
})

it('aplica el ajuste de Walmart una vez aunque el ticket resuma el ahorro', () => {
  const result = normalizeReceipt(JSON.stringify({
    categoryKey: 'c1',
    productos: [
      ['SCLARALIGH', '37.00', 1, null, [['Rebaja 1X$33', '-4.00']]],
      ['PAN PITA', '53.00', 1, null, [['Rebaja 1X$47', '-6.00']]],
    ],
    discounts: [{ label: 'AHORRASTE', value: '$10.00' }],
  }), categories)
  const breakdown = applyReceiptDiscounts(result)
  expect(breakdown.items.map(item => item.amountCents)).toEqual([3300, 4700])
  expect(breakdown.pending).toBe(0)
})
