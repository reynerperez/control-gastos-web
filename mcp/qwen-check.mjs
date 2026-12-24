// Diagnóstico manual local. Las respuestas pueden contener datos del hogar.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { fileURLToPath } from 'node:url'

const model = process.argv.find((arg) => arg.startsWith('--model='))?.slice(8) ?? 'qwen3.5-9b'
const fermion = model === 'neutrino-2'
if (fermion && (!process.argv.includes('--fixture') || process.argv.includes('--production'))) {
  throw Error('La comparación de Neutrino solo permite el hogar ficticio.')
}
const endpoint = fermion ? 'http://127.0.0.1:18091' : 'http://127.0.0.1:1234'
if (!fermion) {
  // Evita que una errata seleccione otro modelo o inicie una carga automática.
  const inventory = await fetch(endpoint + '/api/v1/models', { redirect: 'error' })
  if (!inventory.ok) throw Error('No se pudo consultar LM Studio')
  const { models } = await inventory.json()
  const loaded = models.flatMap((m) => m.loaded_instances ?? []).find((instance) => instance.id === model)
  if (!loaded) throw Error('Carga primero el modelo solicitado en LM Studio')
  console.log('Modelo', model, 'contexto', loaded.config?.context_length)
} else {
  const inventory = await fetch(endpoint + '/v1/models', { redirect: 'error' })
  if (!inventory.ok || !(await inventory.json()).data.some((m) => m.id === model))
    throw Error('Inicia Neutrino en el puerto local 18091.')
  console.log('Modelo', model)
}

const questions = [
  '¿Cuánto hemos gastado este mes en supermercado?',
  '¿En qué categoría aumentaron más nuestros gastos?',
  '¿Qué tarjetas tenemos pendientes de pago?',
  '¿Qué mensualidades terminan próximamente?',
  '¿Qué gastos podríamos reducir?',
]
const client = new Client({ name: 'prueba-local', version: '1' })
const args = [fileURLToPath(new URL('./dist/index.mjs', import.meta.url))]
if (process.argv.includes('--production')) args.push('--production')

if (process.argv.includes('--compact')) args.push('--compact')

const single = process.argv.includes('--stdin-demo')
if (single && !(fermion ? process.argv.includes('--lean') : process.argv.includes('--cherry-demo'))) throw Error('Solo se permite el entorno de prueba')
const lean = process.argv.includes('--lean')
if (lean && (!process.argv.includes('--fixture') || !args.includes('--compact')))
  throw Error('El modo reducido requiere --fixture y --compact.')

const brief = {
  get_context: 'fecha, categorías y medios',
  get_summary:
    'totales de gastos del mes por categoría, aumentos y ahorro. Filtros opcionales category_name y simulate_savings',
  list_movements: 'compras individuales con period obligatorio',
  get_operation: 'ticket con operation_id obligatorio',
  get_budgets: 'presupuestos con month obligatorio',
  get_recurring_charges: 'suscripciones',
  get_installments: 'fechas finales de mensualidades MSI',
  get_upcoming_payments: 'tarjetas con pagos pendientes y vencidos',
  get_card_period: 'corte específico con payment_method_id obligatorio',
}

