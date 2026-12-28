import { expect, it } from 'vitest'
import { statementImpact, type StatementChange } from './statementReview'

const cut: StatementChange = {
  kind: 'statement', payment_method_id: 'tarjeta', closing_date: '2026-11-09',
  due_date: '2026-11-27', amount_cents: 12345, minimum_cents: 1000, evidence: 'Estado',
  before: { name: 'Tarjeta', due_date: '2026-11-27', amount_cents: 9000, minimum_cents: null, payments: [
    { id: 'a', paid_on: '2026-11-14', amount_cents: 100 }, { id: 'b', paid_on: '2026-11-16', amount_cents: 333 },
  ] },
  add_payments: [{ paid_on: '2026-11-17', amount_cents: 3500 }],
  remove_payment_ids: ['b'], expenses: [],
}

it('resta abonos conservados y nuevos solo una vez sin compensar diferencias', () => {
  expect(statementImpact({ ...cut, observed_remaining_cents: 8200 })).toEqual({
    previous: 8567, minimum: 0, balance: 8745, difference: 545,
  })
})
it('un saldo observado ausente no equivale a cero', () => {
  expect(statementImpact({ ...cut, add_payments: [] })).toMatchObject({ minimum: 900, difference: null })
})
