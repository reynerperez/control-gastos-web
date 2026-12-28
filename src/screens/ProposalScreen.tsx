import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Spinner, Text, XStack, YStack } from 'tamagui'

import { InlineRow, InlineSelectField } from '@/components/transaction/InlineFields'
import { BackLink } from '@/components/ui/BackLink'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { FormError, SectionLabel, TextInput } from '@/components/ui/Field'
import { HistoryInput } from '@/components/ui/HistoryInput'
import { AppIcon } from '@/components/ui/Icon'
import { TYPO } from '@/constants/ui'
import { palette } from '@/constants/webTheme'
import { useAuth } from '@/contexts/AuthContext'
import { useData } from '@/hooks/useData'
import { formatCurrency, formatDateLabel } from '@/utils/format'
import { isProposalId } from '@/utils/movementLinks'
import { reviewProposal, reviewSelection, selectedChanges, type ProposalResult, type ReviewCategory, type ReviewData,
  type ReviewEdits, type ReviewRow } from '@/utils/proposalReview'
import { statementImpact, type StatementChange } from '@/utils/statementReview'
import './proposal.css'

const unavailable = 'La propuesta venció o no está disponible para esta cuenta y hogar. Solicita un enlace nuevo.'
const money = (cents: number) => formatCurrency(cents / 100)
const categoryName = (categories: ReviewCategory[], id: string | null) =>
  id ? categories.find(category => category.id === id)?.name ?? 'Categoría no disponible' : 'Sin categoría'

export default function ProposalScreen() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const { household, loading, refresh, refreshing } = useData()
  const navigate = useNavigate()

  return (
    <YStack className="proposal-page" gap="$md">
      <BackLink label="Movimientos" onPress={() => navigate('/movimientos', { replace: true })} />
      {!isProposalId(id) ? <FormError>El enlace de la propuesta no es válido.</FormError>
        : loading ? <Spinner color="$primary" />
        : !household || !user ? <Card gap="$md">
          <FormError>No pudimos verificar el hogar. Comprueba tu conexión.</FormError>
          <Button title="Reintentar" loading={refreshing} onPress={() => void refresh()} />
        </Card>
        : <Review key={[user.id, household.id, id].join('/')} id={id} />}
    </YStack>
  )
}

