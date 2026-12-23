import { CURRENCY } from '@/constants/currency';

let numberFormatter: Intl.NumberFormat | undefined;
let amountFormatter: Intl.NumberFormat | undefined;

export function formatNumber(value: number): string {
  numberFormatter ??= new Intl.NumberFormat(CURRENCY.locale, {
    useGrouping: true,
    maximumFractionDigits: 20,
  });
  return numberFormatter.format(value);
}

export function formatAmount(value: number): string {
  amountFormatter ??= new Intl.NumberFormat(CURRENCY.locale, {
    useGrouping: true,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amountFormatter.format(value);
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat(CURRENCY.locale, {
    style: 'currency',
    useGrouping: true,
    currency: CURRENCY.code,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatCompactCurrency(amount: number): string {
  return new Intl.NumberFormat(CURRENCY.locale, {
    style: 'currency',
    currency: CURRENCY.code,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(amount);
}

/** Returns YYYY-MM-DD for a given Date (local time). */
export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns YYYY-MM-01 (first day) for the month of a given Date. */
export function toMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

const MONTHS_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function formatMonthLabel(date: Date): string {
  return `${MONTHS_ES[date.getMonth()]} ${date.getFullYear()}`;
}

/** Formats an ISO date string (YYYY-MM-DD) as a friendly local date. */
export function formatDateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(CURRENCY.locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
