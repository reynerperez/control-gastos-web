import { PaymentMethodType } from '@/types'

/** Colores disponibles para las categorías (selector de Ajustes) */
export const COLOR_OPTIONS = [
  '#CA8053',
  '#577EBB',
  '#88679F',
  '#B34C56',
  '#C57488',
  '#48998C',
  '#B58A37',
  '#788C50',
  '#538FA8',
  '#85AD91',
  '#913E70',
  '#896657',
]

/** Tipos de método de pago con su etiqueta */
export const PAYMENT_TYPE_OPTIONS: { key: PaymentMethodType; label: string }[] = [
  { key: 'cash', label: 'Efectivo' },
  { key: 'debit', label: 'Débito' },
  { key: 'credit', label: 'Crédito' },
  { key: 'departmental', label: 'Departamental' },
]
