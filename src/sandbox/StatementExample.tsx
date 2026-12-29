import { useState } from 'react'
import { StatementCard } from '@/components/transaction/StatementCard'
import { Button } from '@/components/ui/Button'
import { palette } from '@/constants/webTheme'
import type { StatementChange } from '@/utils/statementReview'

const categories = [
  { id: 'compras', name: 'Compras', icon: 'cart', color: palette.primary },
  { id: 'impuestos', name: 'Impuestos', icon: 'receipt-outline', color: palette.debit },
  { id: 'juegos', name: 'Videojuegos', icon: 'game-controller', color: palette.credit },
]

const examples: StatementChange[] = [
  {
    kind: 'statement', payment_method_id: 'demo', closing_date: '2026-11-10',
    before: { name: 'Crédito de ejemplo', amount_cents: 525000, minimum_cents: null,
      due_date: '2026-11-29', payments: [{ id: 'abono', paid_on: '2026-11-15', amount_cents: 100000 }] },
    amount_cents: 520000, minimum_cents: 32000, due_date: '2026-11-30',
    add_payments: [{ paid_on: '2026-11-20', amount_cents: 420000 }], remove_payment_ids: [],
    observed_remaining_cents: 0, evidence: 'El estado de noviembre incluye un abono que faltaba registrar.',
    expenses: [{
      operation_id: 'impuesto', before: { merchant: 'Nube Digital', date: '2026-11-04', amount_cents: 12000,
        category_name: 'Compras', description: 'Suscripción' },
      date: '2026-11-04', amount_cents: 1920, category_name: 'Impuestos', description: 'IVA de la suscripción',
      evidence: 'El cargo principal ya está registrado. Este movimiento corresponde solo al IVA.',
    }],
  },
  {
    kind: 'statement', payment_method_id: 'demo', closing_date: '2026-12-10',
    before: { name: 'Crédito de ejemplo', amount_cents: 760000, minimum_cents: 45000,
      due_date: '2026-12-30', payments: [] },
    amount_cents: 760000, minimum_cents: 46000, due_date: '2026-12-30',
    add_payments: [{ paid_on: '2026-12-14', amount_cents: 310000 }], remove_payment_ids: [],
    observed_remaining_cents: 447500, evidence: 'Queda una diferencia por aclarar con el banco.',
    expenses: [{
      operation_id: 'fecha', before: { merchant: 'Tienda de juegos', date: '2026-12-06', amount_cents: 64900,
        category_name: 'Videojuegos', description: 'Pase anual' },
      date: '2026-12-05', amount_cents: 64900, category_name: 'Videojuegos', description: 'Pase anual',
      evidence: 'El recibo indica que la compra se hizo un día antes del registro en la app.',
    }],
  },
]

export function StatementExample() {
  const [dates, setDates] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [review, setReview] = useState(false)
  const toggle = (id: string) => setPicked(ids => ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id])
  return <>
    {examples.map(change => <StatementCard key={change.closing_date} change={change} categories={categories}
      included={dates.includes(change.closing_date)}
      toggleCut={review ? undefined : () => setDates(current => current.includes(change.closing_date)
        ? current.filter(date => date !== change.closing_date) : [...current, change.closing_date])}
      picked={picked} toggle={review ? undefined : toggle} />)}
    <Button disabled={!review && !dates.length && !picked.length} title={review ? 'Volver a seleccionar' : 'Ver resumen · Cortes ' + dates.length + ' · Gastos ' + picked.length}
      onPress={() => setReview(!review)} />
  </>
}
