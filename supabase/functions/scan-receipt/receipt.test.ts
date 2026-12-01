import { describe, expect, it } from 'vitest'

import { normalizeReceipt } from './receipt'

const categories = new Map([['c1', { id: 'categoria-despensa', name: 'Supermercado' }]])

describe('sugerencias del escáner de tickets', () => {
  it('traduce una clave permitida y conserva el monto en centavos', () => {
    expect(normalizeReceipt('```json\n{"merchant":" Mercado ", "date":"2024-02-29","totalCents":18990,"currency":"MXN","categoryKey":"c1"}\n```', categories))
      .toEqual({ merchant: 'Mercado', date: '2024-02-29', totalCents: 18990, currency: 'MXN', categoryId: 'categoria-despensa' })
  })

  it('descarta claves ajenas al espacio y valores inválidos sin perder los campos válidos', () => {
    expect(normalizeReceipt('{"merchant":"Mercado","date":"2026-02-29","totalCents":99.5,"currency":"$","categoryKey":"categoria-despensa"}', categories))
      .toEqual({ merchant: 'Mercado', date: null, totalCents: null, currency: null, categoryId: null })
  })

  it('rechaza respuestas que no sean un objeto JSON', () => {
    expect(() => normalizeReceipt('[]', categories)).toThrow()
    expect(() => normalizeReceipt('No se lee.', categories)).toThrow()
  })
})
