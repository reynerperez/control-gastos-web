import { describe, expect, it } from 'vitest'
import { groupAmountInput, parseAmountInput } from './amountInput'
import { formatAmount, formatCurrency, formatNumber } from './format'

describe('separación de miles', () => {
  it('agrupa desde cuatro cifras en importes y conteos', () => {
    expect(formatCurrency(1250.5)).toBe('$1,250.50')
    expect(formatAmount(1250.5)).toBe('1,250.50')
    expect(formatNumber(1250)).toBe('1,250')
  })

  it.each([
    ['1250', '1,250', 1250],
    ['1250,5', '1,250.5', 1250.5],
    ['1,250.50', '1,250.50', 1250.5],
    ['1,250,000', '1,250,000', 1250000],
  ])('mantiene el valor de %s al mostrarlo como %s', (input, grouped, amount) => {
    expect(groupAmountInput(input)).toBe(grouped)
    expect(parseAmountInput(input)).toBe(amount)
    expect(parseAmountInput(grouped)).toBe(amount)
  })
})
