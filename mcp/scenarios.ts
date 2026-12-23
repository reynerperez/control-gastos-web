import { z } from 'zod'

export const money = z.int().nonnegative().max(1_000_000_000)
const reference = z.string().regex(/^[a-z0-9_-]{1,40}$/)
const row = z.strictObject({
  id: reference,
  date: z.iso.date(),
  label: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[^\p{C}]+$/u),
  recorded: money,
  observed: money,
})

export const observations = z
  .strictObject({
    closing: z.iso.date(),
    bankDue: money,
    bankUsed: money,
    purchases: z.array(row.extend({ observed: money.optional() })).max(500),
    payments: z.array(row.extend({ recorded: z.literal(0), observed: money.positive() })).max(100),
  })
  .superRefine((s, ctx) => {
    const ids = new Set<string>()
    for (const entry of [...s.purchases, ...s.payments]) {
      if (ids.has(entry.id) || entry.date <= s.closing)
        ctx.addIssue({
          code: 'custom',
          message: 'Referencia repetida o fecha fuera del periodo posterior al corte.',
        })
      ids.add(entry.id)
    }
  })
type Observations = z.infer<typeof observations>
type Cycle = { closing: string; pdf: number; adjustment: number; tax: number; label: string; refund: number }
export type Change = {
  id: string
  before: string
  after: string
  evidence: string
  kind?: 'payment' | 'purchase' | 'tax'
  before_cents?: number
  after_cents?: number
}

export function corrections(c: Cycle, s: Observations): Change[] {
  const result: Change[] = []
  if (c.adjustment !== c.tax && c.adjustment > 0 && c.tax > 0 && /^(ajuste|diferencia)\b/i.test(c.label)) {
    result.push({
      id: 'tax:' + c.closing,
      kind: 'tax',
      before: c.label,
      after: 'IVA de intereses',
      before_cents: c.adjustment,
      after_cents: c.tax,
      evidence:
        'Hipótesis de sustitución del ajuste manual por el IVA del PDF. No modifica el total del documento.',
    })
  }
  for (const p of s.purchases) {
    if (p.observed !== undefined && p.recorded !== p.observed)
      result.push({
        id: 'purchase:' + p.id,
        kind: 'purchase',
        before: p.label,
        after: p.label,
        before_cents: p.recorded,
        after_cents: p.observed,
        evidence: 'Importe de la captura del ' + p.date + '. Revisar el ticket antes de corregir.',
      })
  }
  for (const p of s.payments) {
    result.push({
      id: 'payment:' + p.id,
      kind: 'payment',
      before: 'Sin aplicar en el ensayo',
      after: p.label,
      before_cents: 0,
      after_cents: p.observed,
      evidence: 'Abono del ' + p.date + '. Solo reduce el saldo simulado.',
    })
  }
  return result
}

export function expenseDelta(changes: Change[]) {
  return changes.reduce(
    (n, c) => n + (c.kind === 'payment' ? 0 : (c.after_cents ?? 0) - (c.before_cents ?? 0)),
    0,
  )
}

// Se parte del PDF, nunca del importe vigente ya reducido. El IVA del PDF ya está incluido.
export function balances(c: Cycle, s: Observations, ids: Set<string>) {
  const paid = s.payments.reduce((n, p) => n + (ids.has('payment:' + p.id) ? p.observed : 0), 0)
  const purchases = s.purchases.reduce(
    (n, p) => n + (ids.has('purchase:' + p.id) ? (p.observed ?? p.recorded) : p.recorded),
    0,
  )
  function project(refund: number) {
    const due = c.pdf - paid - refund
    const used = due + purchases
    return {
      due_cents: due,
      used_cents: used,
      due_difference_cents: due - s.bankDue,
      used_difference_cents: used - s.bankUsed,
    }
  }
  return {
    closing: c.closing,
    statement_cents: c.pdf,
    observed_due_cents: s.bankDue,
    observed_used_cents: s.bankUsed,
    payment_cents: paid,
    purchases_cents: purchases,
    unverified_refund_cents: c.refund,
    without_refund: project(0),
    assuming_refund: c.refund ? project(c.refund) : null,
    note: 'El reembolso es una hipótesis. La coincidencia de importes no confirma su fecha ni su aplicación.',
  }
}
