import type { ReceiptScan } from '@/hooks/useData'

const normalizeName = (value: string) => value.trim().toLocaleLowerCase('es').replace(/\s+/g, ' ')

function discountCents(raw: string, gross: number) {
  const match = /^[-−]?\s*\$?\s*(\d+(?:[.,]\d{3})*[.,]\d{2}|\d+(?:[.,]\d{1,2})?)\s*(%)?\s*[-−]?\s*[A-Z]?$/i.exec(raw.trim())
  if (!match) return null
  const number = Number(match[1].replace(/[.,](?=\d{3}[.,])/g, '').replace(',', '.'))
  return match[2] ? Math.round(gross * number / 100) : Math.round(number * 100)
}

export function applyReceiptDiscounts(receipt: Pick<ReceiptScan, 'items' | 'discounts'>) {
  const items = (receipt.items ?? []).map(item => ({ ...item }))
  const discounts = receipt.discounts ?? []
  let pending = discounts.length
  for (const item of items) {
    const name = normalizeName(item.description)
    if (items.filter(row => normalizeName(row.description) === name).length !== 1) continue
    const gross = item.amountCents
    if (gross === null) continue
    const related = discounts.filter(row => row.itemDescription && normalizeName(row.itemDescription) === name)
    const amounts = related.map(row => discountCents(row.value ?? '', gross))
    if (amounts.some(value => value === null)) continue
    const net = gross - amounts.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    if (net < 0) continue
    item.amountCents = net
    pending -= related.length
  }
  return { items, pending }
}
