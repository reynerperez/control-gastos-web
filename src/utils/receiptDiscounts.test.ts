import { expect, it } from 'vitest'
import { applyReceiptDiscounts } from './receiptDiscounts'

it('aplica el cupón al artículo y deja pendiente el descuento general', () => {
  const item = { description: 'Papas', quantity: 1, amountCents: 10220, categoryId: null }
  const result = applyReceiptDiscounts({ items: [item], discounts: [
    { label: 'CUPON', value: '20.47-A', itemDescription: ' PAPAS ' },
    { label: 'Rebaja', value: '10%', itemDescription: null },
  ] })
  expect(result).toEqual({ items: [{ ...item, amountCents: 8173 }], pending: 1 })
})
