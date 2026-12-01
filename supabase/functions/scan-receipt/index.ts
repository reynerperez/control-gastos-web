import { Buffer } from 'node:buffer'
import { createClient } from 'npm:@supabase/supabase-js@2.110.3'

import { normalizeReceipt, systemPrompt, type ExpenseCategory } from './receipt.ts'

const maxImageBytes = 2 * 1024 * 1024
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function response(body: object, status = 200) {
  return Response.json(body, { status, headers: { ...cors, 'Cache-Control': 'no-store' } })
}

async function readImage(request: Request) {
  if (!request.body || Number(request.headers.get('content-length')) > maxImageBytes) return null

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > maxImageBytes) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, length)
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (request.method !== 'POST') return response({ error: 'Método no permitido.' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return response({ error: 'Inicia sesión para escanear un ticket.' }, 401)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  })
  const { data: { user }, error: authError } = await db.auth.getUser(authorization.slice(7))
  if (authError || !user) return response({ error: 'Inicia sesión para escanear un ticket.' }, 401)

  const token = Deno.env.get('RECEIPT_MODEL_TOKEN')
  const model = Deno.env.get('RECEIPT_MODEL_NAME')
  const endpoint = Deno.env.get('RECEIPT_MODEL_URL') ?? 'https://llm.reyneerperez.workers.dev/v1/chat/completions'
  if (!token || !model || !endpoint.startsWith('https://')) {
    return response({ error: 'El escáner de tickets aún no está configurado.' }, 503)
  }

  if (request.headers.get('Content-Type') !== 'image/jpeg') {
    return response({ error: 'Selecciona una imagen JPEG del ticket.' }, 415)
  }
  const image = await readImage(request).catch(() => null)
  if (!image) return response({ error: 'La imagen no se pudo leer o supera el límite de 2 MB.' }, 413)
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    return response({ error: 'La imagen del ticket no es un JPEG válido.' }, 415)
  }

  const { data: membership, error: membershipError } = await db.from('household_members')
    .select('household_id').eq('user_id', user.id).order('joined_at').limit(1).maybeSingle()
  if (membershipError) return response({ error: 'No se pudo consultar tu espacio compartido.' }, 503)
  if (!membership) return response({ error: 'Tu espacio compartido aún no está listo.' }, 403)

  const { data: allowed, error: limitError } = await db.rpc('claim_receipt_scan')
  if (limitError) return response({ error: 'El escáner de tickets no está disponible en este momento.' }, 503)
  if (!allowed) return response({ error: 'Alcanzaste el límite de escaneos. Intenta en un minuto.' }, 429)

  const { data: categories, error: categoriesError } = await db.from('categories')
    .select('id, name, requires_breakdown').eq('household_id', membership.household_id).eq('type', 'expense').order('name')
  if (categoriesError) return response({ error: 'No se pudieron cargar tus categorías de gasto.' }, 503)

  const categoryKeys = new Map<string, ExpenseCategory>(categories.map((category, index) => [`c${index + 1}`, category]))
  const choices = Array.from(categoryKeys, ([key, category]) => ({ key, name: category.name, requiresBreakdown: category.requires_breakdown }))
  const timeout = AbortSignal.timeout(45_000)
  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      signal: timeout,
      body: JSON.stringify({
        model,
        stream: false,
        temperature: 0,
        max_tokens: 3800,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: [
            { type: 'text', text: `Valores permitidos para categoryKey en el ticket y en cada artículo: ${JSON.stringify([...categoryKeys.keys(), null])}. Catálogo para elegir por significado: ${JSON.stringify(choices)}` },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${image.toString('base64')}` } },
          ] },
        ],
      }),
    })
    if (!upstream.ok) {
      await upstream.body?.cancel()
      return response({ error: 'El servidor de escaneo no está disponible. Puedes reintentar o capturar el gasto manualmente.' }, 502)
    }

    const result = await upstream.json()
    const content = result?.choices?.[0]?.message?.content
    if (typeof content !== 'string') throw new Error('La respuesta del modelo está vacía.')
    return response(normalizeReceipt(content, categoryKeys))
  } catch {
    return timeout.aborted
      ? response({ error: 'El escaneo tardó demasiado. Puedes reintentar o capturar el gasto manualmente.' }, 504)
      : response({ error: 'No se pudo leer el ticket. Intenta con otra foto o captura el gasto manualmente.' }, 502)
  }
})
