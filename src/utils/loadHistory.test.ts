import { describe, expect, it, vi } from 'vitest'
import { loadHistory } from './loadHistory'

describe('Carga del historial', () => {
  it.each([0, 1, 1000, 1001, 2350])('recupera %i filas sin pedir páginas sobrantes', async count => {
    const rows = Array.from({ length: count }, (_, i) => ({
      id: String(i), operation_id: String(Math.floor((i + 1) / 2)),
    }))
    const page = vi.fn(async (from: number, to: number) => ({
      data: rows.slice(from, to + 1), count, error: null,
    }))
    expect(await loadHistory(page)).toEqual(rows)
    expect(page).toHaveBeenCalledTimes(Math.max(1, Math.ceil(count / 1000)))
  })

  it('avanza por las filas recibidas aunque el servidor limite cada respuesta', async () => {
    const rows = ['a', 'b', 'c'].map(id => ({ id }))
    expect(await loadHistory(async from => ({
      data: rows.slice(from, from + 2), count: rows.length, error: null,
    }))).toEqual(rows)
  })

  it.each([
    { data: null, count: null, error: 'Sin conexión' },
    { data: [], count: 2, error: null },
    { data: [{ id: 'a' }], count: 2, error: null },
    { data: [{ id: 'b' }], count: 3, error: null },
    { data: [{ id: 'b' }], count: null, error: null },
  ])('descarta las páginas anteriores ante una respuesta inconsistente %o', async second => {
    expect(await loadHistory(async from => from === 0
      ? { data: [{ id: 'a' }], count: 2, error: null }
      : second)).toBeNull()
  })
})
