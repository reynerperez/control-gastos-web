import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { sandbox, simulationServer, snapshot } from './simulation'

async function main() {
  process.umask(0o077)
  const [mode, ...extra] = process.argv.slice(2)
  if (extra.length || !['preview', 'review', 'serve', 'history'].includes(mode))
    throw Error('Modo de simulación inválido.')
  const input = JSON.parse(readFileSync(new URL('../case.local', import.meta.url), 'utf8'))
  const extraFile = new URL('../scenario.local', import.meta.url)
  if (existsSync(extraFile)) input.scenario = JSON.parse(readFileSync(extraFile, 'utf8'))
  const source = snapshot.parse(input)
  const store = sandbox(
    source,
    fileURLToPath(
      new URL(source.scenario ? '../simulation.local42' : '../simulation.local', import.meta.url),
    ),
  )
  if (mode === 'serve') {
    await simulationServer(store).connect(new StdioServerTransport())
    return
  }
  try {
    console.log('SIMULACIÓN LOCAL · Sin conexión a tu cuenta · Importes bloqueados en la cuenta real')
    if (mode === 'history') {
      console.dir(store.history(), { depth: null })
      return
    }
    const mxn = (cents: number) =>
      new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(cents / 100)
    console.table(
      store.comparison().map((c) => ({
        Corte: c.closing,
        Documento: mxn(c.statement_cents),
        'Control de Gastos': mxn(c.saved_cents),
        Diferencia: mxn(c.difference_cents),
        'App bancaria': c.bank_app_current_cents == null ? 'Sin verificar' : mxn(c.bank_app_current_cents),
        Ajuste: mxn(c.adjustment_cents),
        IVA: mxn(c.tax_cents),
        Reembolso: mxn(c.unverified_refund_cents),
      })),
    )
    console.log('Las diferencias son históricas. No indican cuánto pagar hoy. Los abonos no son gastos.')
    for (const c of store.comparison()) {
      console.log(
        c.closing +
          ' · Saldo anterior menos abonos: ' +
          mxn(c.previous_net_cents) +
          ' · Cargos nuevos según PDF: ' +
          mxn(c.new_charges_cents),
      )
      if (!c.adjustment_matches_tax && !source.scenario)
        console.log('Ajuste e IVA distintos. Se bloquea también el cambio de descripción.')
    }
    const d = store.propose()
    console.log('Propuesta', d.id, '· Válida hasta', new Date(d.expires).toLocaleString('es-MX'))
    function display(shown: ReturnType<typeof store.preview>) {
      console.table(
        shown.changes.map((c) => ({
          Referencia: c.id,
          Concepto: c.after,
          Antes: c.before_cents == null ? c.before : mxn(c.before_cents),
          Después: c.after_cents == null ? c.after : mxn(c.after_cents),
        })),
      )
      const x = shown.scenario
      if (!x) {
        console.log('Impacto en gastos y saldos: $0.00. Confirma el concepto con el documento.')
        return
      }
      console.log('Variación de gastos en la selección: ' + mxn(shown.expense_delta_cents))
      console.log(
        'Abonos posteriores: ' + mxn(x.payment_cents) + ' · Compras posteriores: ' + mxn(x.purchases_cents),
      )
      const report = (name: string, r: typeof x.without_refund) => ({
        Escenario: name,
        Pendiente: mxn(r.due_cents),
        'Diferencia de pago': mxn(r.due_difference_cents),
        Utilizado: mxn(r.used_cents),
        'Diferencia de saldo': mxn(r.used_difference_cents),
      })
      console.table([
        report('Sin reembolso', x.without_refund),
        ...(x.assuming_refund
          ? [report('Si se aplicó ' + mxn(x.unverified_refund_cents), x.assuming_refund)]
          : []),
      ])
      console.log(x.note)
    }
    display(store.preview(d.id))
    if (mode === 'preview') return
    if (!process.stdin.isTTY) throw Error('Se necesita una terminal interactiva.')
    const { checkbox, select, confirm } = await import('@inquirer/prompts')
    const action = await select({
      message: 'Revisión de la copia local',
      choices: ['Salir sin cambios', 'Rechazar propuesta', 'Seleccionar correcciones'],
    })
    if (action === 'Salir sin cambios') return
    if (action === 'Rechazar propuesta') {
      store.decide(store.preview(d.id), false)
      console.log('Propuesta rechazada.')
      return
    }
    const ids = await checkbox({
      message: 'Elige las filas para ensayar',
      choices: d.changes.map((c) => ({ name: c.id + ' · ' + c.before + ' → ' + c.after, value: c.id })),
    })
    if (!ids.length) return
    const shown = store.preview(d.id, ids)
    display(shown)
    if (await confirm({ message: '¿Aplicar solo a la copia de prueba?', default: false })) {
      store.decide(shown, true)
      console.log('Simulación guardada. La cuenta permanece intacta.')
    }
  } finally {
    store.close()
  }
}
main().catch((e) => {
  console.error(
    e instanceof Error && e.constructor === Error
      ? e.message
      : 'No se pudo abrir la simulación. Comprueba la instantánea local.',
  )
  process.exitCode = 1
})
