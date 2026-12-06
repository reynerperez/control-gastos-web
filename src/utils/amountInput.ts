import { formatNumber } from '@/utils/format'

export function normalizeAmountInput(value: string): string {
  const text = value.trim()
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(text)) return text.replace(/,/g, '')
  return text.replace(',', '.')
}

/** Agrupa los miles al salir del campo y conserva los decimales escritos. */
export function groupAmountInput(value: string): string {
  const normalized = normalizeAmountInput(value)
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return value

  const [integer, decimals] = normalized.split('.')
  const grouped = formatNumber(Number(integer))
  return decimals === undefined ? grouped : `${grouped}.${decimals}`
}

export function parseAmountInput(value: string): number {
  const normalized = normalizeAmountInput(value)
  return /^(\d+(\.\d*)?|\.\d+)$/.test(normalized) ? Number(normalized) : Number.NaN
}
