// Catálogo reducido para el chat local. El servidor ficticio valida cada llamada.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { connectFixture } from './benchmark-fixture.mjs'

const client = new Client({ name: 'cherry-demo', version: '1' })
const fixture = await connectFixture(client, true)
const server = new McpServer({ name: 'gastos-demo', version: '1' })
// Evita enviar dos expresiones regulares largas. El MCP interno valida las fechas.
const short = process.argv.includes('--short-schema')
const date = short ? z.string().describe('AAAA-MM-DD') : z.iso.date()
const period = z.object({ from: date, to: date })
const catalog = {
  get_context: ['Fecha, categorías e identificadores de tarjetas'],
  get_summary: ['Gastos del mes, comparación y ahorro. Si el recorte es de una categoría, envía su nombre y simulate_savings juntos.', {
    category_name: z.string().optional().describe('Categoría del gasto o recorte. Omitir para el total.'),
    simulate_savings: z.boolean().optional().describe('true para simular sobre la categoría solicitada o el total'),
  }],
  get_installments: ['Finales próximos de mensualidades MSI'],
  get_upcoming_payments: ['Saldos de tarjetas, vencidos y saldo tras pagarlos. Para vencimientos futuros excluye vencidos.', {
    include_overdue: z.boolean().optional().describe('false para próximos o futuros. Por defecto true.'),
  }],
  get_recurring_charges: ['Suscripciones'],
  list_movements: ['Movimientos y totales del intervalo. Usa totals para la suma del periodo.', { period }],
  get_operation: ['Ticket', { operation_id: z.string() }],
  get_card_period: ['Detalle del último corte y cuotas. Para saldos usa get_upcoming_payments.', {
    payment_method_id: z.string().describe('UUID de get_context o get_upcoming_payments'),
  }],
  get_budgets: ['Presupuesto', { month: z.string() }],
}
for (const [name, [description, schema = {}]] of Object.entries(catalog)) {
  server.registerTool(name, {
    description, inputSchema: z.strictObject(schema), annotations: { readOnlyHint: true },
  }, async (args) => {
    const result = await client.callTool({ name, arguments: args })
    if (result.isError) return result
    let text = result.content[0].text
    if (short && name === 'get_installments') {
      // Esta consulta excluye el historial. Un arreglo vacío puede sugerir que no hay atrasos.
      const plans = JSON.parse(text)
      delete plans.past_pending
      text = 'Solo finales próximos. ' + JSON.stringify(plans)
    }
    return { content: [{ type: 'text', text: 'Hogar ficticio al 2026-11-12. ' + text }] }
  })
}
await server.connect(new StdioServerTransport())
process.stdin.once('end', () => Promise.all([client.close(), fixture.close()]))
