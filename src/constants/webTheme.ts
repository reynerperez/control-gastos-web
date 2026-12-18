import { radius } from './theme'
import type { PaymentMethodType } from '@/types'

// Paleta de la web y del catálogo. Los componentes de Expo conservan su tema nativo.
const common = {
  brand: '#538FA8',
  // Variante de la marca con contraste suficiente para la etiqueta clara.
  primaryButton: '#40778E', primaryButtonHover: '#37697E', primaryButtonPressed: '#305C70',
  onPrimaryButton: '#F1FAFD',
  ink: '#252936', white: '#FFFFFF', black: '#171720',
}

const light = {
  ...common,
  onAction: common.white, balance: '#E2EEF2', balanceText: '#2C5364',
  incomeCard: '#EDF5EF', expenseCard: '#FCEDEA',
  background: '#F5F5F8', card: '#FDFDFF', surfaceHover: '#EBECF2',
  text: common.ink, textSecondary: '#5E6272', border: '#DFE1E9', borderStrong: '#AEB3C2',
  primary: '#33667C', primaryDark: '#264F60', primaryLight: '#DFEFF5', tint: '#33667C',
  income: '#30684F', incomeLight: '#D9EDE1', expense: '#A73732', expenseLight: '#FADBD6',
  warning: '#B66C19', warningText: '#884B12', credit: '#88679F', creditText: '#66437D', creditLight: '#EADFF1', debit: '#B45729',
  // En claro, mezclar crédito al 5 % sobre la tarjeta la confunde con el fondo.
  installmentSurface: '#FCFAFF', installmentOutline: 'color-mix(in srgb, var(--credit) 22%, transparent)',
  incomeAccent: '#41785C', expenseAccent: '#BD4840',
  tabIconDefault: '#5E6272', tabIconSelected: '#33667C',
}

const dark: typeof light = {
  ...common,
  onAction: common.black, balance: '#29383E', balanceText: '#F3F6F7',
  incomeCard: '#202E2C', expenseCard: '#392429',
  background: '#15191B', card: '#21272A', surfaceHover: '#2E3639',
  text: '#F3F6F7', textSecondary: '#BAC4C8', border: '#3B4448', borderStrong: '#647277',
  primary: '#8CC5DB', primaryDark: '#6AABC5', primaryLight: '#233C48', tint: '#8CC5DB',
  income: '#98D6B4', incomeLight: '#283F38', expense: '#FF9D90', expenseLight: '#522D30',
  installmentSurface: 'color-mix(in srgb, var(--credit) 5%, transparent)', installmentOutline: 'transparent',
  incomeAccent: '#98D6B4', expenseAccent: '#FF9D90',
  warning: '#EDC172', warningText: '#EDC172', credit: '#C3A1D9', creditText: '#E2C8F2', creditLight: '#493653', debit: '#EDA371',
  tabIconDefault: '#BAC4C8', tabIconSelected: '#8CC5DB',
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
// Las nueve regiones de border-image mantienen fijas las esquinas y estiran
// solo los lados. El recorte deja visible la mitad interior del trazo.
function curvedBorder(r: number, color: string, sheet = false, thickness = 1) {
  const n = 2 * r + 4
  const c = r * 0.15
  const top = `M0 ${r} C0 ${c} ${c} 0 ${r} 0 H${n-r} C${n-c} 0 ${n} ${c} ${n} ${r}`
  const bottom = sheet
    ? `V${n} H0 Z`
    : `V${n-r} C${n} ${n-c} ${n-c} ${n} ${n-r} ${n} H${r} C${c} ${n} 0 ${n-c} 0 ${n-r} Z`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><path d="${top} ${bottom}" fill="none" stroke="${color}" stroke-width="${2 * thickness}"/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${r} / ${r}px`
}

function curvedBorders(t: typeof light) {
  const compact = curves.compact.px
  const control = curves.control.px
  return `
    --edge-field: ${curvedBorder(control, t.border)};
    --edge-hover: ${curvedBorder(control, t.borderStrong)};
    --edge-focus: ${curvedBorder(control, t.textSecondary)};
    --edge-error: ${curvedBorder(control, t.expense)};
    --edge-warning: ${curvedBorder(control, t.warning + '66')};
    --edge-primary: ${curvedBorder(control, t.primary)};
    --edge-menu: ${curvedBorder(curves.card.px, t.border)};
    --edge-installment: ${curvedBorder(curves.card.px, t.installmentOutline.replace('var(--credit)', t.credit))};
    --edge-selected: ${curvedBorder(compact, t.primary, false, 2)};
    --edge-compact-strong: ${curvedBorder(compact, t.borderStrong)};
    --edge-compact: ${curvedBorder(compact, t.border)};
    --edge-expense: ${curvedBorder(compact, t.expense + '66')};
    --edge-income: ${curvedBorder(compact, t.income + '66')};
    --edge-assisted: ${curvedBorder(compact, `color-mix(in srgb, ${t.brand} 48%, ${t.border})`)};
    --edge-active: ${curvedBorder(compact, t.primary)};
    --edge-dialog: ${curvedBorder(curves.dialog.px, t.border)};
    --edge-sheet: ${curvedBorder(curves.dialog.px, t.border, true)};
  `
}

export const themeStyles = `:root {${curveStyles}}\n` + Object.entries(palettes).map(([scheme, tokens]) =>
  `:root[data-appearance="${scheme}"], :root .t_${scheme}, :root.t_${scheme} {${curvedBorders(tokens)}${Object.entries(tokens).map(([name, value]) =>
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

// Conserva el color guardado y acerca el trazo al texto del tema para dar contraste.
export const categoryColorWeight = 65

export function categoryInk(color: string) {
  if (!color.startsWith('#')) return color
  return `color-mix(in srgb, ${color} ${categoryColorWeight}%, ${palette.text})`
}
