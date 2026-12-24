// Hogar ficticio y reloj fijo para comparar modelos sin sesión ni red de producción.
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer, readHousehold } from './dist/check.mjs'

const id = (n) => '11111111-1111-4111-8111-' + String(n).padStart(12, '0')

export function createFixture(compact) {
  const categories = ['Despensa', 'Ocio · Salidas', 'Transporte', 'Hogar'].map((name, i) => ({
    id: id(i),
    name,
    type: 'expense',
    archived: false,
  }))
  const payment_methods = [
    { id: id(10), name: 'Efectivo', type: 'cash' },
    { id: id(11), name: 'Azul', type: 'credit', closing_day: 9, due_day: 15 },
    { id: id(12), name: 'Sol', type: 'credit', closing_day: 9, due_day: 20 },
  ]
  const transactions = []
  function purchase(date, merchant, category, amount, method = 10, months = 1) {
    const n = 100 + transactions.length
    transactions.push({
      id: id(n),
      operation_id: id(n + 100),
      amount,
      payment_method_id: id(method),
      operation: {
        id: id(n + 100),
        date,
        merchant,
        type: 'expense',
        amount,
        created_at: date,
        details: [{ category_id: id(category), quantity: 1, unit_price: amount }],
      },
      ...(months > 1 && {
        purchase_type: 'installments',
        installments_count: months,
        installments_start_date: date.slice(0, 8) + '09',
      }),
    })
  }
  purchase('2026-10-01', 'Mercado', 0, 2000)
  purchase('2026-10-02', 'Cine', 1, 250)
  purchase('2026-10-04', 'Autobús', 2, 500)
  purchase('2026-11-01', 'Mercado', 0, 1300.25)
  purchase('2026-11-03', 'Frutería', 0, 1199.75)
  purchase('2026-11-05', 'Cine', 1, 1100)
  purchase('2026-11-06', 'Autobús', 2, 400)
  purchase('2026-09-01', 'Mesa', 3, 300, 11, 2)
  purchase('2026-11-01', 'Silla', 3, 600, 11, 2)
  purchase('2026-11-02', 'Lámpara', 3, 900, 12, 3)
  const card_statements = [
    {
      id: id(15),
      payment_method_id: id(11),
      closing_date: '2026-10-09',
      due_date: '2026-10-15',
      amount_due: 150,
      payments: [],
    },
  ]
  const tables = {
    categories,
    payment_methods,
    transactions,
    card_statements,
    holidays: [],
    budgets: [],
    recurring_charges: [],
  }
  const db = {
    rpc(name, { p_resource, p_id }) {
      if (name !== 'mcp_read') throw Error('Solo lectura')
      if (p_resource === 'identity') return { data: [{ user_id: 'demo', household_id: 'demo' }] }
      const rows =
        p_resource === 'operation'
          ? transactions.filter((t) => t.operation_id === p_id)
          : p_resource === 'installments'
            ? transactions.filter((t) => t.purchase_type === 'installments')
            : tables[p_resource]
      return { range: (a, b) => ({ data: rows.slice(a, b + 1), count: rows.length }) }
    },
  }
  return createServer(
    (request) => readHousehold(db, request, new Date(2026, 10, 12, 12)),
    'development',
    compact,
  )
}

export async function connectFixture(client, compact) {
  const server = createFixture(compact)
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
  return server
}
