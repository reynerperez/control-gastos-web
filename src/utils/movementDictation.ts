import type { Category, PaymentMethod, TransactionType } from '@/types'
import { parseAmountInput } from './amountInput'
import { toISODate } from './format'

export type MovementModelDraft = {
  type: TransactionType | null
  amount: number | null
  merchant: string | null
  concept: string | null
  date: string | null
  note: string | null
  categoryName: string | null
  paymentName: string | null
}

const numbers = new Map([
  ...'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve'
    .split(' ').map((word, index) => [word, index] as const),
  ...'treinta cuarenta cincuenta sesenta setenta ochenta noventa'.split(' ').map((word, index) => [word, (index + 3) * 10] as const),
  ...'cien doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos'
    .split(' ').map((word, index) => [word, (index + 1) * 100] as const),
  ['un', 1], ['una', 1], ['veintiun', 21], ['ciento', 100],
])
const numberWord = `(?:${[...numbers.keys(), 'mil'].join('|')})`
const spokenAmount = `${numberWord}\\b(?:\\s+(?:y\\s+)?${numberWord}\\b)*`
const digits = String.raw`\d+(?:[.,]\d+)*`
const amountPattern = `(?:${digits}|${spokenAmount})`
const expense = String.raw`\b(?:gaste|pague|compre|gasto|pago|compra)\b`
const income = String.raw`\b(?:recibi|cobre|ingrese|me pagaron|me depositaron|ingreso)\b`