function Review({ id }: { id: string }) {
  const { readProposal, resolveProposal, refresh } = useData()
  const [data, setData] = useState<ReviewData | null>()
  const [edits, setEdits] = useState<ReviewEdits>({})
  const [editing, setEditing] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<'apply' | 'discard'>()
  const [password, setPassword] = useState('')
  const [result, setResult] = useState<ProposalResult>()
  const [attempt, setAttempt] = useState(0)
  const request = useRef(0)
  const heading = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    readProposal(id).then(current => {
      if (active) setData(current)
    }).catch(() => {
      if (active) setError('No pudimos cargar la propuesta. Comprueba tu conexión.')
    })
    return () => { active = false }
  }, [id, readProposal, attempt])

  const [picked, setPicked] = useState<string[]>([])
  const [acknowledged, setAcknowledged] = useState(false)
  const statements = data?.statements
  const expenseDelta = statements?.flatMap(c => c.expenses).filter(e => picked.includes(e.operation_id))
    .reduce((sum, e) => sum + e.amount_cents - e.before.amount_cents, 0) ?? 0
  const receipt = result ?? data?.proposal.result
  const expires = receipt ? undefined : data?.proposal.expires_at
  useEffect(() => {
    if (!expires) return
    const deadline = Date.parse(expires)
    function checkTime() {
      if (Date.now() >= deadline) {
        request.current++
        setPassword('')
        setData(null)
        setEdits({})
        setError('')
      }
    }
    const timer = window.setTimeout(checkTime, Math.max(0, deadline - Date.now()) + 1)
    document.addEventListener('visibilitychange', checkTime)
    window.addEventListener('pageshow', checkTime)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', checkTime)
      window.removeEventListener('pageshow', checkTime)
    }
  }, [expires])

  useEffect(() => {
    if (receipt || error || confirm) heading.current?.focus()
  }, [receipt, error, confirm])

  if (receipt && statements) return <YStack gap="$md">
    <div role="status" className="proposal-notice" tabIndex={-1} ref={heading}>
      <Text {...TYPO.cardTitle} color="$text">{receipt.status === 'aplicada' ? 'Conciliación aplicada' : 'Conciliación descartada'}</Text>
    </div>
    {receipt.status === 'aplicada' && statements.map(change =>
      <StatementCard key={change.closing_date} change={change} picked={receipt.expense_ids ?? []} applied />)}
  </YStack>
  if (receipt) return <Card gap="$md">
    <div className="proposal-notice" role="status" tabIndex={-1} ref={heading}>
      <AppIcon name="checkmark-circle" color={palette.primary} size={20} />
      <Text {...TYPO.cardTitle} color="$text">
        {receipt.status === 'descartada' ? 'Propuesta descartada' : 'Propuesta aplicada'}
      </Text>
    </div>
    <Text {...TYPO.body} color="$textSecondary">
      {receipt.status === 'descartada' ? 'Tus gastos siguen igual.' :
        (receipt.applied.length === 1 ? 'Se actualizó 1 gasto.' : 'Se actualizaron ' + receipt.applied.length + ' gastos.') +
          (receipt.omitted ? ' Sin aplicar · ' + receipt.omitted : '')}
    </Text>
    {receipt.applied.map(item => <YStack key={item.operation_id} gap="$xs">
      <Text {...TYPO.bodyStrong} color="$text">{item.merchant || item.description || 'Gasto'}</Text>
      <Text {...TYPO.body} color="$textSecondary">{[item.description, item.category_name].filter(Boolean).join(' · ')}</Text>
    </YStack>)}
  </Card>
  if (data === null) return <FormError>{unavailable}</FormError>
  if (!data) return error ? <Card gap="$md">
    <FormError>{error}</FormError>
    <Button title="Reintentar" onPress={() => { setError(''); setAttempt(attempt + 1) }} />
  </Card> : <Spinner color="$primary" />
  const { rows, selected, impact } = reviewProposal(data, edits)
  const eligible = rows.filter(row => !row.issue)
  const all = selected.length === eligible.length
  const needsCheck = statements?.some(change => change.remove_payment_ids.length ||
    (statementImpact(change).difference ?? 0) !== 0)
  const ready = statements ? !needsCheck || acknowledged : selected.length > 0
  const finished = Boolean(confirm)
  const count = selected.length === 1 ? '1 gasto' : selected.length + ' gastos'
  const visible = confirm === 'apply' ? selected : rows

  function update(next: ReviewEdits) {
    setEdits(next)
    setError('')
  }

  async function review() {
    if (!data || !ready || busy) return
    const selection = statements ? JSON.stringify(statements) : reviewSelection(data, edits)
    const token = ++request.current
    setBusy(true)
    setEditing(undefined)
    setError('')
    try {
      const fresh = await readProposal(id)
      if (token !== request.current) return
      setData(fresh)
      if (!fresh || fresh.proposal.result) return
      if (selection !== (fresh.statements ? JSON.stringify(fresh.statements) : reviewSelection(fresh, edits))) {
        setPicked([])
        setAcknowledged(false)
        setError('La selección cambió. Revisa los gastos disponibles antes de continuar.')
        return
      }
      setConfirm('apply')
    } catch {
      if (token === request.current) setError('No pudimos verificar los gastos. Comprueba tu conexión e inténtalo de nuevo.')
    } finally {
      if (token === request.current) setBusy(false)
    }
  }

  async function submit() {
    if (busy || !confirm || !password || !data || (confirm === 'apply' && !ready)) return
    setBusy(true)
    setError('')
    setPassword('')
    try {
      const decision = confirm === 'apply'
        ? statements ? { action: 'reconcile' as const, selection: statements, expense_ids: picked }
          : { action: confirm, selection: selectedChanges(selected, data.categories) }
        : { action: confirm }
      setResult(await resolveProposal(id, decision, password))
    } catch (cause) {
      setConfirm(undefined)
      setError(cause instanceof Error ? cause.message : 'Comprueba la conexión y revisa el resultado.')
      // Si se perdió la respuesta, el recibo del servidor decide si se puede reintentar.
      try {
        const fresh = await readProposal(id)
        setData(fresh)
        if (fresh?.proposal.result?.status === 'aplicada') void refresh()
      } catch {
        setData(undefined)
      }
    } finally {
      setBusy(false)
    }
  }

  const actions = (
    <div className="proposal-actions">
      {confirm && <YStack className="proposal-auth" gap="$xs">
        <SectionLabel>Confirma con tu contraseña</SectionLabel>
        <TextInput type="password" autoComplete="current-password" aria-label="Contraseña"
          placeholder="Contraseña" value={password} onChangeText={setPassword} disabled={busy}
          onSubmitEditing={() => void submit()} />
      </YStack>}
      {confirm ? <>
        <Button title={confirm === 'apply' ? 'Aprobar y aplicar' : 'Confirmar descarte'}
          variant={confirm === 'apply' ? 'primary' : 'danger'} loading={busy}
          disabled={!password} onPress={() => void submit()} />
        <Button title="Volver" variant="ghost" disabled={busy} onPress={() => {
          setConfirm(undefined)
          setPassword('')
        }} />
      </> : <>
        <Button title={statements ? 'Revisar conciliación' : rows.length > 1 ? 'Revisar selección (' + selected.length + ')' : 'Continuar'}
          ariaLabel={statements ? 'Revisar conciliación' : 'Revisar selección'} loading={busy} disabled={!ready} onPress={() => void review()} />
        <Button title="Descartar" variant="ghost" disabled={busy} onPress={() => {
          setEditing(undefined)
          setError('')
          setConfirm('discard')
        }} />
      </>}
    </div>
  )
  if (statements) return <YStack gap="$md">
    <div className="proposal-notice" role="status" tabIndex={-1} ref={heading}>
      <AppIcon name="sparkles" color={palette.primary} size={20} />
      <YStack gap="$xs" flex={1}>
        <Text {...TYPO.cardTitle} color="$text">{confirm === 'discard' ? '¿Descartar la conciliación?' :
          confirm ? 'Confirmar conciliación' : 'Conciliar cortes'}</Text>
        <Text {...TYPO.body} color="$text">{statements[0].before.name} · {statements.length} {statements.length === 1 ? 'corte' : 'cortes'}</Text>
      </YStack>
    </div>
    {!!error && <FormError>{error}</FormError>}
    <div className="proposal-layout">
      <div className="proposal-list">
        {confirm !== 'discard' && statements.map(change => <StatementCard key={change.closing_date} change={change} picked={picked}
          toggle={confirm || busy ? undefined : key => setPicked(ids => ids.includes(key)
            ? ids.filter(id => id !== key) : [...ids, key])} />)}
      </div>
      <div className="proposal-aside">
        <Card gap="$md">
          <SectionLabel>{confirm === 'discard' ? 'Sin cambios' : 'Una sola aprobación'}</SectionLabel>
          <Text {...TYPO.body} color="$text">{confirm === 'discard' ? 'Se cerrará la propuesta y se conservarán los registros originales.' :
            'Se actualizan juntos los cortes y abonos mostrados. No se envía dinero al banco. Solo cambian los gastos marcados. No sumes saldos de cortes sucesivos.'}</Text>
          {confirm !== 'discard' && <Text {...TYPO.bodyStrong} color="$text">
            Gastos seleccionados · {picked.length} · Cambio {expenseDelta > 0 ? '+' : ''}{money(expenseDelta)}
          </Text>}
          {needsCheck && !confirm && <label className="statement-check">
            <input type="checkbox" checked={acknowledged} disabled={busy} onChange={e => setAcknowledged(e.target.checked)} />
            Revisé las diferencias y cualquier retiro de abonos indicado.
          </label>}
          <Text {...TYPO.caption} color="$textSecondary">Vence a las {new Date(data.proposal.expires_at)
            .toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</Text>
        </Card>
        {actions}
      </div>
    </div>
  </YStack>

  return (
    <YStack gap="$lg">
      <div ref={heading} tabIndex={-1} className="proposal-notice" role="status">
        <AppIcon name="sparkles" color={palette.primary} size={20} />
        <YStack flex={1} minWidth={0} gap="$xs">
          <Text {...TYPO.cardTitle} color="$text">
            {confirm === 'apply' ? 'Confirmar · ' + count :
              confirm === 'discard' ? '¿Descartar la propuesta?' : 'Revisar propuesta'}
          </Text>
          <Text fontSize={13} lineHeight={18} color="$textSecondary">
            {confirm === 'discard' ? 'Se cerrará la propuesta sin modificar tus gastos.'
              : confirm ? 'Solo se aplicarán estos cambios. Los demás quedarán sin aplicar y se cerrará la propuesta.'
              : 'Comprueba los cambios y ajusta lo que necesites antes de aprobar.'}
          </Text>
        </YStack>
        <XStack alignItems="center" gap="$xs">
          <AppIcon name="time" size={15} color={palette.textSecondary} />
          <Text {...TYPO.caption} color="$textSecondary">Vence a las {new Date(data.proposal.expires_at)
            .toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</Text>
        </XStack>
      </div>
      {!!error && <FormError>{error}</FormError>}
      <div className="proposal-layout">
        {confirm !== 'discard' && <div inert={busy || undefined} className="proposal-list">
          {!finished && rows.length > 1 && <XStack alignItems="center" justifyContent="space-between" gap="$xs">
            <SectionLabel>{selected.length} de {rows.length} gastos</SectionLabel>
            <Button title={all ? 'Quitar selección' : 'Seleccionar todos'} variant="ghost" size="sm"
              disabled={!eligible.length} onPress={() => {
                const next = { ...edits }
                for (const { change } of eligible) {
                  next[change.operation_id] = { ...next[change.operation_id], included: !all }
                }
                update(next)
              }} />
          </XStack>}
          {visible.map(row => {
            const key = row.change.operation_id
            return <ReviewCard key={key} row={row} categories={data.categories}
              selectable={!finished && rows.length > 1} finished={finished}
              editing={editing === key && !row.stale}
              toggleEdit={() => setEditing(editing === key ? undefined : key)}
              update={patch => update({ ...edits, [key]: { ...edits[key], ...patch } })} />
          })}
        </div>}
        <div className="proposal-aside">
          {confirm !== 'discard' && <Card gap="$md" aria-live="polite">
            <Text {...TYPO.section} color="$text">Impacto de la selección</Text>
            <XStack alignItems="center" justifyContent="space-between" gap="$sm">
              <Text {...TYPO.body} color="$textSecondary">Gasto total</Text>
              <Text {...TYPO.bodyStrong} color="$primary">Sin cambios</Text>
            </XStack>
            {impact.length > 0 ? <YStack gap="$sm" borderTopColor="$border" borderTopWidth={1} paddingTop="$md">
              <SectionLabel>Por categoría</SectionLabel>
              {impact.map(([key, cents]) => <XStack key={key ?? 'other'} alignItems="center" gap="$sm">
                <Text flex={1} {...TYPO.body} color="$text">{categoryName(data.categories, key)}</Text>
                <Text {...TYPO.bodyStrong} color="$text">{cents > 0 ? '+' : '−'}{money(Math.abs(cents))}</Text>
              </XStack>)}
            </YStack> : <Text fontSize={13} color="$textSecondary">
              {selected.length ? 'Los totales por categoría se mantienen.' : 'Selecciona un gasto para continuar.'}
            </Text>}
          </Card>}
          {actions}
        </div>
      </div>
    </YStack>
  )
}

type CardProps = {
  row: ReviewRow
  categories: ReviewCategory[]
  selectable: boolean
  finished: boolean
  editing: boolean
  toggleEdit: () => void
  update: (patch: ReviewEdits[string]) => void
}

function ReviewCard({ row, categories, selectable, finished, editing, toggleEdit, update }: CardProps) {
  const { change, after, values, merchant, adjusted, included, issue, stale } = row
  const { before, operation_id, evidence } = change
  const title = merchant || before.description || 'Gasto'
  const category = categories.find(item => item.id === values.category_id)
  const showDescription = change.after.description !== before.description || after.description !== before.description
  const showCategory = change.after.category_id !== before.category_id || after.category_id !== before.category_id
  const header = <XStack alignItems="center" gap="$sm" minHeight={44}>
    {selectable && <input type="checkbox" className="movement-check" aria-label={'Incluir ' + title}
      disabled={!!issue} checked={included} onChange={() => update({ included: !included })} />}
    <CategoryIcon icon={category?.icon ?? 'pricetag'} color={category?.color ?? palette.muted} size={36} />
    <YStack flex={1} minWidth={0} gap="$xs">
      <Text {...TYPO.cardTitle} color="$text">{title}</Text>
      <Text {...TYPO.caption} color="$textSecondary">{formatDateLabel(change.date)}</Text>
    </YStack>
    <Text {...TYPO.amount} color="$text">{money(change.amount_cents)}</Text>
  </XStack>

  function comparison(current: string, proposed: string) {
    return <XStack alignItems="center" gap="$sm">
      <Text flex={1} minWidth={0} {...TYPO.bodyStrong} color="$text">{current}</Text>
      <AppIcon name="chevron-forward" size={16} color={palette.muted} />
      <Text flex={1} minWidth={0} {...TYPO.bodyStrong} color="$primary">{proposed}</Text>
    </XStack>
  }

  return <Card gap="$md" className="proposal-item" data-included={included}>
    {selectable ? <label className="movement-review">{header}</label> : header}
    {!stale && <YStack gap="$xs" padding="$md" backgroundColor="$background" borderRadius="$lg">
      <XStack alignItems="center" gap="$sm">
        <Text flex={1} {...TYPO.caption} color="$textSecondary">
          {showCategory && showDescription ? 'Actual' : showCategory ? 'Categoría actual' : 'Concepto actual'}
        </Text>
        <YStack width={16} />
        <Text flex={1} {...TYPO.caption} color="$textSecondary">{adjusted ? 'Tu ajuste' : 'Propuesta'}</Text>
      </XStack>
      {showDescription && comparison(before.description || 'Sin concepto', after.description || 'Sin concepto')}
      {showCategory && showDescription && <YStack height={1} backgroundColor="$border" />}
      {showCategory && comparison(categoryName(categories, before.category_id), categoryName(categories, after.category_id))}
    </YStack>}
    {!!issue && <Text role="status" color={palette.warningText} fontSize={13} lineHeight={18}>{issue}</Text>}
    {!stale && <XStack gap="$sm" alignItems="center">
      <AppIcon name="receipt-outline" color={palette.muted} size={16} />
      <Text flex={1} minWidth={0} fontSize={13} lineHeight={18} color="$textSecondary">{evidence}</Text>
      {!finished && <Button size="sm" variant="secondary" title={editing ? 'Listo' : 'Ajustar'}
        ariaLabel={(editing ? 'Terminar ajuste de ' : 'Ajustar ') + title} onPress={toggleEdit} />}
    </XStack>}
    {editing && <YStack>
      <InlineRow icon="text-outline" label="Concepto" editable first>
        <HistoryInput inline field="concept" type="expense" merchant={merchant ?? ''} excludeId={operation_id}
          value={values.description ?? ''} onChangeText={text => update({ values: { ...values, description: text || null } })}
          placeholder="Sin concepto" aria-label="Concepto propuesto" />
      </InlineRow>
      <InlineRow icon="pricetag" label="Categoría" editable cursor="pointer" last>
        <InlineSelectField editable ariaLabel="Categoría propuesta" placeholder="Sin categoría"
          emptyMessage="No hay categorías de gasto disponibles."
          value={values.category_id}
          options={categories.filter(item => !item.archived || item.id === before.category_id)
            .map(item => ({ id: item.id, label: item.name, color: item.color, icon: item.icon }))}
          onChange={category_id => update({ values: { ...values, category_id } })} />
      </InlineRow>
      {adjusted && <Button title="Restaurar sugerencia" variant="ghost" size="sm"
        onPress={() => update({ values: change.after })} />}
    </YStack>}
  </Card>
}

function StatementCard({ change: c, applied, picked, toggle }: {
  change: StatementChange
  applied?: boolean
  picked: string[]
  toggle?: (id: string) => void
}) {
  const { previous, balance, minimum, difference } = statementImpact(c)
  const before = c.before
  const amounts = [
    ['Importe original', money(before.amount_cents), money(c.amount_cents)],
    ['Mínimo original', before.minimum_cents == null ? 'Sin dato' : money(before.minimum_cents), money(c.minimum_cents)],
    ['Fecha límite', formatDateLabel(before.due_date), formatDateLabel(c.due_date)],
    ['Pendiente', money(previous), money(balance)],
  ]
  return <Card className="proposal-item" gap="$md">
    <Text {...TYPO.cardTitle} color="$text">Corte del {formatDateLabel(c.closing_date)}</Text>
    <table className="statement-review">
      <thead><tr><th>Concepto</th><th>Antes</th><th>{applied ? 'Aplicado' : 'Propuesta'}</th></tr></thead>
      <tbody>{amounts.map(([label, from, to]) => <tr key={label}>
        <th scope="row">{label}</th><td>{from}</td><td>{to}</td>
      </tr>)}</tbody>
    </table>
    <YStack gap="$xs">
      <SectionLabel>Abonos del corte</SectionLabel>
      {before.payments.map(p => <Text key={p.id} {...TYPO.bodyStrong} color="$text">
        {c.remove_payment_ids.includes(p.id) ? 'Retiro del registro' : 'Se conserva'} · {formatDateLabel(p.paid_on)} · {money(p.amount_cents)}
      </Text>)}
      {c.add_payments.map(p => <Text key={p.paid_on + ':' + p.amount_cents} {...TYPO.bodyStrong} color="$text">
        Alta · {formatDateLabel(p.paid_on)} · {money(p.amount_cents)}
      </Text>)}
      {!before.payments.length && !c.add_payments.length && <Text color="$textSecondary">Sin abonos</Text>}
      <Text {...TYPO.body} color="$text">Mínimo pendiente · {money(minimum)}</Text>
    </YStack>
    {difference != null && <div className="proposal-notice">
      <Text flex={1} {...TYPO.bodyStrong} color="$text">Saldo de referencia · {money(c.observed_remaining_cents!)}. {difference === 0
        ? 'Coincide con el saldo calculado.'
        : 'El cálculo queda ' + money(Math.abs(difference)) + (difference > 0 ? ' por encima.' : ' por debajo.') + ' No se ajustará automáticamente.'}</Text>
    </div>}
    <Text {...TYPO.body} color="$textSecondary">{c.evidence}</Text>
    {c.expenses.filter(e => toggle || picked.includes(e.operation_id)).map(e =>
      <YStack key={e.operation_id} gap="$xs">
        <label className="statement-check">
          {toggle && <input type="checkbox" checked={picked.includes(e.operation_id)}
            aria-label={'Incluir ' + e.before.merchant} onChange={() => toggle(e.operation_id)} />}
          <strong>{toggle ? 'Opcional · ' : ''}{e.before.merchant || 'Gasto'}</strong>
        </label>
        <Text {...TYPO.body} color="$text">Antes · {formatDateLabel(e.before.date)} · {money(e.before.amount_cents)} · {e.before.description || 'Sin concepto'} · {e.before.category_name || 'Sin categoría'}</Text>
        <Text {...TYPO.bodyStrong} color="$text">{applied ? 'Aplicado' : 'Propuesta'} · {formatDateLabel(e.date)} · {money(e.amount_cents)} · {e.description || 'Sin concepto'} · {e.category_name || 'Sin categoría'}</Text>
        <Text {...TYPO.body} color="$textSecondary">{e.evidence}</Text>
      </YStack>)}

  </Card>
}
