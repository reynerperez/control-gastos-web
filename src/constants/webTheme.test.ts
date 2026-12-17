import { describe, expect, it } from 'vitest'
import { categoryColorWeight, getPaymentMethodColor, palettes, methodTokens } from './webTheme'
import { COLOR_OPTIONS } from './settings'

function luminance(hex: string) {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
  const [r, g, b] = channels.map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('Identidad financiera web', () => {
  it('mantiene el mismo significado en cada tema', () => {
    expect(methodTokens).toEqual({
      credit: 'credit', debit: 'debit', cash: 'incomeAccent', departmental: 'expenseAccent',
    })
    expect(getPaymentMethodColor('credit')).toBe('var(--credit)')
    expect(getPaymentMethodColor('debit')).toBe('var(--debit)')
  })

  for (const [theme, colors] of Object.entries(palettes)) {
    it(`conserva el contraste de textos e importes en ${theme}`, () => {
      for (const [text, background] of [
        ['income', 'incomeCard'], ['expense', 'expenseCard'], ['balanceText', 'balance'],
        ['warningText', 'card'], ['warningText', 'background'], ['primary', 'primaryLight'],
        ['onPrimaryButton', 'primaryButton'], ['onPrimaryButton', 'primaryButtonHover'],
        ['onPrimaryButton', 'primaryButtonPressed'], ['onAction', 'primary'], ['onAction', 'expense'], ['textSecondary', 'card'],
        ['primary', 'background'], ['primary', 'surfaceHover'], ['textSecondary', 'surfaceHover'],
        ['creditText', 'creditLight'], ['income', 'incomeLight'], ['expense', 'expenseLight'], ['onAction', 'primaryDark'],
      ] as const) {
        const a = luminance(colors[text])
        const b = luminance(colors[background])
        expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), text).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})

function mix(a: string, b: string, percent: number) {
  return '#' + [1, 3, 5].map(i => {
    const x = parseInt(a.slice(i, i + 2), 16)
    const y = parseInt(b.slice(i, i + 2), 16)
    return Math.round(y + (x - y) * percent / 100).toString(16).padStart(2, '0')
  }).join('')
}

for (const [theme, colors] of Object.entries(palettes)) {
  it(`distingue los iconos de categoría sobre su círculo en ${theme}`, () => {
    for (const color of COLOR_OPTIONS) {
      const ink = luminance(mix(color, colors.text, categoryColorWeight))
      for (const surface of [colors.background, colors.card, colors.surfaceHover]) {
        const badge = luminance(mix(color, surface, 13))
        expect((Math.max(ink, badge) + 0.05) / (Math.min(ink, badge) + 0.05), color).toBeGreaterThanOrEqual(3)
      }
    }
  })
}
