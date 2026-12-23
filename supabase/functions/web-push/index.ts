import { timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { createClient } from 'npm:@supabase/supabase-js@2.110.3'
import webPush from 'npm:web-push@3.6.7'

import type { CardStatement, Operation, OperationPayment, PaymentMethod, RecurringCharge, Transaction } from '@/types'
import { daysBetween, parseISODate } from '@/utils/bankingDates'
import { closingReminder } from '@/utils/closingReminder'
import { getBestCreditCard } from '@/utils/creditCardRecommendation'
import { toISODate } from '@/utils/format'
import { getCardPaymentPeriods } from '@/utils/upcomingCardPayments'

type Kind = 'test' | 'payment' | 'recommendation'
type Subscription = { id: string; endpoint: string; p256dh: string; auth: string }
type DueHousehold = { id: string; local_day: string; local_hour: number }
type NotificationMessage = { title: string; body: string; data: { url: string }; tag?: string }
type Receipt = 'accepted' | 'expired' | 'failed' | 'skipped'
type OperationRow = OperationPayment & { operation: Omit<Operation, 'details' | 'transactions'> }

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const pageSize = 250

async function readAll<T>(
  query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query(from, from + pageSize - 1)
    if (error) throw error
    if (!data) return rows
    rows.push(...data)
    if (data.length < pageSize) return rows
  }
}

function recipients(householdId: string, kind: Kind) {
  return readAll<Subscription>((from, to) => db.rpc('web_push_recipients', {
    p_household: householdId,
    p_kind: kind,
  }).order('id').range(from, to))
}

function hasCronSecret(request: Request) {
  const expected = Deno.env.get('WEB_PUSH_CRON_SECRET')
  const supplied = request.headers.get('x-web-push-cron-secret')
  if (!expected || !supplied) return false
  const a = Buffer.from(expected)
  const b = Buffer.from(supplied)
  return a.length === b.length && timingSafeEqual(a, b)
}

function isPushEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
    const host = url.hostname
    return host === 'fcm.googleapis.com' || host === 'android.googleapis.com'
      || host === 'updates.push.services.mozilla.com'
      || host === 'web.push.apple.com' || host.endsWith('.push.apple.com')
      || host.endsWith('.notify.windows.com')
  } catch {
    return false
  }
}

function vapidDetails() {
  const subject = Deno.env.get('VAPID_SUBJECT')
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!subject || !publicKey || !privateKey) throw new Error('Falta configurar VAPID en el servidor.')
  return { subject, publicKey, privateKey }
}

async function send(
  subscription: Subscription,
  message: NotificationMessage,
  vapid: ReturnType<typeof vapidDetails>,
): Promise<Receipt> {
  if (!isPushEndpoint(subscription.endpoint)) return 'failed'

  try {
    await webPush.sendNotification({
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    }, JSON.stringify({ notification: { icon: '/icon-192.png', ...message } }), {
      vapidDetails: vapid,
      TTL: 3600,
      timeout: 8000,
    })
    return 'accepted'
  } catch (failure) {
    const status = (failure as { statusCode?: number }).statusCode
    if (status === 404 || status === 410) {
      const { error } = await db.from('web_push_subscriptions').delete().eq('id', subscription.id)
      if (error) throw error
      return 'expired'
    }
    console.warn('El servicio push rechazó el envío.', { status })
    return 'failed'
  }
}

async function distribute(
  subscriptions: Subscription[],
  message: NotificationMessage,
  vapid: ReturnType<typeof vapidDetails>,
  eventKey?: string,
) {
  const counts = { accepted: 0, expired: 0, failed: 0, skipped: 0 }
  for (let index = 0; index < subscriptions.length; index += 8) {
    const results = await Promise.allSettled(subscriptions.slice(index, index + 8).map(async (subscription) => {
      if (eventKey) {
        const claim = await db.rpc('claim_web_push_delivery', {
          p_subscription: subscription.id,
          p_event: eventKey,
        })
        if (claim.error) throw claim.error
        if (!claim.data) return 'skipped'
      }

      const outcome = await send(subscription, message, vapid)
      if (eventKey && outcome === 'accepted') {
        const { error } = await db.from('web_push_deliveries').update({ finished_at: new Date().toISOString() })
          .eq('subscription_id', subscription.id).eq('event_key', eventKey)
        if (error) throw error
      }
      return outcome
    }))
    for (const result of results) {
      if (result.status === 'fulfilled') counts[result.value]++
      else {
        counts.failed++
        console.error('No se pudo registrar un envío push.', errorCode(result.reason))
      }
    }
  }
  return counts
}

function errorCode(failure: unknown) {
  return failure instanceof Error ? failure.name : (failure as { code?: string } | null)?.code
}

async function sendTest(request: Request, vapid: ReturnType<typeof vapidDetails>) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return json({ error: 'Inicia sesión para enviar una prueba.' }, 401)
  const { data: { user }, error: authError } = await db.auth.getUser(token)
  if (authError || !user) return json({ error: 'Inicia sesión para enviar una prueba.' }, 401)

  const body = await request.json().catch(() => null)
  const householdId = body?.householdId
  if (typeof householdId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(householdId)) {
    return json({ error: 'Selecciona un espacio válido.' }, 400)
  }

  const { data: member, error } = await db.from('household_members').select('user_id')
    .eq('household_id', householdId).eq('user_id', user.id).maybeSingle()
  if (error) throw error
  if (!member) return json({ error: 'Tu cuenta no pertenece a ese espacio.' }, 403)

  const subscriptions = await recipients(householdId, 'test')
  if (!subscriptions.length) return json({ accepted: 0, expired: 0, failed: 0 })

  return json(await distribute(subscriptions, {
    title: 'Prueba de Control de Gastos',
    body: 'Las notificaciones de tu espacio están llegando a este dispositivo.',
    data: { url: '/ajustes/devtools' },
  }, vapid))
}

