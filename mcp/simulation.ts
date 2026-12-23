import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

// El simulador solo acepta una instantánea reducida, sin usuarios, tarjetas ni credenciales.
import { balances, corrections, expenseDelta, money, observations, type Change } from './scenarios'
const cycle = z.strictObject({
  closing: z.iso.date(),
  saved: money,
  prior: money,
  payments: z.array(money),
  purchases: money,
  interest: money,
  tax: money,
  pdf: money,
  adjustment: money,
  refund: money,
  label: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[^\p{C}]+$/u),
})
export const snapshot = z
  .strictObject({ cycles: z.array(cycle).min(1).max(24), scenario: observations.optional() })
  .superRefine(({ cycles, scenario }, ctx) => {
    if (scenario && cycles.at(-1)?.closing !== scenario.closing)
      ctx.addIssue({ code: 'custom', message: 'La simulación requiere el último corte disponible.' })
    const seen = new Set<string>()
    for (const c of cycles) {
      if (
        seen.has(c.closing) ||
        c.prior - c.payments.reduce((n, p) => n + p, 0) + c.purchases + c.interest + c.tax !== c.pdf
      )
        ctx.addIssue({ code: 'custom', message: 'Corte repetido o resumen bancario inconsistente.' })
      seen.add(c.closing)
    }
  })
type Snapshot = z.infer<typeof snapshot>

type Draft = {
  id: string
  revision: number
  expires: number
  changes: Change[]
  status: 'pendiente' | 'rechazada' | 'simulada'
  selected: string[]
}
type State = { revision: number; labels: Record<string, string>; drafts: Draft[] }

export function comparison({ cycles, scenario }: Snapshot) {
  return cycles.map((c) => {
    const paid = c.payments.reduce((n, p) => n + p, 0)
    const charges = c.purchases + c.interest + c.tax
    return {
      closing: c.closing,
      statement_cents: c.pdf,
      saved_cents: c.saved,
      difference_cents: c.pdf - c.saved,
      previous_net_cents: c.prior - paid,
      new_charges_cents: charges,
      adjustment_cents: c.adjustment,
      tax_cents: c.tax,
      unverified_refund_cents: c.refund,
      bank_app_current_cents: scenario?.closing === c.closing ? scenario.bankDue : null,
      amounts_locked: true,
      adjustment_matches_tax: c.tax === c.adjustment,
      saved_less_new_charges_cents: c.saved - charges,
    }
  })
}

