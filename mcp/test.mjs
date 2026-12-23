import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

await build({
  stdin: {
    contents: "export * from './tools'; export * from './data'; export * from './simulation'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  alias: { '@': '../src' },
  packages: 'external',
  platform: 'node',
  format: 'esm',
  outfile: 'dist/check.mjs',
})
const { readHousehold, createServer, sandbox, simulationServer } = await import('./dist/check.mjs')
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
    auth: { getUser: () => ({ data: { user: { id: 'user' } } }) },
    from(table) {
      return {
        select() {
          return this
        },
        order() {
          return this
        },
        eq() {
          return this
        },
        in() {
          return this
        },
        limit() {
          return this
        },
        single() {
          return { data: { household_id: change && reads++ ? 'otro' : 'hogar' } }
        },
        range(a, b) {
          return { data: tables[table].slice(a, b + 1), count: tables[table].length }
        },
      }
    },
  }
}
async function connect(t, db, now) {
  const server = createServer(async (h) => {
    const data = await readHousehold(db, h)
    if (now) {
      data.now = now
      data.context.today = '2026-11-12'
    }
    return data
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const c = client()
  t.after(() => c.close())
  await server.connect(a)
  await c.connect(b)
  async function call(name, args) {
    const r = await c.callTool({ name, arguments: args })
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
  assert.equal(r.previous.expense_cents, 200000)
  assert.equal(r.expense_delta_cents, 50000)
  assert.equal(r.current.distinct_expense_operations, 5)
  const page = await call('list_movements', { ...args, limit: 5 })
  assert.equal(page.next_offset, 5)
  const last = await call('list_movements', { ...args, offset: 5 })
  assert.equal(last.next_offset, null)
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
  db.tables.budgets.push({ id: 'b', category_id: category, amount: 2000 })
  assert.equal((await read()).remaining_cents, -50000)
  db.tables.budgets[0].amount = 2500
  assert.equal((await read()).remaining_cents, 0)
  assert.equal((await c.callTool({ name: 'get_budgets', arguments: { month: '2026-13' } })).isError, true)
})

test('el detalle devuelve una vez el ticket, dos pagos y el saldo sin desglose', async (t) => {
  const db = fixture()
  const operation_id = '16c1487d-82a9-42b7-957e-9a822062edaa'
  for (const p of db.tables.transactions.slice(-2)) {
    p.operation_id = operation_id
    Object.assign(p.operation, {
      id: operation_id,
      note: 'privado',
      details: [{ category_id: category, description: 'Leche', quantity: 2, unit_price: 24.75 }],
    })
  }
  const { call } = await connect(t, db)
  const ticket = await call('get_operation', { operation_id })
  assert.equal(ticket.items.length, 1)
  assert.equal(ticket.items[0].subtotal_cents, 4950)
  assert.equal(ticket.unitemized_cents, 75050)
  assert.equal(ticket.payments.length, 2)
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
  const { createClient } = await import('@supabase/supabase-js')
  const requests = []
  const db = createClient('https://prueba.invalid', 'publica', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(input)
        const table = url.pathname.split('/').at(-1)
        requests.push({ table, params: url.searchParams, method: init.method })
        const payload =
          table === 'household_members'
            ? { household_id: 'hogar' }
            : table === 'payment_methods'
              ? [{ id: 'tarjeta' }]
              : []
        return Response.json(payload, { headers: { 'content-range': payload.length ? '0-0/1' : '*/0' } })
      },
    },
  })
  db.auth.getUser = async () => ({ data: { user: { id: 'persona' } } })
  const { call } = await connect(t, db)
  await call('get_budgets', { month: '2026-11' })
  await call('get_operation', { operation_id: category })
  await call('get_installments', {})
  await call('get_recurring_charges', {})
  await call('get_card_period', { payment_method_id: category, closing_date: '2026-11-09' })
  await call('get_upcoming_payments', {})
  for (const { table, params, method } of requests) {
    assert.equal(method, 'GET')
    if (table === 'household_members') assert.equal(params.get('user_id'), 'eq.persona')
    else if (table === 'card_statements') assert.equal(params.get('payment_method_id'), 'in.(tarjeta)')
    else if (table !== 'holidays') assert.equal(params.get('household_id'), 'eq.hogar')
  }
  const find = (table) => requests.filter((r) => r.table === table).map((r) => r.params)
  assert.equal(find('budgets')[0].get('month'), 'eq.2026-11-01')
  assert.equal(find('recurring_charges')[1].get('payment_method_id'), 'eq.' + category)
  assert.equal(find('card_statements').length, 2)
  assert.ok(find('card_statements')[1].get('select').includes('minimum_payment'))
  assert.equal(find('transactions')[3].get('payment_method_id'), 'eq.' + category)
  const [budget, detail, plans] = find('transactions')
  assert.ok(!budget.get('select').includes('description'))
  assert.equal(detail.get('operation_id'), 'eq.' + category)
  assert.ok(detail.get('select').includes('description'))
  assert.equal(plans.get('purchase_type'), 'eq.installments')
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
  const [p] = (await call('get_upcoming_payments', { include_overdue: false })).rows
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
  const [next] = (await call('get_upcoming_payments', { include_overdue: false })).rows
  assert.equal(next.due_date, '2026-11-12')
  assert.equal(next.days_until_due, 0)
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