async function runPayments(
  household: DueHousehold,
  paymentMethods: PaymentMethod[],
  holidays: ReadonlySet<string>,
  today: Date,
  vapid: ReturnType<typeof vapidDetails>,
) {
  const subscriptions = await recipients(household.id, 'payment')
  if (!subscriptions.length) return

  const [rows, recurringCharges, cardStatements] = await Promise.all([
    readAll<OperationRow>((from, to) => db.from('transactions')
      .select('*, operation:operations!inner(*)')
      .eq('household_id', household.id).is('operation.deleted_at', null).lte('operation.date', household.local_day)
      .order('id').range(from, to)),
    readAll<RecurringCharge>((from, to) => db.from('recurring_charges').select('*')
      .eq('household_id', household.id).eq('active', true).order('id').range(from, to)),
    readAll<CardStatement>((from, to) => db.from('card_statements')
      .select('payment_method_id, closing_date, due_date, amount_due, minimum_payment, payments:card_payments(id, amount, paid_on), payment_methods!inner(household_id)')
      .eq('payment_methods.household_id', household.id)
      .order('payment_method_id').order('closing_date').range(from, to)),
  ])
  const transactions = rows.map(({ operation, ...payment }) => ({ ...operation, ...payment } as Transaction))
  const periods = getCardPaymentPeriods({ paymentMethods, transactions, recurringCharges, cardStatements, holidays, today })
  for (const period of periods) {
    const reminder = closingReminder(household.id, household.local_day, period)
    if (reminder) await distribute(subscriptions, reminder, vapid, reminder.tag)

    const daysUntilDue = daysBetween(today, period.dueDate)
    if (period.absorbed || period.remaining <= 0 || (daysUntilDue !== 0 && daysUntilDue !== 1)) continue
    const eventKey = `payment:${household.id}:${period.card.id}:${toISODate(period.closingDate)}:${daysUntilDue}`
    await distribute(subscriptions, {
      title: daysUntilDue === 0 ? 'Tu pago vence hoy' : 'Tu pago vence mañana',
      body: 'Consulta el próximo pago en Compromisos.',
      data: { url: '/compromisos?vista=pagos' },
      tag: eventKey,
    }, vapid, eventKey)
  }
}

async function runRecommendation(
  household: DueHousehold,
  paymentMethods: PaymentMethod[],
  holidays: ReadonlySet<string>,
  today: Date,
  vapid: ReturnType<typeof vapidDetails>,
) {
  const best = getBestCreditCard(paymentMethods, holidays, today)
  const { data: changedOn, error } = await db.rpc('record_web_push_recommendation', {
    p_household: household.id,
    p_method: best?.method.id ?? null,
    p_day: household.local_day,
  })
  if (error) throw error
  if (!best || changedOn !== household.local_day) return

  const subscriptions = await recipients(household.id, 'recommendation')
  const eventKey = `recommendation:${household.id}:${household.local_day}`
  await distribute(subscriptions, {
    title: 'Cambió tu tarjeta recomendada',
    body: 'Consulta en Resumen la tarjeta que conviene usar para tus próximas compras.',
    data: { url: '/' },
    tag: eventKey,
  }, vapid, eventKey)
}

async function runSchedule(vapid: ReturnType<typeof vapidDetails>) {
  const households = await readAll<DueHousehold>((from, to) =>
    db.rpc('web_push_due_households').order('id').range(from, to))
  if (!households.length) return json({ processed: 0, errors: 0 })

  const holidayRows = await readAll<{ holiday_date: string }>((from, to) => db.from('holidays')
    .select('holiday_date').eq('country_code', 'MX').order('holiday_date').range(from, to))
  const holidays = new Set(holidayRows.map((day) => day.holiday_date))

  let errors = 0
  for (const household of households) {
    const today = parseISODate(household.local_day)
    if (!today) continue
    try {
      const paymentMethods = await readAll<PaymentMethod>((from, to) => db.from('payment_methods')
        .select('*').eq('household_id', household.id).order('id').range(from, to))
      if (household.local_hour === 9) await runPayments(household, paymentMethods, holidays, today, vapid)
      if (household.local_hour === 10) await runRecommendation(household, paymentMethods, holidays, today, vapid)
    } catch (failure) {
      errors++
      console.error('No se pudieron procesar los avisos de un espacio.', errorCode(failure))
    }
  }
  return json({ processed: households.length - errors, errors }, errors > 0 ? 500 : 200)
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: cors })
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (request.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)
  try {
    return hasCronSecret(request) ? await runSchedule(vapidDetails()) : await sendTest(request, vapidDetails())
  } catch (failure) {
    console.error('Falló la función de notificaciones web.', errorCode(failure))
    return json({ error: 'No se pudo completar el envío. Verifica la configuración del servidor.' }, 500)
  }
})
