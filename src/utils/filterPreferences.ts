import type { FiltersState } from '@/contexts/FiltersContext'
import type { PeriodState } from '@/contexts/PeriodContext'
import { parseISODate } from '@/utils/bankingDates'
import { toISODate } from '@/utils/format'

function browserPreference<State>(
  key: string,
  decode: (value: Record<string, unknown>) => State | undefined,
  encode: (state: State) => object,
) {
  return {
    read: () => {
      try {
        const raw = localStorage.getItem(key)
        const value: unknown = raw ? JSON.parse(raw) : null
        return value && typeof value === 'object' && !Array.isArray(value)
          ? decode(value as Record<string, unknown>)
          : undefined
      } catch {
        return undefined
      }
    },
    write: (state: State) => {
      try {
        localStorage.setItem(key, JSON.stringify(encode(state)))
      } catch {
        // Los filtros siguen funcionando en memoria si el navegador bloquea el almacenamiento.
      }
    },
  }
}

function selectedIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string'))] : []
}

function storedDate(value: unknown) {
  const date = typeof value === 'string' ? parseISODate(value) : null
  return date && toISODate(date) === value ? date : null
}

export function filterPreferences(userId: string) {
  const prefix = `control-gastos:preferencias:v1:${userId}`

  return {
    filters: browserPreference<FiltersState>(
      `${prefix}:filtros`,
      value => ({
        typeFilter: value.typeFilter === 'income' || value.typeFilter === 'expense'
          ? value.typeFilter
          : 'all',
        selectedCategories: selectedIds(value.selectedCategories),
        selectedPaymentMethods: selectedIds(value.selectedPaymentMethods),
        onlyPending: value.onlyPending === true,
        hideMsi: value.hideMsi === true,
      }),
      state => state,
    ),
    period: browserPreference<PeriodState>(
      `${prefix}:periodo`,
      value => {
        const month = storedDate(value.month)
        if (!month) return undefined
        if (value.mode === 'range') {
          const start = storedDate(value.rangeStart)
          const end = storedDate(value.rangeEnd)
          if (!start || !end || start > end) return undefined
          return { mode: 'range', month, rangeStart: toISODate(start), rangeEnd: toISODate(end) }
        }
        const mode = value.mode === 'all' ? 'all' : 'month'
        return { mode, month, rangeStart: null, rangeEnd: null }
      },
      state => ({ ...state, month: toISODate(state.month) }),
    ),
  }
}
