import { describe, expect, it } from 'vitest'
import { reviewProposal, reviewSelection, selectedChanges, type ReviewData } from './proposalReview'

function sample(): ReviewData {
  const changes = [1101, 1099].map((amount_cents, index) => ({
    operation_id: 'op' + index, payment_id: 'p' + index, detail_id: 'd' + index,
    expected_version: 1, amount_cents, date: '2026-11-10', evidence: 'Ticket',
    before: { description: 'Prueba', category_id: 'a' },
    after: { description: 'Prueba', category_id: 'b' },
  }))
  return {
    proposal: { id: 'demo', expires_at: '2026-11-10T19:30:00Z', changes },
    categories: ['a', 'b', 'c'].map(id => ({ id, name: id, icon: 'cart', color: '#123456' })),
    operations: changes.map(row => ({
      id: row.operation_id, date: row.date, amount: row.amount_cents / 100, type: 'expense',
      merchant: null, breakdown_status: 'not_required', version: 1,
      transactions: [{ id: row.payment_id, purchase_type: 'one_time' }],
      details: [{ id: row.detail_id, ...row.before }],
    })),
  }
}

describe('revisión de propuestas', () => {
  it('redistribuye solo las filas incluidas al centavo y conserva el original', () => {
    const data = sample()
    const edits = { op0: { values: { description: 'Nuevo', category_id: 'c' } }, op1: { included: false } }
    expect(reviewProposal(data, edits).impact).toEqual([['a', -1101], ['c', 1101]])
    expect(reviewProposal(data, {}).impact).toEqual([['a', -2200], ['b', 2200]])
    expect(reviewProposal(data, { op0: { values: { description: 'Otro', category_id: 'a' } } }).impact)
      .toEqual([['a', -1099], ['b', 1099]])
  })
  it('descarta gastos modificados, eliminados, a MSI o divididos y conceptos que ya cambiaron', () => {
    for (const patch of [{ version: 2 }, { amount: 25 }, { transactions: [] }, { details: [] },
      { transactions: [{ id: 'p0', purchase_type: 'installments' }] },
      { transactions: [{ id: 'p0', purchase_type: 'one_time' }, { id: 'p1', purchase_type: 'one_time' }] },
      { details: [{ id: 'd0', description: 'Prueba', category_id: null }] }]) {
      const data = sample()
      Object.assign(data.operations[0], patch)
      const result = reviewProposal(data, { op0: { included: true } })
      expect(result.rows[0].stale).toBe(true)
      expect(result.selected).toHaveLength(1)
    }
    const data = sample()
    data.operations = []
    expect(reviewProposal(data, {}).selected).toHaveLength(0)
  })
  it('excluye valores inválidos, sin cambios y categorías archivadas', () => {
    const data = sample()
    data.categories[1].archived = true
    expect(reviewProposal(data, {}).selected).toHaveLength(0)
    for (const description of ['Prueba', '   ', 'a'.repeat(161), 'a\nb']) {
      expect(reviewProposal(data, { op0: { values: { description, category_id: 'a' } } }).selected).toHaveLength(0)
    }
    expect(reviewProposal(data, { op0: { values: { description: 'Correcto', category_id: 'c' } } }).selected).toHaveLength(1)
  })
  it('envía únicamente los ajustes revisados con la versión y los nombres mostrados', () => {
    const data = sample()
    const { rows } = reviewProposal(data, {
      op0: { values: { description: '  Nuevo  ', category_id: 'c' } },
      op1: { included: false },
    })
    expect(selectedChanges(rows, data.categories)).toEqual([{
      operation_id: 'op0', expected_version: 1, merchant: null,
      description: 'Nuevo', category_id: 'c', previous_category_name: 'a', category_name: 'c',
    }])
  })
  it('invalida la confirmación al cambiar la selección, el concepto, la evidencia o el catálogo', () => {
    const data = sample()
    const original = reviewSelection(data, {})
    expect(reviewSelection(data, { op0: { included: false } })).not.toBe(original)
    expect(reviewSelection(data, { op0: { values: { description: 'Corregido', category_id: 'b' } } })).not.toBe(original)
    data.categories[1].name = 'Otro nombre'
    expect(reviewSelection(data, {})).not.toBe(original)
    const renamed = reviewSelection(data, {})
    data.proposal.changes[1].evidence = 'Nueva evidencia'
    expect(reviewSelection(data, {})).not.toBe(renamed)
  })
})