// Única base de pruebas. No se importa el cliente web ni el adaptador de Supabase.
export function sandbox(input: Snapshot, path = ':memory:', clock = Date.now) {
  const source = snapshot.parse(input)
  const db = new DatabaseSync(path)
  db.exec(
    'PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS simulation (id INTEGER PRIMARY KEY CHECK(id=1), source TEXT NOT NULL, state TEXT NOT NULL)',
  )
  const initial: State = {
    revision: 0,
    labels: Object.fromEntries(source.cycles.map((c) => [c.closing, c.label])),
    drafts: [],
  }
  db.prepare('INSERT OR IGNORE INTO simulation VALUES (1,?,?)').run(
    JSON.stringify(source),
    JSON.stringify(initial),
  )
  function read(): State {
    const row = db.prepare('SELECT source,state FROM simulation WHERE id=1').get()!
    if (row.source !== JSON.stringify(source)) throw Error('La instantánea cambió. Usa una simulación nueva.')
    return JSON.parse(String(row.state))
  }
  function update<T>(work: (state: State) => T) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const state = read()
      const result = work(state)
      db.prepare('UPDATE simulation SET state=? WHERE id=1').run(JSON.stringify(state))
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function options(state: State): Change[] {
    const done = applied(state)
    const amounts = source.scenario
      ? corrections(source.cycles.at(-1)!, source.scenario).filter((c) => !done.has(c.id))
      : []
    return [
      ...amounts,
      ...source.cycles.flatMap((c) => {
        const before = state.labels[c.closing]
        const after = 'IVA de intereses'
        // No reinterpretar un ajuste cuyo importe difiere del IVA del documento.
        if (!c.tax || c.tax !== c.adjustment || before === after || !/^(ajuste|diferencia)\b/i.test(before))
          return []
        return [
          {
            id: c.closing,
            before,
            after,
            evidence: 'El ajuste coincide con el IVA del corte. Verificar el concepto antes de aceptar.',
          },
        ]
      }),
    ]
  }
  function applied(state: State, beforeRevision = Infinity) {
    return new Set(
      state.drafts.flatMap((d) => (d.status === 'simulada' && d.revision < beforeRevision ? d.selected : [])),
    )
  }
  function find(state: State, id: string) {
    const d = state.drafts.find((d) => d.id === id)
    if (!d) throw Error('Propuesta inexistente en esta simulación.')
    return d
  }
  function view(state: State, d: Draft) {
    const status =
      d.status !== 'pendiente'
        ? d.status
        : d.expires <= clock()
          ? 'caducada'
          : d.revision !== state.revision
            ? 'obsoleta'
            : d.status
    const choices = d.status === 'pendiente' ? d.changes : d.changes.filter((c) => d.selected.includes(c.id))
    return {
      ...d,
      status,
      simulation: true,
      expense_delta_cents: expenseDelta(choices),
      amounts_locked: true,
    }
  }
  function propose() {
    return update((state) => {
      const pending = state.drafts.find((d) => view(state, d).status === 'pendiente')
      if (pending) return view(state, pending)
      const changes = options(state)
      if (!changes.length) throw Error('Sin correcciones disponibles en esta copia.')
      const draft: Draft = {
        id: randomUUID(),
        revision: state.revision,
        expires: clock() + 30 * 60_000,
        changes,
        status: 'pendiente',
        selected: [],
      }
      state.drafts.push(draft)
      return view(state, draft)
    })
  }
  function preview(id: string, selected?: string[]) {
    const state = read()
    const d = find(state, id)
    if (selected && view(state, d).status !== 'pendiente')
      throw Error('No se puede cambiar una propuesta cerrada.')
    const ids = selected ?? (d.status === 'pendiente' ? d.changes.map((c) => c.id) : d.selected)
    if (new Set(ids).size !== ids.length || ids.some((id) => !d.changes.some((c) => c.id === id)))
      throw Error('Selección inválida o bloqueada.')
    const changes = d.changes.filter((c) => ids.includes(c.id))
    const projected = applied(state, d.revision)
    for (const id of ids) projected.add(id)
    return {
      ...view(state, d),
      changes,
      expense_delta_cents: expenseDelta(changes),
      scenario: source.scenario ? balances(source.cycles.at(-1)!, source.scenario, projected) : undefined,
      comparison: comparison(source),
    }
  }
  // Solo la terminal puede cerrar una propuesta. Se compara la revisión que se mostró.
  function decide(shown: ReturnType<typeof preview>, accept: boolean) {
    return update((state) => {
      const d = find(state, shown.id)
      if (view(state, d).status !== 'pendiente' || shown.revision !== state.revision)
        throw Error('La propuesta ya no está vigente.')
      if (accept) {
        if (!shown.changes.length) throw Error('Selecciona al menos una corrección.')
        const allowed = options(state)
        const selected = new Set<string>()
        for (const change of shown.changes) {
          const match = (c: Change) => JSON.stringify(c) === JSON.stringify(change)
          if (selected.has(change.id) || !d.changes.some(match) || !allowed.some(match))
            throw Error('Cambió el contenido revisado.')
          selected.add(change.id)
          if (!change.kind) state.labels[change.id] = change.after
        }
        d.selected = [...selected]
        d.status = 'simulada'
        state.revision++
      } else d.status = 'rechazada'
      return view(state, d)
    })
  }
  return {
    propose,
    preview,
    decide,
    get: (id: string) => {
      const state = read()
      return view(state, find(state, id))
    },
    history: () => {
      const state = read()
      return state.drafts.map((d) => view(state, d))
    },
    comparison: () => comparison(source),
    close: () => db.close(),
  }
}

export function simulationServer(store: ReturnType<typeof sandbox>) {
  const server = new McpServer(
    { name: 'control-gastos-simulacion', version: '0.4.2' },
    {
      instructions:
        'Solo simulación local. Ningún resultado cambia la cuenta. Las diferencias de importe son observaciones pendientes, nunca instrucciones de pago.',
    },
  )
  const id = z.uuid()
  const annotations = { readOnlyHint: true }
  function run(fn: () => unknown) {
    try {
      return {
        content: [{ type: 'text' as const, text: JSON.stringify({ simulation: true, result: fn() }) }],
      }
    } catch {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: 'No se pudo completar la simulación. Revisa la propuesta y la selección.',
          },
        ],
      }
    }
  }
  server.registerTool(
    'propose_changes',
    {
      description:
        'Prepara un borrador local con correcciones y abonos simulados. La cuenta y los cortes originales permanecen bloqueados.',
      inputSchema: z.strictObject({}),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    () => run(store.propose),
  )
  server.registerTool(
    'preview_changes',
    {
      description:
        'Compara importes con y sin reembolso hipotético en la copia local. Los importes son centavos MXN.',
      inputSchema: z.strictObject({ id, selected: z.array(z.string().min(1).max(64)).max(624).optional() }),
      annotations,
    },
    (f) => run(() => store.preview(f.id, f.selected)),
  )
  server.registerTool(
    'get_proposal',
    { description: 'Consulta una propuesta simulada.', inputSchema: z.strictObject({ id }), annotations },
    (f) => run(() => store.get(f.id)),
  )
  server.registerTool(
    'get_change_history',
    {
      description: 'Historial de la simulación local, incluidos rechazos.',
      inputSchema: z.strictObject({}),
      annotations,
    },
    () => run(store.history),
  )
  return server
}
