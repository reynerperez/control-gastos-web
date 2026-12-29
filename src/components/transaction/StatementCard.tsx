import { Card } from '@/components/ui/Card'
import { AppIcon } from '@/components/ui/Icon'
import type { Category } from '@/types'
import { formatCurrency, formatDateLabel } from '@/utils/format'
import { statementImpact, type StatementChange, type StatementExpense } from '@/utils/statementReview'
import { MovementComparison } from './MovementComparison'
import './statement.css'

type Categories = Pick<Category, 'id' | 'name' | 'icon' | 'color'>[]
type Props = {
  change: StatementChange
  categories: Categories
  included?: boolean
  toggleCut?: () => void
  applied?: boolean
  picked: string[]
  toggle?: (id: string) => void
}
const money = (cents: number) => formatCurrency(cents / 100)
const arrow = <AppIcon name="arrow-forward" color="currentColor" size={18} />

function ExpenseComparison({ expense, categories, applied, picked, toggle }: Omit<Props, 'change'> & {
  expense: StatementExpense
}) {
  const { before, operation_id: id } = expense
  const merchant = before.merchant || 'Gasto'
  const selected = picked.includes(id)
  return <Card gap="$sm" padding="$md" borderColor={selected ? '$primary' : '$border'}>
    <MovementComparison merchant={merchant} before={before} proposed={expense} categories={categories}>
      {toggle ? <label>
        <input type="checkbox" checked={selected} aria-label={'Incluir ' + merchant} onChange={() => toggle(id)} />
        {selected ? 'Incluido' : 'Incluir gasto'}
      </label> : <b>{applied ? 'Gasto actualizado' : 'Gasto incluido'}</b>}
    </MovementComparison>
    <div className="statement-evidence">{expense.evidence}</div>
  </Card>
}

export function StatementCard({ change: c, included = true, toggleCut, ...props }: Props) {
  const { applied, toggle, picked } = props
  const { previous, balance, minimum, difference } = statementImpact(c)
  const before = c.before
  const amounts = [
    ['Monto al corte', money(before.amount_cents), money(c.amount_cents)],
    ['Fecha límite', formatDateLabel(before.due_date), formatDateLabel(c.due_date)],
    ['Pago mínimo', before.minimum_cents == null ? 'Sin dato' : money(before.minimum_cents), money(c.minimum_cents)],
    ['Pendiente tras abonos', money(previous), money(balance)],
  ]
  const expenses = c.expenses.filter(e => toggle || picked.includes(e.operation_id))
  const payments = [
    ...before.payments.map(p => ({ ...p, action: c.remove_payment_ids.includes(p.id) ? 'remove' : 'keep' })),
    ...c.add_payments.map(p => ({ ...p, action: 'add' })),
  ].sort((a, b) => a.paid_on.localeCompare(b.paid_on))

  const showCut = included || !!toggleCut
  if (!showCut && !expenses.length) return null
  return <section className="statement-group">
    <h2><AppIcon name="card" color="var(--creditText)" size={21} />{showCut ? 'Corte del ' : 'Gastos del periodo al '}{formatDateLabel(c.closing_date)}</h2>
    {showCut && <>
    <Card className="proposal-item" borderColor={included ? '$primary' : '$border'} gap="$md" padding="$md">
      {toggleCut && <div className="comparison-heading">
        <label>
          <input type="checkbox" checked={included} onChange={toggleCut}
            aria-label={'Incluir corte del ' + formatDateLabel(c.closing_date)} />
          Incluir corte y abonos
        </label>
      </div>}
      <table className="statement-review">
        <thead><tr><th scope="col">Corte</th><th scope="col">Antes</th><th aria-hidden="true">{arrow}</th><th scope="col">Después</th></tr></thead>
        <tbody>{amounts.map(([label, from, to]) => <tr key={label}>
          <th scope="row">{label}</th><td>{from}</td><td /><td><span data-changed={from !== to}>{to}</span></td>
        </tr>)}</tbody>
      </table>
      {difference != null && <div className="statement-reference" data-match={difference === 0}>
        <AppIcon name={difference ? 'warning' : 'checkmark-circle'} color="currentColor" size={17} />
        <span>Referencia {money(c.observed_remaining_cents!)} · {difference === 0
          ? 'Coincide con el saldo calculado.'
          : <><b>{money(Math.abs(difference))} {difference > 0 ? 'por encima' : 'por debajo'}</b> en la app. Sin ajuste automático.</>}</span>
      </div>}
      <div className="statement-evidence">{c.evidence}</div>
    </Card>
    <Card padding="$md" gap="$sm" borderColor={included ? '$primary' : '$border'}>
      <div className="comparison-heading"><b>Abonos ({payments.length})</b><span>Mínimo pendiente <b>{money(minimum)}</b></span></div>
      {payments.map((p, i) => <div className="statement-payment" key={i}>
        <span data-action={p.action}>{p.action === 'remove' ? (applied ? 'Retirado' : 'Retirar registro')
          : p.action === 'add' ? (applied ? 'Agregado' : 'Nuevo') : 'Se conserva'}</span>
        <time dateTime={p.paid_on}>{formatDateLabel(p.paid_on)}</time>
        <b>{money(p.amount_cents)}</b>
      </div>)}
    </Card>
    </>}
    {expenses.length > 0 && <>
      <strong>{toggle ? 'Gastos opcionales' : 'Gastos incluidos'} ({expenses.length})</strong>
      {expenses.map(expense => <ExpenseComparison key={expense.operation_id} expense={expense} {...props} />)}
    </>}
  </section>
}
