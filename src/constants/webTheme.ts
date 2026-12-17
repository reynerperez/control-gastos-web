import { radius } from './theme'
import type { PaymentMethodType } from '@/types'

// Paleta de la web y del catálogo. Los componentes de Expo conservan su tema nativo.
const common = {
  ink: '#19283C', white: '#FFFFFF', black: '#10151D',
}

const light = {
  ...common,
  onAction: common.white, balance: '#DFE9F5', balanceText: '#304D70',
  incomeCard: '#EDF9F2', expenseCard: '#FFF0F1',
  background: '#F3F5F8', card: common.white, surfaceHover: '#E8EDF4',
  text: common.ink, textSecondary: '#536379', border: '#DEE5EE', borderStrong: '#AAB9CC',
  primary: '#39597F', primaryDark: '#253F60', primaryLight: '#DCE8F7', tint: '#39597F',
  income: '#007345', incomeLight: '#D1F2DF', expense: '#BD203C', expenseLight: '#FFDBDF',
  warning: '#FF8500', warningText: '#A94A00', credit: '#9F67FF', debit: '#FF9B00',
  incomeAccent: '#00874C', expenseAccent: '#DF1248',
  tabIconDefault: '#536379', tabIconSelected: '#39597F',
}

const dark: typeof light = {
  ...common,
  onAction: common.ink, balance: '#24354B', balanceText: '#CEE1FC',
  incomeCard: '#192E28', expenseCard: '#352328',
  background: '#10151D', card: '#1C2532', surfaceHover: '#283547',
  text: '#F2F6FC', textSecondary: '#B3C0D1', border: '#334154', borderStrong: '#586C86',
  primary: '#ADC9EB', primaryDark: '#91B3DA', primaryLight: '#2B405B', tint: '#ADC9EB',
  income: '#7DE0AB', incomeLight: '#204233', expense: '#FF929C', expenseLight: '#512931',
  incomeAccent: '#7DE0AB', expenseAccent: '#FF929C',
  warning: '#FBD06B', warningText: '#FBD06B', credit: '#C3A4FF', debit: '#FFC659',
  tabIconDefault: '#B3C0D1', tabIconSelected: '#ADC9EB',
}

export const palettes = { light, dark }

// También cubre los portales que Tamagui monta fuera del árbol de la vista previa.
export const curves = {
  compact: { label: 'Control compacto', px: radius.xl },
  control: { label: 'Botón y campo', px: radius.xl + radius.xs },
  card: { label: 'Tarjeta', px: 2 * radius.xl },
  panel: { label: 'Panel', px: 2 * radius.xl + radius.md },
  dialog: { label: 'Modal y hoja', px: 3 * radius.xl },
} as const

const curveStyles = Object.entries(curves).map(([name, { px }]) => `--curve-${name}: ${px}px;`).join('')
export const themeStyles = `:root {${curveStyles}}\n` + Object.entries(palettes).map(([scheme, tokens]) =>
  `:root[data-appearance="${scheme}"], :root .t_${scheme}, :root.t_${scheme} {${Object.entries(tokens).map(([name, value]) =>
    `--${name}: ${value} !important;`).join('')}}`
).join('\n')

export const methodTokens = {
  credit: 'credit',
  debit: 'debit',
  cash: 'incomeAccent',
  departmental: 'expenseAccent',
} as const satisfies Record<PaymentMethodType, keyof typeof palettes.dark>

// Las variables se resuelven en el tema más cercano, también en SVG y portales.
export const palette = {
  ...Object.fromEntries(Object.keys(light).map(key => [key, 'var(--' + key + ')'])) as typeof light,
  muted: 'var(--tabIconDefault)',
}

export function getPaymentMethodColor(type: PaymentMethodType) {
  return palette[methodTokens[type]]
}

export function translucent(color: string, percent: number) {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}
