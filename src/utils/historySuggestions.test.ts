import { describe, expect, it } from 'vitest'

import type { Operation } from '@/types'
import { getHistorySuggestions } from './historySuggestions'

function movement(id: string, merchant: string, descriptions: string[], date: string, type: Operation['type'] = 'expense'): Operation {
  return {
    id, merchant, date, type, created_at: date, amount: 0, user_id: 'usuario', household_id: 'hogar',
    note: null, latitude: null, longitude: null, breakdown_status: 'not_required', version: 1, transactions: [],
    details: descriptions.map((description, index) => ({
      id: id + '-' + index, operation_id: id, description, category_id: null,
      quantity: 1, unit_price: 1, created_at: date,
    })),
  }
}

describe('sugerencias del historial', () => {
  it('agrupa variantes y ordena por coincidencia, frecuencia y fecha', () => {
    const operations = [
      movement('1', 'Super Café', [], '2026-10-01'),
      movement('2', 'CÁFE Central', [], '2026-09-01'),
      movement('3', 'Café Central', [], '2026-10-01'),
      movement('4', 'Café Norte', [], '2026-12-01'),
      movement('5', 'Café Nómina', [], '2026-12-01', 'income'),
    ]

    expect(getHistorySuggestions(operations, ' cafe ', { type: 'expense', field: 'merchant' })
      .map(({ label }) => label)).toEqual(['Café Central', 'Café Norte', 'Super Café'])
  })

  it('prioriza el comercio, mantiene alternativas y excluye el movimiento en edición', () => {
    const operations = [
      movement('1', 'Tienda', ['Despensa', 'Despensa', 'Despensa'], '2026-10-01'),
      movement('2', 'TIENDA', ['Limpieza'], '2026-11-01'),
      movement('3', 'Otra tienda', ['Pan'], '2026-12-01'),
      movement('4', 'Tienda', ['Borrador en edición'], '2026-12-01'),
    ]

    expect(getHistorySuggestions(operations, '', {
      type: 'expense', field: 'concept', merchant: 'tienda', excludeId: '4',
    }).map(({ label }) => label)).toEqual(['Limpieza', 'Despensa', 'Pan'])
  })
})