function normalize(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function parseSpokenAmount(value: string) {
  if (/^\d/.test(value)) return parseAmountInput(value)
  const parts = value.split(/\s+mil\b|^mil\b/)
  if (parts.length > 2) return NaN
  const sum = (text: string) => text.trim().split(/\s+/).reduce((total, word) => total + (numbers.get(word) ?? 0), 0)
  return parts.length === 2 ? (parts[0] ? sum(parts[0]) : 1) * 1_000 + sum(parts[1]) : sum(value)
}

export function interpretMovementDictation(text: string, options: {
  type: TransactionType
  categories: Category[]
  paymentMethods: PaymentMethod[]
  today?: Date
  model?: MovementModelDraft
}) {
  const clean = text.trim().replace(/\s+/g, ' ')
  // Conserva los signos y separadores de los importes al quitar los acentos.
  const plain = clean.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const isExpense = new RegExp(expense).test(plain)
  const isIncome = new RegExp(income).test(plain)
  if (isExpense && isIncome) return null
  const type = isIncome ? 'income' : isExpense ? 'expense' : options.model?.type ?? undefined
  const today = options.today ?? new Date()
  const modelDate = options.model?.date
  const dateText = plain.match(/\b(?:anteayer|ayer|hoy|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{4})?)\b/)?.[0]
    ?? (modelDate && /^\d{4}-\d{2}-\d{2}$/.test(modelDate) ? modelDate : undefined)
  let date: string | undefined
  if (dateText) {
    if (/^(?:anteayer|ayer|hoy)$/.test(dateText)) {
      const offset = dateText === 'anteayer' ? 2 : dateText === 'ayer' ? 1 : 0
      date = toISODate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset))
    } else {
      const parts = dateText.split(/[-/]/).map(Number)
      const [day, month, year = today.getFullYear()] = dateText.includes('-') ? parts.reverse() : parts
      const candidate = new Date(year, month - 1, day)
      if (candidate.getFullYear() === year && candidate.getMonth() === month - 1 && candidate.getDate() === day) date = toISODate(candidate)
    }
  }

  const amounts = [...plain.matchAll(new RegExp(`\\$\\s*(${digits})|\\b(${amountPattern})\\s*(?:pesos?|mxn)\\b`, 'g'))]
  const firstAmount = plain.match(new RegExp(`(?:${expense}|${income})\\s+(?:de\\s+|por\\s+)?(${amountPattern})(?!\\d|[.,/-]\\d)`))
  const rawAmount = amounts.length === 1 ? amounts[0][1] ?? amounts[0][2] : amounts.length === 0 ? firstAmount?.[1] : undefined
  const foreignCurrency = /\b(?:dolares?|usd|euros?|eur)\b/.test(plain) || clean.includes('€')
  const amount = foreignCurrency || amounts.length > 1 ? NaN : rawAmount ? parseSpokenAmount(rawAmount) : options.model?.amount ?? NaN

  const boundary = /[;.!?]|\s+(?:hoy\b|ayer\b|anteayer\b|el\s+\d|pag(?:u[eé]|ado)\s+con\b|con\b|en efectivo\b|concepto\b|categor[ií]a\b|nota\b|por\b|para\b|\$?\d[\d.,]*\s+pesos?\b)/i
  function field(marker: RegExp) {
    const match = marker.exec(clean)
    if (!match) return undefined
    const value = clean.slice(match.index + match[0].length).split(boundary)[0].replace(/^[\s,:-]+|[\s,]+$/g, '')
    return value || undefined
  }
  const merchant = field(/\b(?:comercio|origen)\s*[: ]\s*/i)
    ?? options.model?.merchant ?? (type === 'income' ? field(/\bde\s+(?!hoy\b|ayer\b|\d)/i) : field(/\ben\s+(?!efectivo\b|\d)/i))
  const concept = field(/\b(?:concepto\s*[: ]\s*|por\s+(?!\$?\d)|para\s+)/i) ?? options.model?.concept ?? undefined
  const note = clean.match(/\bnota\s*[: ]\s*(.+)/i)?.[1]?.trim() ?? options.model?.note ?? undefined
  const categoryName = normalize(field(/\bcategor[ií]a\s*[: ]\s*/i) ?? options.model?.categoryName ?? concept ?? '')
  const categories = options.categories.filter(category => !category.archived && category.type === (type ?? options.type) &&
    categoryName && [category.name, category.short_name].some(name => name && normalize(name) === categoryName))

  const payment = plain.match(/\b(?:con\s+|en\s+efectivo\b|(?:a|por)\s+(?:la\s+)?tarjeta\s+)/)
  const paymentText = payment ? normalize(plain.slice(payment.index)) : ''
  const lastFour = paymentText.match(/\b(?:termina(?:cion|da)?(?: en)?|ultimos cuatro) (\d{4})\b/)?.[1]
  const modelPayment = normalize(options.model?.paymentName ?? '')
  const methods = options.paymentMethods.filter(method => {
    if (lastFour) return method.type !== 'cash' && method.last_four_digits === lastFour
    const name = normalize(method.name)
    return (!!name && modelPayment === name) || (!!paymentText && ((method.type === 'cash' && /\befectivo\b/.test(paymentText)) ||
      (!!name && ` ${paymentText} `.includes(` ${name} `))))
  })

  const category = categories.length === 1 ? categories[0] : undefined
  const method = methods.length === 1 ? methods[0] : undefined
  const model = options.model
  const agreesWithModel = (value?: string | null, suggestion?: string | null) =>
    !!value && !!suggestion && normalize(value) === normalize(suggestion)
  return {
    type, merchant, concept, date, note, foreignCurrency,
    amount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
    categoryId: category?.id,
    methodId: method?.id,
    paymentMentioned: !!modelPayment || /\b(?:tarjeta|efectivo|transferencia|credito|debito)\b/.test(paymentText) || methods.length > 0,
    ai: {
      type: !!type && type === model?.type,
      amount: Number.isFinite(amount) && amount === model?.amount,
      merchant: agreesWithModel(merchant, model?.merchant),
      concept: agreesWithModel(concept, model?.concept),
      date: !!date && date === model?.date,
      note: agreesWithModel(note, model?.note),
      category: agreesWithModel(category?.name, model?.categoryName) || agreesWithModel(category?.short_name, model?.categoryName),
      method: agreesWithModel(method?.name, model?.paymentName),
    },
  }
}
