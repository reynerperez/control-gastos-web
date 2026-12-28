import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createClient } from '@supabase/supabase-js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

await build({
  stdin: {
    contents:
      "export * from './tools'; export * from './data'; export * from './simulation'; export * from './links'; export * from './proposals'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  alias: { '@': '../src' },
  packages: 'external',
  platform: 'node',
  format: 'esm',
  outfile: 'dist/check.mjs',
})
const { readHousehold, createServer, sandbox, simulationServer, movementLinks, dataFetch, accessProposal } =
  await import('./dist/check.mjs')
const category = 'b7f36173-bc4d-4678-8085-d66e3cf2087c'
const period = { from: '2026-11-01', to: '2026-11-30' }
const compare_to = { from: '2026-10-01', to: '2026-10-31' }
const client = () => new Client({ name: 'prueba', version: '1' })

test('stdio anuncia nueve consultas sin iniciar sesión', async (t) => {
  const c = client()
  t.after(() => c.close())
  await c.connect(new StdioClientTransport({ command: process.execPath, args: ['dist/index.mjs'] }))
  const { tools } = await c.listTools()
  assert.deepEqual(tools.map((x) => x.name).sort(), [
    'get_budgets',
    'get_card_period',
    'get_context',
    'get_installments',
    'get_operation',
    'get_recurring_charges',
    'get_summary',
    'get_upcoming_payments',
    'list_movements',
  ])
  assert.ok(tools.every((x) => x.annotations.readOnlyHint))
})

function fixture(change = false) {
  const transactions = []
  for (let i = 0; i < 9; i++) {
    const operation = {
      id: String(i),
      date: i < 4 ? compare_to.from : period.from,
      type: 'expense',
      amount: i === 8 ? 800 : 500,
      created_at: '',
      details: [{ category_id: category, quantity: 1, unit_price: 500 }],
    }
    for (const amount of i === 8 ? [300, 500] : [500]) {
      transactions.push({
        id: String(transactions.length),
        operation_id: operation.id,
        operation,
        amount,
        payment_method_id: 'cash',
      })
    }
  }
  const tables = {
    categories: [{ id: category, name: 'Supermercado', type: 'expense', user_id: 'privado' }],
    payment_methods: [{ id: 'cash', type: 'cash' }],
    transactions,
    holidays: [],
    budgets: [],
    recurring_charges: [],
    card_statements: [],
  }
  let reads = 0
  return {
    tables,
    rpc(name, { p_resource }) {
      assert.equal(name, 'mcp_read')
      const table = ['operation', 'installments'].includes(p_resource) ? 'transactions' : p_resource
      if (table === 'identity') return { data: [{ user_id: 'persona', household_id: change && reads++ ? 'otro' : 'hogar' }] }
      return {
        range(a, b) {
          return { data: tables[table].slice(a, b + 1), count: tables[table].length }
        },
      }
    },
  }
}
async function connect(t, db, now, mode, compact = false, proposals) {
  const server = createServer(
    async (h) => {
      const data = await readHousehold(db, h)
      if (now) {
        data.now = now
        data.context.today = '2026-11-12'
      }
      return data
    },
    mode,
    compact,
    proposals,
  )
  const [a, b] = InMemoryTransport.createLinkedPair()
  const c = client()
  t.after(() => c.close())
  await server.connect(a)
  await c.connect(b)
  async function call(name, args, _meta) {
    const r = await c.callTool({ name, arguments: args, _meta })
    assert.ok(!r.isError, r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  return { call, c }
}
test('resumen, desglose y privacidad con ticket mixto y pago dividido', async (t) => {
  const { call, c } = await connect(t, fixture())
  assert.ok(!JSON.stringify(await call('get_context', {})).includes('privado'))
  const args = { period, category_id: category }
  const r = await call('get_summary', { ...args, compare_to })
  assert.equal(r.current.expense_cents, 250000)
  assert.equal(r.current.expense_formatted, '$2,500.00 MXN')
  assert.equal(r.expense_delta_formatted, '$500.00 MXN')
  assert.equal(r.current.categories.find((x) => x.category_id === category).formatted, '$2,500.00 MXN')
  assert.equal(r.previous.expense_cents, 200000)
  assert.equal(r.expense_delta_cents, 50000)
  assert.equal(r.current.distinct_expense_operations, 5)
  const page = await call('list_movements', { ...args, limit: 5 })
  assert.equal(page.next_offset, 5)
  const last = await call('list_movements', { ...args, offset: 5 })
  assert.equal(last.next_offset, null)
  assert.equal(page.totals.expense_cents, 250000)
  assert.deepEqual(last.totals, page.totals)
  assert.equal(
    [...page.rows, ...last.rows].reduce((s, x) => s + x.cents, 0),
    250000,
  )
  assert.equal(
    (await c.callTool({ name: 'get_summary', arguments: { period, household_id: 'otro' } })).isError,
    true,
  )
})
test('rechaza cambio de hogar e historial incompleto', async () => {
  await assert.rejects(readHousehold(fixture(true), 'history'))
  const db = fixture()
  db.tables.transactions[0].operation = null
  await assert.rejects(readHousehold(db, 'history'))
})
test('una compra MSI aporta solo su cuota al mes de pago', async () => {
  const db = fixture()
  db.tables.payment_methods = [{ id: 'card', type: 'credit', closing_day: 9, due_day: 20 }]
  const payment = db.tables.transactions[0]
  Object.assign(payment, {
    payment_method_id: 'card',
    purchase_type: 'installments',
    installments_count: 2,
    installments_start_date: '2026-11-09',
    installments_paid: 0,
  })
  db.tables.transactions = [payment]
  const { entries } = await readHousehold(db, 'history')
  assert.deepEqual(
    entries.map((e) => [e.date, e.displayAmount]),
    [
      ['2026-12-20', 250],
      ['2026-11-20', 250],
    ],
  )
})

test('presupuesto distingue ausencia, exceso y saldo agotado con compra dividida', async (t) => {
  const db = fixture()
  const { call, c } = await connect(t, db)
  const read = async () => (await call('get_budgets', { month: '2026-11', category_id: category })).rows[0]
  assert.equal((await read()).remaining_cents, null)
  assert.equal((await read()).remaining_formatted, null)
  db.tables.budgets.push({ id: 'b', category_id: category, amount: 2000 })
  assert.equal((await read()).remaining_cents, -50000)
  assert.equal((await read()).remaining_formatted, '-$500.00 MXN')
  db.tables.budgets[0].amount = 2500
  assert.equal((await read()).remaining_cents, 0)
  assert.equal((await read()).remaining_formatted, '$0.00 MXN')
  assert.equal((await c.callTool({ name: 'get_budgets', arguments: { month: '2026-13' } })).isError, true)
})

test('el detalle devuelve una vez el ticket, dos pagos y el saldo sin desglose', async (t) => {
  const db = fixture()
  const operation_id = '16c1487d-82a9-42b7-957e-9a822062edaa'
  for (const p of db.tables.transactions.slice(-2)) {
    p.operation_id = operation_id
    Object.assign(p.operation, {
      id: operation_id,
      version: 4,
      note: 'privado',
      details: [{ category_id: category, description: 'Leche', quantity: 2, unit_price: 24.75 }],
    })
  }
  const { call } = await connect(t, db)
  const ticket = await call('get_operation', { operation_id })
  assert.equal(ticket.version, 4)
  assert.equal(ticket.items.length, 1)
  assert.equal(ticket.items[0].subtotal_cents, 4950)
  assert.equal(ticket.unitemized_cents, 75050)
  assert.equal(ticket.payments.length, 2)
  assert.equal(new Set(ticket.payments.map((p) => p.detail_url)).size, 2)
  for (const payment of ticket.payments)
    assert.equal(payment.edit_url, '/movimientos/' + payment.payment_id + '?editar=1')
  assert.ok(!JSON.stringify(ticket).includes('privado'))
  assert.deepEqual(await call('get_operation', { operation_id: category }), { found: false })
})

test('recurrencias anuales, variables y pausadas no se registran como gastos', async (t) => {
  const db = fixture()
  const base = {
    name: 'Seguro',
    active: true,
    amount: 1200,
    is_variable_amount: true,
    frequency: 'yearly',
    charge_day: 15,
    start_date: '2020-03-01',
    note: 'privado',
  }
  db.tables.recurring_charges = [
    { ...base, id: 'a' },
    { ...base, id: 'b', active: false },
  ]
  const { call } = await connect(t, db)
  const active = await call('get_recurring_charges', {})
  assert.equal(active.total, 1)
  assert.equal(active.rows[0].monthly_equivalent_cents, 10000)
  assert.equal(active.rows[0].variable, true)
  assert.ok(active.rows[0].next_projection.charge_date.endsWith('-03-15'))
  assert.ok(!JSON.stringify(active).includes('privado'))
  const paused = await call('get_recurring_charges', { include_inactive: true, offset: 1 })
  assert.equal(paused.rows[0].next_projection, null)
})

test('MSI usa fecha confirmada y conserva la cuota hasta cubrir el corte', async (t) => {
  const db = fixture()
  db.tables.payment_methods = [{ id: 'card', type: 'credit', closing_day: 9, due_day: 20 }]
  db.tables.transactions = [
    {
      ...db.tables.transactions[0],
      payment_method_id: 'card',
      purchase_type: 'installments',
      installments_count: 2,
      installments_start_date: '2026-11-09',
    },
  ]
  const statement = {
    payment_method_id: 'card',
    closing_date: '2026-11-09',
    due_date: '2026-11-22',
    amount_due: 300,
    payments: [{ amount: 100 }],
  }
  db.tables.card_statements = [statement]
  const { call } = await connect(t, db)
  const read = async () => (await call('get_installments', {})).rows
  const [plan] = await read()
  assert.equal(plan.next.due_date, '2026-11-22')
  assert.equal(plan.next.date_source, 'confirmed')
  assert.equal(plan.remaining_count, 2)
  statement.payments.push({ amount: 200 })
  assert.equal((await read())[0].remaining_cents, 25000)
  db.tables.transactions[0].installments_settled_at = '2026-11-25'
  assert.deepEqual(await read(), [])
})

test('el cliente Supabase acota lecturas por hogar, mes, operación y medio de pago', async (t) => {
  const requests = []
  const db = createClient('https://prueba.invalid', 'publica', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: dataFetch('https://prueba.invalid', false, async (input, init) => {
        const url = new URL(input)
        assert.equal(url.pathname, '/rest/v1/rpc/mcp_read')
        const params = JSON.parse(init.body)
        const table = params.p_resource
        requests.push({ table, params, method: init.method })
        const payload =
          table === 'identity'
            ? [{ household_id: 'hogar', user_id: 'persona' }]
            : table === 'payment_methods'
              ? [{ id: 'tarjeta' }]
              : []
        return Response.json(payload, { headers: { 'content-range': payload.length ? '0-0/1' : '*/0' } })
      }),
    },
  })
  const { call } = await connect(t, db)
  await call('get_budgets', { month: '2026-11' })
  await call('get_operation', { operation_id: category })
  await call('get_installments', {})
  await call('get_recurring_charges', {})
  await call('get_card_period', { payment_method_id: category, closing_date: '2026-11-09' })
  await call('get_upcoming_payments', {})
  for (const { params, method } of requests) {
    assert.equal(method, 'POST')
    assert.ok(Object.keys(params).every(key => ['p_resource', 'p_id', 'p_month'].includes(key)))
  }
  const find = (table) => requests.filter((r) => r.table === table).map((r) => r.params)
  assert.equal(find('budgets')[0].p_month, '2026-11-01')
  assert.equal(find('recurring_charges')[1].p_id, category)
  assert.equal(find('card_statements').length, 2)
  assert.equal(find('transactions')[1].p_id, category)
  assert.equal(find('operation')[0].p_id, category)
  assert.equal(find('installments').length, 1)
})

const payment_method_id = '3e35385f-4a87-4b56-96a0-9f05e7c71526'
const cut = { payment_method_id, closing_date: '2026-11-09' }
const today = new Date(2026, 10, 12)
function cardsFixture() {
  const db = fixture()
  db.tables.payment_methods = [
    { id: payment_method_id, type: 'credit', closing_day: 9, due_day: 15, name: 'Tarjeta' },
  ]
  const payment = (date, amount, id, extra = {}) => ({
    id,
    operation_id: id,
    payment_method_id,
    amount,
    operation: { id, date, type: 'expense', merchant: 'Prueba', amount, created_at: '', details: [] },
    ...extra,
  })
  db.tables.transactions = [
    payment('2026-10-09', 99, 'anterior'),
    payment('2026-10-10', 120, 'compra'),
    payment('2026-11-09', 300.01, 'plan', {
      purchase_type: 'installments',
      installments_count: 3,
      installments_start_date: cut.closing_date,
    }),
    payment('2026-11-10', 40, 'posterior'),
  ]
  return db
}

test('corte incluye la primera cuota una sola vez, separa límites y conserva centavos', async (t) => {
  const db = cardsFixture()
  const { call } = await connect(t, db, today)
  const first = await call('get_card_period', { payment_method_id, limit: 2 })
  assert.equal(first.start_date, '2026-10-10')
  assert.equal(first.closing_date, cut.closing_date)
  assert.equal(first.due_date, '2026-11-15')
  assert.equal(first.registered_net_cents, 22001)
  assert.equal(first.remaining_cents, 22001)
  assert.equal(first.remaining_formatted, '$220.01 MXN')
  assert.equal(first.rows[0].installments_count, 3)
  assert.equal(first.rows[1].installments_count, undefined)
  assert.equal(first.next_offset, 2)
  assert.deepEqual(
    first.rows.map((r) => r.kind),
    ['installment', 'expense'],
  )
  const last = await call('get_card_period', { ...cut, offset: 2 })
  assert.equal(last.next_offset, null)
  assert.deepEqual(
    last.rows.map((r) => r.kind),
    ['adjacent', 'adjacent'],
  )
  const next = await call('get_card_period', {
    payment_method_id,
    closing_date: '2026-12-09',
    boundary_days: 0,
  })
  assert.equal(next.registered_net_cents, 14000)
  assert.equal(next.rows.find((r) => r.kind === 'installment').installment, 2)
  assert.equal(next.rows.find((r) => r.kind === 'installment').installments_count, 3)
  const upcoming = await call('get_upcoming_payments', { include_overdue: false })
  assert.equal(upcoming.total, 1)
  assert.equal(upcoming.rows[0].remaining_cents, 22001)
  assert.equal(upcoming.rows[0].date_source, 'calculated')
  assert.equal(upcoming.rows[0].amount_source, 'estimated')
})

test('el corte confirmado prevalece, descuenta abonos y mantiene el mínimo independiente', async (t) => {
  const db = cardsFixture()
  const statement = {
    ...cut,
    amount_due: 500,
    minimum_payment: 150,
    due_date: '2026-11-17',
    payments: [{ id: 'p', paid_on: '2026-11-12', amount: 100 }],
  }
  db.tables.card_statements = [statement]
  const { call } = await connect(t, db, today)
  const info = await call('get_card_period', cut)
  assert.equal(info.registered_net_cents, 22001)
  assert.equal(info.statement.paid_cents, 10000)
  assert.equal(info.minimum_remaining_cents, 5000)
  assert.equal(info.remaining_cents, 40000)
  const payments = await call('get_upcoming_payments', { include_overdue: false })
  assert.equal(payments.totals.confirmed_cents, 40000)
  assert.equal(payments.totals.estimated_cents, 0)
  const [p] = payments.rows
  assert.equal(p.days_until_due, 5)
  assert.equal(p.date_source, 'confirmed')
  assert.equal(p.remaining_cents, 40000)
  statement.payments.push({ amount: 400 })
  assert.equal((await call('get_card_period', cut)).remaining_cents, 0)
  assert.equal(
    (await call('get_upcoming_payments', { include_overdue: false })).rows[0].closing_date,
    '2026-12-09',
  )
})

test('días hábiles CNBV y vencidos opcionales', async (t) => {
  const db = cardsFixture()
  Object.assign(db.tables.payment_methods[0], { due_day: null, grace_days: 2, grace_days_type: 'business' })
  db.tables.holidays = [{ id: 'festivo', holiday_date: '2026-11-10' }]
  const { call } = await connect(t, db, today)
  const rows = (await call('get_upcoming_payments', {})).rows
  assert.equal(rows[0].days_until_due < 0, true)
  const { rows: [next], totals } = await call('get_upcoming_payments', { include_overdue: false })
  assert.equal(next.due_date, '2026-11-12')
  assert.equal(next.days_until_due, 0)
  assert.equal(next.due_status, 'hoy')
  assert.equal(totals.due_today_cents, next.remaining_cents)
  assert.equal(totals.future_cents, 0)
  assert.equal(totals.after_paying_overdue_cents, next.remaining_cents)
})

test('el saldo financiado se arrastra una vez y las proyecciones no son compras', async (t) => {
  const db = cardsFixture()
  db.tables.card_statements = [
    {
      payment_method_id,
      closing_date: '2026-10-09',
      due_date: '2026-10-15',
      amount_due: 99,
      minimum_payment: 30,
      payments: [{ amount: 30 }],
    },
  ]
  db.tables.recurring_charges = [
    {
      id: 'r',
      payment_method_id,
      name: 'Luz',
      active: true,
      frequency: 'monthly',
      start_date: '2026-11-01',
      charge_day: 5,
      amount: 15,
    },
  ]
  const { call } = await connect(t, db, today)
  const info = await call('get_card_period', cut)
  assert.equal(info.projected_recurring_cents, 1500)
  assert.equal(info.registered_net_cents, 22001)
  assert.equal(info.carried_cents, 6900)
  const upcoming = await call('get_upcoming_payments', {})
  assert.equal(upcoming.total, 1)
  assert.equal(upcoming.rows[0].remaining_cents, 30401)
})

test('una tarjeta ajena o corte inválido no devuelve movimientos', async (t) => {
  const { call } = await connect(t, cardsFixture(), today)
  for (const args of [{ payment_method_id: category }, { ...cut, closing_date: '2026-11-06' }]) {
    const result = await call('get_card_period', args)
    assert.equal(result.found, false)
    assert.equal(result.rows.length, 0)
  }
})

test('cambio de día de corte conserva el estado y evita inventar un segundo cierre', async (t) => {
  const db = cardsFixture()
  db.tables.card_statements = [
    { payment_method_id, closing_date: '2026-11-07', due_date: '2026-11-19', amount_due: 200, payments: [] },
  ]
  const { call } = await connect(t, db, today)
  const info = await call('get_card_period', { payment_method_id })
  assert.equal(info.closing_date, '2026-11-07')
  assert.equal(info.calendar_matches, false)
  assert.equal(info.registered_net_cents, null)
  assert.equal(info.remaining_cents, 20000)
  assert.equal(info.due_date, '2026-11-19')
  assert.equal((await call('get_card_period', cut)).found, false)
})

test('compras divididas y devoluciones solo afectan la tarjeta seleccionada', async (t) => {
  const db = cardsFixture()
  const part = db.tables.transactions[1]
  part.operation.amount = 300
  db.tables.transactions.push({ ...part, id: 'otra', payment_method_id: 'otra', amount: 180 })
  db.tables.transactions.push({
    id: 'devolución',
    operation_id: 'reembolso',
    payment_method_id,
    amount: 25,
    operation: {
      id: 'reembolso',
      amount: 25,
      type: 'income',
      date: '2026-11-08',
      details: [],
      created_at: '',
    },
  })
  const { call } = await connect(t, db, today)
  const result = await call('get_card_period', { ...cut, boundary_days: 0 })
  assert.equal(result.registered_net_cents, 19501)
  assert.equal(result.total, 3)
  assert.equal(result.rows.find((r) => r.payment_id === 'compra').cents, 12000)
  assert.equal(result.rows.find((r) => r.kind === 'income').cents, 2500)
})

import { readFileSync } from 'node:fs'
const example = JSON.parse(readFileSync(new URL('./case.example.json', import.meta.url), 'utf8'))
test('simulación independiente: el MCP no expone autorización ni acceso a la cuenta', async (t) => {
  const store = sandbox(example)
  const server = simulationServer(store)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const c = client()
  t.after(async () => {
    await c.close()
    store.close()
  })
  await server.connect(a)
  await c.connect(b)
  const names = (await c.listTools()).tools.map((t) => t.name).sort()
  assert.deepEqual(names, ['get_change_history', 'get_proposal', 'preview_changes', 'propose_changes'])
  const call = (name, args = {}) => c.callTool({ name, arguments: args })
  const extract = (r) => JSON.parse(r.content[0].text).result
  assert.equal((await call('propose_changes', { approved: true })).isError, true)
  const d = extract(await call('propose_changes'))
  assert.equal(d.id, extract(await call('propose_changes')).id)
  assert.equal(d.changes.length, 1)
  const preview = extract(await call('preview_changes', { id: d.id }))
  assert.equal(preview.expense_delta_cents, 0)
  assert.equal(preview.comparison[0].difference_cents, 7500)
  assert.equal(preview.comparison[1].adjustment_matches_tax, false)
  assert.equal(preview.comparison[1].bank_app_current_cents, null)
  assert.equal((await call('preview_changes', { id: d.id, selected: ['2026-06-10'] })).isError, true)
  assert.equal((await call('get_proposal', { id: d.id, amount: 1 })).isError, true)
  assert.equal(extract(await call('get_change_history'))[0].status, 'pendiente')
})
test('simulación: selección parcial, rechazo y reintento conservan importes', (t) => {
  const data = structuredClone(example)
  data.cycles[1].adjustment = data.cycles[1].tax
  const store = sandbox(data)
  t.after(() => store.close())
  const before = store.comparison()
  const d = store.propose()
  const view = store.preview(d.id, [d.changes[0].id])
  assert.equal(store.decide(view, true).status, 'simulada')
  assert.throws(() => store.decide(view, true))
  const rest = store.propose()
  assert.deepEqual(rest.changes, [d.changes[1]])
  assert.equal(store.decide(store.preview(rest.id), false).status, 'rechazada')
  assert.deepEqual(store.comparison(), before)
  assert.deepEqual(
    store.history().map((d) => d.status),
    ['simulada', 'rechazada'],
  )
})
test('simulación: lote alterado, filas repetidas y caducidad se rechazan sin cambios', (t) => {
  let now = 1000
  const store = sandbox(example, ':memory:', () => now)
  t.after(() => store.close())
  const d = store.propose()
  const shown = store.preview(d.id)
  const id = d.changes[0].id
  assert.throws(() => store.preview(d.id, [id, id]))
  assert.throws(() =>
    store.decide({ ...shown, changes: [...shown.changes, { ...shown.changes[0], after: 'otro' }] }, true),
  )
  assert.deepEqual(store.get(d.id), d)
  now += 1800000
  assert.throws(() => store.decide(shown, true))
  assert.equal(store.get(d.id).status, 'caducada')
  assert.notEqual(store.propose().id, d.id)
})
test('simulación: rechaza totales incoherentes y no reclasifica un comercio por coincidencia de importe', (t) => {
  const data = structuredClone(example)
  data.cycles[0].pdf++
  assert.throws(() => sandbox(data))
  data.cycles[0].pdf--
  data.cycles[0].label = 'Cafetería'
  const store = sandbox(data)
  t.after(() => store.close())
  assert.throws(() => store.propose())
})

test('servidor de simulación por stdio y terminal comparten sólo la copia de ejemplo', async (t) => {
  const { mkdtempSync, mkdirSync, copyFileSync, rmSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const { execFileSync } = await import('node:child_process')
  const dir = mkdtempSync(resolve('dist', 'prueba-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(resolve(dir, 'dist'))
  const entry = resolve(dir, 'dist/demo.mjs')
  copyFileSync('dist/demo.mjs', entry)
  copyFileSync('case.example.json', resolve(dir, 'case.local'))
  const c = client()
  try {
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [entry, 'serve'] }))
    const proposed = await c.callTool({ name: 'propose_changes', arguments: {} })
    const { result } = JSON.parse(proposed.content[0].text)
    const report = execFileSync(process.execPath, [entry, 'preview'], { encoding: 'utf8' })
    assert.ok(report.includes(result.id))
    assert.ok(report.includes('Importes bloqueados'))
    assert.ok(report.includes('Impacto en gastos y saldos: $0.00'))
    const history = await c.callTool({ name: 'get_change_history', arguments: {} })
    const list = JSON.parse(history.content[0].text).result
    assert.equal(list.length, 1)
    assert.equal(list[0].status, 'pendiente')
  } finally {
    await c.close()
  }
})

const scenario = JSON.parse(readFileSync(new URL('./scenario.example.json', import.meta.url), 'utf8'))
const sample = { ...example, scenario }
test('4.2 separa el efecto sobre el gasto del pago y de la hipótesis de reembolso', (t) => {
  const store = sandbox(sample)
  t.after(() => store.close())
  const { id } = store.propose()
  const base = store.preview(id, [])
  assert.equal(base.scenario.without_refund.due_cents, 69240)
  assert.equal(base.scenario.purchases_cents, 1000)
  const tax = store.preview(id, ['tax:2026-06-10'])
  assert.equal(tax.expense_delta_cents, -170)
  assert.deepEqual(tax.scenario, base.scenario)
  const all = store.preview(id)
  assert.equal(all.expense_delta_cents, -204)
  assert.equal(all.scenario.payment_cents, 12000)
  assert.equal(all.scenario.purchases_cents, 966)
  assert.equal(all.scenario.without_refund.due_difference_cents, 50)
  assert.equal(all.scenario.without_refund.used_difference_cents, 50)
  assert.equal(all.scenario.assuming_refund.due_difference_cents, 0)
  assert.equal(all.scenario.assuming_refund.used_difference_cents, 0)
  assert.equal(all.scenario.assuming_refund.used_cents, 58156)
  assert.equal(all.comparison[1].saved_cents, 20700)
  assert.throws(() => store.preview(id, ['refund']))
  assert.throws(() => store.preview(id, ['statement']))
})
test('4.2 una selección parcial no repite el abono ni cambia la proyección histórica', (t) => {
  const store = sandbox(sample)
  t.after(() => store.close())
  const payment = store.preview(store.propose().id, ['payment:abono'])
  assert.equal(payment.expense_delta_cents, 0)
  store.decide(payment, true)
  const next = store.preview(store.propose().id)
  assert.equal(next.scenario.payment_cents, 12000)
  assert.equal(
    next.changes.some((c) => c.kind === 'payment'),
    false,
  )
  assert.equal(next.scenario.assuming_refund.used_difference_cents, 0)
  store.decide(next, true)
  assert.equal(store.preview(payment.id).scenario.purchases_cents, 1000)
  assert.throws(() => store.decide(payment, true))
  assert.throws(() => store.propose())
})
test('4.2 bloquea referencias repetidas, pagos anteriores al corte y cambios de importe ajenos al ensayo', (t) => {
  const input = structuredClone(sample)
  const p = input.scenario.payments[0]
  input.scenario.payments.push({ ...p })
  assert.throws(() => sandbox(input))
  input.scenario.payments.pop()
  p.date = input.scenario.closing
  assert.throws(() => sandbox(input))
  const store = sandbox(sample)
  t.after(() => store.close())
  const preview = store.preview(store.propose().id)
  preview.changes.find((c) => c.kind === 'purchase').after_cents = 1
  assert.throws(() => store.decide(preview, true))
  assert.equal(store.get(preview.id).status, 'pendiente')
})
test('4.2 el MCP solo permite previsualizar identificadores del caso', async (t) => {
  const store = sandbox(sample)
  const server = simulationServer(store)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const c = client()
  t.after(async () => {
    await c.close()
    store.close()
  })
  await server.connect(a)
  await c.connect(b)
  const { id } = store.propose()
  const call = (args) => c.callTool({ name: 'preview_changes', arguments: { id, ...args } })
  const valid = await call({ selected: ['payment:abono', 'purchase:pan'] })
  const data = JSON.parse(valid.content[0].text).result
  assert.equal(data.expense_delta_cents, -34)
  assert.equal(data.scenario.without_refund.used_cents, 58206)
  assert.equal((await call({ selected: ['payment:abono'], observed: 1 })).isError, true)
  assert.equal(store.history()[0].status, 'pendiente')
})

test('desarrollo mantiene rutas relativas y rechaza identificadores inválidos', async (t) => {
  const { call } = await connect(t, cardsFixture(), today)
  const context = await call('get_context', {})
  assert.equal(context.web_url, null)
  assert.equal(context.movement_links.detail_url, '/movimientos/PAYMENT_ID')
  assert.deepEqual(movementLinks('', '../otro'), {})
})

test('producción usa el dominio fijo de la PWA incluso con metadatos externos', async (t) => {
  const origin = 'https://bills.reyneerperez.workers.dev'
  const { call, c } = await connect(t, cardsFixture(), today, 'production')
  const meta = { 'control-gastos/origin': 'https://otro.example' }
  const context = await call('get_context', {})
  assert.equal((await call('get_context', {}, meta)).web_url, origin)
  assert.equal(context.web_url, origin)
  assert.equal(context.movement_links.edit_url, origin + '/movimientos/PAYMENT_ID?editar=1')
  assert.ok((await call('list_movements', { period })).rows.every((r) => !r.edit_url))
  for (const result of [
    await call('list_movements', { period, include_links: true }, meta),
    await call('get_card_period', { ...cut, include_links: true }, meta),
    await call('get_installments', { include_links: true }, meta),
  ]) {
    const row = result.rows.find((r) => r.payment_id === 'plan')
    assert.equal(row.detail_url, origin + '/movimientos/plan')
    assert.equal(row.edit_url, row.detail_url + '?editar=1')
  }
  const forged = await c.callTool({
    name: 'list_movements',
    arguments: { period, origin: 'https://otro.example' },
  })
  assert.equal(forged.isError, true)
})

test('compacto compara el mes hasta hoy con el mismo tramo anterior y conserva los nombres', async (t) => {
  const { call } = await connect(t, fixture(), today, 'development', true)
  const result = await call('get_summary', {})
  assert.equal(result.current.to, '2026-11-12')
  assert.equal(result.previous.to, '2026-10-12')
  assert.equal(result.categories[0].category, 'Supermercado')
  assert.equal(result.categories[0].delta_formatted, '$500.00 MXN')
  assert.equal(result.categories[0].formatted, '$2,500.00 MXN')
  assert.equal(result.current.expense_cents, undefined)
  const other = await call('get_summary', { period: compare_to })
  assert.equal(other.previous, undefined)
  assert.equal(other.categories[0].formatted, '$2,000.00 MXN')
})

test('compacto identifica tarjetas y separa planes con fin futuro', async (t) => {
  const { call } = await connect(t, cardsFixture(), today, 'development', true)
  const cards = await call('get_upcoming_payments', { include_overdue: false })
  assert.equal(cards.distinct_cards, 1)
  assert.equal(cards.rows[0].payments[0].remaining_formatted, '$220.01 MXN')
  assert.equal(cards.rows[0].payments[0].amount_source, 'estimated')
  const plans = await call('get_installments', {})
  assert.equal(plans.upcoming.length, 1)
  assert.equal(plans.past_pending.length, 0)
  assert.ok(plans.upcoming[0].ends >= plans.as_of)
  assert.equal(plans.next_offset, null)
})

test('compacto distingue filtros inexistentes de gastos nulos y señala disminuciones', async (t) => {
  const { call } = await connect(t, fixture(), today, 'development', true)
  const rejected = await call('get_summary', { category_id: 'ffffffff-ffff-ffff-ffff-ffffffffffff' })
  assert.ok(rejected.error)
  assert.equal(rejected.current, undefined)
  const reverse = await call('get_summary', { period: compare_to, compare_to: period, category_id: category })
  assert.equal(reverse.categories[0].change, 'disminución')
  assert.equal(reverse.categories[0].delta_formatted, '-$500.00 MXN')
})

test('stdio solo ofrece creación y consulta de borradores al activar --proposals', async (t) => {
  const c = client()
  t.after(() => c.close())
  await c.connect(
    new StdioClientTransport({ command: process.execPath, args: ['dist/index.mjs', '--proposals'] }),
  )
  const { tools } = await c.listTools()
  assert.equal(tools.filter(t => !t.annotations.readOnlyHint).length, 2)
  assert.deepEqual(
    tools.filter((x) => !x.annotations.readOnlyHint).map((x) => x.name),
    ['propose_changes', 'propose_statement_review'],
  )
  assert.ok(tools.some((x) => x.name === 'get_proposal'))
  assert.ok(tools.some((x) => x.name === 'get_change_history'))
  assert.ok(!tools.some((x) => /approve|apply|reject/.test(x.name)))
})

const correction = {
  operation_id: '88149c02-13eb-46e1-9a2e-ceceb3e18579',
  expected_version: 2,
  description: 'Pan integral',
  evidence: 'Ticket, fila 1',
}
const proposal_id = 'cfa89a83-91ac-4899-8f8f-d3d95b17576e'

test('el MCP rechaza campos ajenos, identificadores de sesión y lotes inválidos antes de consultar', async (t) => {
  let calls = 0
  const { c } = await connect(t, fixture(), today, 'development', false, async () => {
    calls++
  })
  for (const args of [
    { changes: [] },
    { changes: [correction, correction] },
    { changes: [correction], household_id: category },
    { changes: [correction], approved: true },
    ...[
      { amount_cents: 1 },
      { date: period.from },
      { evidence: ' ' },
      { category_id: 'otro' },
      { user_id: category },
      { expected_version: 0 },
      { description: undefined },
      { before: {} },
      { description: 'a'.repeat(161) },
    ].map((extra) => ({ changes: [{ ...correction, ...extra }] })),
  ]) {
    assert.equal((await c.callTool({ name: 'propose_changes', arguments: args })).isError, true)
  }
  assert.equal(calls, 0)
})

test('conciliación delegada solo prepara un borrador y rechaza una aprobación inyectada', async (t) => {
  const base = 'https://prueba.example'
  const input = { payment_method_id, statements: [{
    closing_date: cut.closing_date, due_date: '2026-11-18', amount_cents: 43099, minimum_cents: 1250,
    add_payments: [{ paid_on: '2026-11-12', amount_cents: 1577 }], evidence: 'Comprobante de prueba',
  }] }
  let writes = 0
  const send = async (url, init) => {
    const params = JSON.parse(init.body)
    if (params.p_resource === 'identity') return Response.json([{ household_id: 'hogar', user_id: 'autor' }])
    if (new URL(url).pathname === '/rest/v1/rpc/mcp_statement_draft') {
      assert.equal(params.p_method, payment_method_id)
      assert.deepEqual(params.p_statements[0].add_payments, input.statements[0].add_payments)
      writes++
      return Response.json(proposal_id)
    }
    assert.equal(params.p_resource, 'proposal')
    return Response.json([{ id: proposal_id, changes: [{ kind: 'statement', ...input.statements[0] }] }])
  }
  const db = createClient(base, 'prueba', { global: { fetch: dataFetch(base, true, send) }, auth: { persistSession: false } })
  const { c, call } = await connect(t, db, today, 'development', false, args => accessProposal(db, args))
  const name = 'propose_statement_review'
  assert.equal((await c.callTool({ name, arguments: { ...input, approved: true } })).isError, true)
  assert.equal((await call(name, input)).review_url, '/propuestas/' + proposal_id)
  assert.equal(writes, 1)
  await assert.rejects(dataFetch(base, true, send)(base + '/rest/v1/rpc/resolve_statement_review', { method: 'POST' }), /fuera del alcance/)
  await assert.rejects(dataFetch(base, false, send)(base + '/rest/v1/rpc/mcp_statement_draft', { method: 'POST' }), /fuera del alcance/)
})

test('la conexión del MCP restringe las escrituras y devuelve solo el borrador verificado', async (t) => {
  const base = 'https://prueba.example'
  let writes = 0
  let visible = true
  let result = null
  const send = async (url, init) => {
    const { pathname } = new URL(url)
    assert.equal(init.redirect, 'error')
    const params = JSON.parse(init.body)
    if (params.p_resource === 'identity') return Response.json([{ household_id: 'casa', user_id: 'autor' }])
    if (params.p_resource === 'history') return Response.json([{ id: proposal_id, result }])
    if (pathname === '/rest/v1/rpc/mcp_draft') {
      assert.equal(init.method, 'POST')
      assert.deepEqual(JSON.parse(init.body), { p_changes: [correction] })
      writes++
      return Response.json(proposal_id)
    }
    assert.equal(pathname, '/rest/v1/rpc/mcp_read')
    assert.deepEqual(params, { p_resource: 'proposal', p_id: proposal_id })
    return Response.json(
      visible
        ? [
            {
              id: proposal_id, result,
              changes: [{ amount_cents: 1025 }],
              user_id: 'privado',
              created_at: '2026-12-24T18:00:00Z',
              expires_at: '2026-12-24T18:30:00Z',
            },
          ]
        : [],
    )
  }
  const guarded = dataFetch(base, true, send)
  const db = createClient(base, 'prueba', { global: { fetch: guarded }, auth: { persistSession: false } })
  const { call } = await connect(t, db, today, 'development', false, (args) => accessProposal(db, args))
  const draft = await call('propose_changes', { changes: [correction] })
  assert.equal(draft.status, 'pendiente')
  assert.equal(draft.expense_delta_cents, 0)
  assert.equal(draft.changes[0].amount_formatted, '$10.25 MXN')
  assert.equal(draft.proposal_id, proposal_id)
  assert.equal(draft.review_url, '/propuestas/' + proposal_id)
  const prod = await connect(t, db, today, 'production', true, (args) => accessProposal(db, args))
  const opened = await prod.call('get_proposal', { proposal_id }, { 'control-gastos/origin': 'https://otro.example' })
  assert.equal(opened.review_url, 'https://bills.reyneerperez.workers.dev/propuestas/' + proposal_id)
  assert.ok(!JSON.stringify(draft).includes('privado'))
  assert.deepEqual(await call('get_proposal', { proposal_id }), draft)
  result = { status: 'aplicada', applied: [correction], omitted: 0 }
  const closed = await call('get_proposal', { proposal_id })
  assert.deepEqual(closed.result, result)
  assert.equal(closed.review_url, undefined)
  assert.deepEqual((await call('get_change_history', {})).history, [{ proposal_id, ...result }])
  visible = false
  assert.deepEqual(await call('get_proposal', { proposal_id }), { found: false })
  const rpc = base + '/rest/v1/rpc/mcp_draft'
  await assert.rejects(dataFetch(base, false, send)(rpc, { method: 'POST' }), /fuera del alcance/)
  for (const input of [
    base + '/rest/v1/rpc/save_operation',
    base + '/rest/v1/rpc/prepare_mcp_review',
    base + '/rest/v1/rpc/resolve_mcp_proposal',
    base + '/auth/v1/token',
    base + '/rest/v1/transactions',
    base + '/rest/v1/mcp_proposals',
    'https://otro.example/rest/v1/rpc/mcp_draft',
  ]) {
    await assert.rejects(guarded(input, { method: 'POST' }), /fuera del alcance/)
  }
  await assert.rejects(guarded(base + '/rest/v1/profiles'), /fuera del alcance/)
  await assert.rejects(dataFetch(base, false, send)(base + '/rest/v1/mcp_proposals'), /fuera del alcance/)
  assert.equal(writes, 1)
})

test('supermercado resuelve Despensa con acentos y usa la misma base en resumen, movimientos y presupuesto', async (t) => {
  const db = fixture()
  db.tables.categories[0].name = 'Despensa'
  const { call } = await connect(t, db, today)
  const category_name = '  SUPERMÉRCADO '
  const result = await call('get_summary', { period, category_name, simulate_savings: true })
  assert.equal(result.matched_category, 'Despensa')
  assert.equal(result.simulation.base_cents, 250000)
  assert.deepEqual(
    result.simulation.scenarios.map((s) => [s.percent, s.savings_cents, s.after_cents]),
    [
      [5, 12500, 237500],
      [10, 25000, 225000],
      [20, 50000, 200000],
    ],
  )
  const list = await call('list_movements', { period, category_name })
  assert.equal(
    list.rows.reduce((n, row) => n + row.cents, 0),
    250000,
  )
  const budget = await call('get_budgets', { month: '2026-11', category_name })
  assert.equal(budget.rows[0].name, 'Despensa')
  assert.ok((await call('get_summary', { period, category_name: 'inexistente' })).error)
  assert.ok((await call('get_summary', { period, category_name, category_id: category })).error)
  assert.ok((await call('get_summary', { period, type: 'income', simulate_savings: true })).error)
})
test('búsqueda ambigua solicita elección sin sumar categorías ni devolver falsos ceros', async (t) => {
  const db = fixture()
  db.tables.categories[0].name = 'Ocio · Salidas'
  db.tables.categories.push({ id: 'otra', name: 'Ocio · Viajes', type: 'expense' })
  const { call } = await connect(t, db, today, 'development', true)
  const result = await call('get_summary', { category_name: 'ocio' })
  assert.equal(result.options.length, 2)
  assert.equal(result.current, undefined)
  assert.ok(result.error)
})
test('ahorro en compacto redondea a centavos una vez y no altera el gasto', async (t) => {
  const db = cardsFixture()
  db.tables.transactions.at(-1).amount = 40.1
  db.tables.transactions.at(-1).operation.amount = 40.1
  const { call } = await connect(t, db, today, 'development', true)
  const params = { period: { from: '2026-11-10', to: '2026-11-10' } }
  const before = await call('get_summary', params)
  const result = await call('get_summary', { ...params, simulate_savings: true })
  assert.equal(result.simulation.base_formatted, '$40.10 MXN')
  assert.equal(result.simulation.scenarios[0].savings_formatted, '$2.01 MXN')
  assert.equal(result.simulation.scenarios[0].after_formatted, '$38.09 MXN')
  assert.deepEqual(result.current, before.current)
})
test('totales de tarjetas abarcan todas las páginas y separan vencidos sin duplicarlos', async (t) => {
  const db = cardsFixture()
  const { call } = await connect(t, db, today)
  const first = await call('get_upcoming_payments', { limit: 1 })
  const second = await call('get_upcoming_payments', { limit: 1, offset: 1 })
  assert.equal(first.total, 2)
  assert.deepEqual(first.totals, second.totals)
  assert.equal(first.totals.overdue_cents, 9900)
  assert.equal(first.totals.after_paying_overdue_cents, 22001)
  assert.equal(first.totals.future_cents, 22001)
  assert.equal(first.totals.total_cents, 31901)
  assert.equal(first.totals.estimated_cents, 31901)
  assert.deepEqual(
    first.totals.by_due_month.map((m) => [m.month, m.total_cents]),
    [
      ['2026-10', 9900],
      ['2026-11', 22001],
    ],
  )
  const filtered = await call('get_upcoming_payments', { include_overdue: false })
  assert.equal(filtered.totals.total_cents, 22001)
  assert.equal(filtered.totals.overdue_cents, 0)
})
test('MSI filtra antes del límite y mantiene acceso al histórico y a los enlaces', async (t) => {
  const db = cardsFixture()
  const plan = db.tables.transactions.find((x) => x.id === 'plan')
  db.tables.transactions.push({
    ...plan,
    id: 'previo',
    operation_id: 'previo',
    operation: { ...plan.operation, id: 'previo', date: '2026-09-01' },
    installments_count: 2,
    installments_start_date: '2026-09-09',
  })
  db.tables.card_statements = [
    { payment_method_id, closing_date: '2026-10-09', due_date: '2026-10-15', amount_due: 150, payments: [] },
  ]
  const { call } = await connect(t, db, today, 'development', true)
  const page = await call('get_installments', { limit: 1 })
  assert.equal(page.upcoming.length, 1)
  assert.equal(page.next_offset, null)
  assert.equal((await call('get_installments', { ending: 'past' })).past_pending.length, 1)
  assert.equal((await call('get_installments', { ending: 'all', limit: 1 })).next_offset, 1)
  assert.equal((await call('get_installments', { limit: 1, include_links: true })).rows[0].payment_id, 'plan')
})

test('el caso local de comparación conserva sus referencias sin acceder a Supabase', async (t) => {
  const { connectFixture } = await import('./benchmark-fixture.mjs')
  const c = client()
  const server = await connectFixture(c, true)
  t.after(async () => {
    await c.close()
    await server.close()
  })
  const call = async (name, args = {}) => {
    const result = await c.callTool({ name, arguments: args })
    assert.ok(!result.isError)
    return JSON.parse(result.content[0].text)
  }
  const summary = await call('get_summary', { simulate_savings: true })
  assert.equal(summary.current.to, '2026-11-12')
  assert.equal(summary.categories[0].category, 'Ocio · Salidas')
  assert.equal(summary.categories[0].delta_formatted, '$850.00 MXN')
  assert.equal(summary.simulation.base_formatted, '$4,000.00 MXN')
  assert.equal(summary.simulation.scenarios[2].savings_formatted, '$800.00 MXN')
  assert.equal(summary.categories[0].scenarios[0].savings_formatted, '$55.00 MXN')
  assert.equal(summary.categories[0].scenarios[2].after_formatted, '$880.00 MXN')
  assert.equal(summary.categories[1].scenarios[2].savings_formatted, '$500.00 MXN')
  const food = await call('get_summary', { category_name: 'supermercado' })
  assert.equal(food.categories[0].scenarios, undefined)
  assert.equal(food.current.expense_formatted, '$2,500.00 MXN')
  assert.deepEqual(food.expense_share, {
    all_categories_formatted: '$4,000.00 MXN',
    category_formatted: '$2,500.00 MXN',
    percent: 62.5,
  })
  const empty = await call('get_summary', {
    category_name: 'supermercado', period: { from: '2026-11-11', to: '2026-11-12' },
  })
  assert.equal(empty.expense_share.percent, null)
  assert.equal(summary.expense_share, undefined)
  const cards = await call('get_upcoming_payments')
  assert.equal(cards.distinct_cards, 2)
  assert.equal(cards.totals.total_formatted, '$750.00 MXN')
  assert.equal(cards.totals.overdue_formatted, '$150.00 MXN')
  assert.equal(cards.totals.after_paying_overdue_formatted, '$600.00 MXN')
  const azul = cards.rows.find((r) => r.name === 'Azul')
  assert.equal(azul.total_formatted, '$450.00 MXN')
  assert.deepEqual(azul.payments.map((p) => p.due_status), ['vencido', 'futuro'])
  const card = await call('get_card_period', { payment_method_id: azul.payment_method_id })
  assert.equal(card.rows[0].installments_count, 2)
  const plans = await call('get_installments')
  assert.deepEqual(plans.upcoming.map((row) => row.ends), ['2026-12-15', '2027-01-20'])
})

test('Collider usa nueve consultas ficticias y valida fechas aun con el catálogo abreviado', async (t) => {
  const config = JSON.parse(readFileSync(new URL('./collider-demo.json', import.meta.url), 'utf8'))
  const { args } = config.mcpServers['gastos-demo']
  assert.deepEqual(args, ['./cherry-fixture.mjs', '--short-schema'])
  const c = client()
  t.after(() => c.close())
  await c.connect(new StdioClientTransport({ command: process.execPath, args }))
  const { tools } = await c.listTools()
  assert.equal(tools.length, 9)
  assert.ok(tools.every((tool) => tool.annotations?.readOnlyHint))
  const movements = tools.find((tool) => tool.name === 'list_movements')
  assert.equal(movements.inputSchema.properties.period.properties.from.pattern, undefined)
  const invalid = await c.callTool({
    name: 'list_movements',
    arguments: { period: { from: '2026-02-30', to: '2026-03-01' } },
  })
  assert.ok(invalid.isError)
  const result = await c.callTool({ name: 'get_installments', arguments: {} })
  assert.match(result.content[0].text, /Solo finales próximos/)
  assert.match(result.content[0].text, /2027-01-20/)
  assert.doesNotMatch(result.content[0].text, /past_pending/)
})

test('el catálogo abreviado distingue recortes por categoría, vencidos y fechas sin evidencia', async (t) => {
  const c = client()
  t.after(() => c.close())
  await c.connect(new StdioClientTransport({
    command: process.execPath, args: ['./cherry-fixture.mjs', '--short-schema'],
  }))
  async function call(name, args) {
    const r = await c.callTool({ name, arguments: args })
    assert.ok(!r.isError, r.content[0].text)
    return JSON.parse(r.content[0].text.replace(/^Hogar ficticio al 2026-11-12\. /, ''))
  }
  const purchases = await call('list_movements', { period: { from: '2026-11-01', to: '2026-11-03' } })
  assert.equal(purchases.totals.expense_formatted, '$2,500.00 MXN')
  const empty = await call('list_movements', { period: { from: '2026-11-07', to: '2026-11-11' } })
  assert.equal(empty.total, 0)
  assert.equal(empty.totals, undefined)
  assert.match(empty.note, /Sin registros/)
  const cards = await call('get_upcoming_payments', { include_overdue: false })
  assert.equal(cards.totals.total_formatted, '$600.00 MXN')
  assert.match(cards.note, /Se excluyeron vencidos/)
  const all = await call('get_upcoming_payments', {})
  assert.equal(all.totals.confirmed_formatted, '$150.00 MXN')
  assert.doesNotMatch(all.note, /Se excluyeron vencidos/)
  assert.equal(cards.totals.overdue_formatted, '$0.00 MXN')
  assert.deepEqual(cards.rows.flatMap((r) => r.payments.map((p) => p.due_status)), ['futuro', 'futuro'])
  const sol = cards.rows.find((r) => r.name === 'Sol')
  const cut = await call('get_card_period', { payment_method_id: sol.payment_method_id })
  assert.equal(cut.total, 1)
  assert.equal(cut.rows[0].installments_count, 3)
  const { simulation } = await call('get_summary', { category_name: 'salidas', simulate_savings: true })
  assert.equal(simulation.scope, 'Ocio · Salidas')
  assert.equal(simulation.base_formatted, '$1,100.00 MXN')
  assert.equal(simulation.scenarios[0].savings_formatted, '$55.00 MXN')
  assert.equal(simulation.scenarios[2].savings_formatted, '$220.00 MXN')
})