async function ask(prompt, tools, today) {
  const catalog = lean ? tools.map(({ function: { name } }) => name + ' ' + brief[name]).join('\n') : ''
  const instructions = lean
    ? 'Elige una consulta para el hogar. Devuelve solo JSON {"name":"...","args":{}}. Usa args={} por defecto. category_name solo si se menciona una categoría concreta. Para comparar todas, omite filtros. Para ahorros usa simulate_savings:true. Consultas: ' +
      catalog
    : process.argv.includes('--cherry-demo')
      ? 'Consulta los datos del hogar antes de responder en español. Usa solo los argumentos necesarios. Hoy es 2026-11-12. Distingue estimaciones y montos confirmados.'
      : client.getInstructions()
  const messages = [
    { role: 'system', content: instructions },
    { role: 'user', content: prompt },
  ]
  const seen = new Set()
  for (let turn = 0; turn < 8; turn++) {
    const response = await fetch(endpoint + '/v1/chat/completions', {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({
        model,
        messages,
        response_format: lean && fermion && turn === 0 ? { type: 'json_object' } : undefined,
        tools: lean ? undefined : tools,
        temperature: 0,
        max_tokens: lean ? (turn === 0 ? 80 : 240) : 512,
        reasoning_effort: fermion || model === 'google/gemma-4-e4b' ? 'none' : undefined,
      }),
    })
    if (!response.ok) {
      const detail = process.argv.includes('--fixture') ? (await response.text()).slice(0, 300) : ''
      throw Error('Servidor local HTTP ' + response.status + ' ' + detail)
    }
    const { choices, usage } = await response.json()
    const { message, finish_reason } = choices[0]
    if (usage?.completion_tokens_details?.reasoning_tokens) console.warn('Razonamiento activo')
    if (lean && turn === 0) {
      const selection = JSON.parse(message.content.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''))
      if (!tools.some((t) => t.function.name === selection.name)) throw Error('Consulta desconocida')
      const input = selection.args ?? {}
      console.log(selection.name, input, usage?.prompt_tokens, 'tokens de entrada')
      const result = await client.callTool({ name: selection.name, arguments: input })
      if (result.isError) throw Error('El MCP rechazó los argumentos')
      if (JSON.parse(result.content[0].text).error) throw Error('La consulta no pudo resolverse')
      messages[0].content =
        'Hoy es ' +
        today +
        '. Responde en español en máximo 90 palabras usando únicamente los datos. Distingue estimaciones y montos confirmados. Los escenarios de ahorro son alternativos y se calculan sobre el total.'
      messages[1].content = prompt + '\n' + result.content[0].text
      continue
    }
    if (!message.tool_calls?.length) {
      if (single) console.log(JSON.stringify({ answer: message.content }))
      else console.log(finish_reason, message.content || 'Respuesta vacía')
      return
    }
    messages.push({ role: 'assistant', content: message.content ?? '', tool_calls: message.tool_calls })
    for (const call of message.tool_calls) {
      const { name, arguments: raw } = call.function
      if (!tools.some((tool) => tool.function.name === name)) throw Error('Herramienta desconocida')
      const input = JSON.parse(raw)
      console.log(name, input)
      const key = name + JSON.stringify(input)
      if (seen.has(key) || seen.size >= 8) throw Error('Consulta repetida o límite alcanzado')
      seen.add(key)
      const result = await client.callTool({ name, arguments: input })
      messages.push({ role: 'tool', tool_call_id: call.id, content: result.content[0].text })
      if (result.isError) console.log('Consulta rechazada')
    }
  }
  throw Error('Límite de turnos')
}

let fixtureServer
try {
  if (process.argv.includes('--cherry-demo')) {
    if (!process.argv.includes('--fixture') || args.includes('--production') || lean)
      throw Error('La prueba de Cherry requiere --fixture y herramientas nativas.')
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('./cherry-fixture.mjs', import.meta.url))],
    }))
  } else if (process.argv.includes('--fixture')) {
    if (args.includes('--production')) throw Error('El caso ficticio es incompatible con producción')
    const { connectFixture } = await import('./benchmark-fixture.mjs')
    fixtureServer = await connectFixture(client, args.includes('--compact'))
  } else {
    await client.connect(new StdioClientTransport({ command: process.execPath, args }))
  }
  const { tools } = await client.listTools()
  if (tools.length !== 9 || tools.some((t) => !t.annotations?.readOnlyHint))
    throw Error('Revisar herramientas')
  // En contextos cortos basta el formato de fecha o UUID. El MCP valida el patrón original.
  function promptSchema(schema) {
    if (!process.argv.includes('--short-schema')) return schema
    return JSON.parse(
      JSON.stringify(schema, function (key, value) {
        if (key === 'pattern' && ['date', 'uuid'].includes(this.format)) return undefined
        return value
      }),
    )
  }
  const schemas = tools.map(({ name, description, inputSchema }) => ({
    type: 'function',
    function: { name, description, parameters: promptSchema(inputSchema) },
  }))
  const today = lean
    ? JSON.parse((await client.callTool({ name: 'get_context', arguments: {} })).content[0].text).today
    : undefined
  const only = process.argv.find((arg) => arg.startsWith('--question='))?.slice(11)
  if (only !== undefined && !questions[Number(only) - 1]) throw Error('Número de pregunta inválido')
  if (single) {
    const { readFileSync } = await import('node:fs')
    questions.splice(0, questions.length, readFileSync(0, 'utf8').trim())
  }
  for (const question of only === undefined ? questions : [questions[Number(only) - 1]]) {
    console.log(question)
    const start = Date.now()
    try {
      await ask(question, schemas, today)
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    }
    console.log((Date.now() - start) / 1000, 's')
  }
} finally {
  await client.close()
  await fixtureServer?.close()
}
