import { palette, getPaymentMethodColor, translucent } from '@/constants/webTheme'
import { useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { DateField } from '@/components/ui/DateField'
import { Form, FormError, SectionLabel, TextInput } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { AppIcon } from '@/components/ui/Icon'
import { TYPO } from '@/constants/ui'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useData } from '@/hooks/useData'
import type { CardPayment } from '@/types'
import { normalizeAmountInput } from '@/utils/amountInput'
import { getCardStatementTotals } from '@/utils/cardStatementAmounts'
import { daysBetween, parseISODate, startOfDay } from '@/utils/bankingDates'
import type { CommitmentOrder } from '@/utils/commitmentFilters'
import { createUuid } from '@/utils/createUuid'
import { nextDueDate } from '@/utils/creditCardRecommendation'
import { formatCurrency, formatDateLabel, toISODate } from '@/utils/format'
import { formatPaymentMethodName, getPaymentMethodIcon, isFinancedPaymentMethod } from '@/utils/paymentMethod'
import { getCardPaymentPeriods, getOverdueCardPaymentPeriods, type CardPaymentPeriod } from '@/utils/upcomingCardPayments'

type Editor = {
  period?: CardPaymentPeriod
  payment?: CardPayment
  editStatement?: boolean
}

export function CardPaymentsSection({ cardIds, order }: { cardIds: string[]; order: CommitmentOrder }) {
  const { paymentMethods, transactions, recurringCharges, cardStatements, cardStatementsError, refresh } = useData()
  const { holidays } = useHolidays()
  const [editor, setEditor] = useState<Editor | null>(null)
  const [periodsCardId, setPeriodsCardId] = useState<string | null>(null)
  const sheetHost = editor || periodsCardId ? document.getElementById('sheet-root') : null

  const groups = useMemo(() => {
    const today = startOfDay(new Date())
    const all = getCardPaymentPeriods({
      paymentMethods, transactions, recurringCharges, cardStatements, holidays, today,
    })
    const overdue = new Set(getOverdueCardPaymentPeriods(all, today))
    const projectedCards = new Set<string>()
    const visible = all.filter((item) => {
      const { card, closingDate, dueDate, statement } = item
      if (cardIds.length && !cardIds.includes(card.id)) return false
      if (statement || (closingDate <= today && dueDate >= today)) return true
      if (closingDate > today) {
        if (projectedCards.has(card.id)) return false
        projectedCards.add(card.id)
        return true
      }
      return overdue.has(item)
    })
    const visibleSet = new Set(visible)
    const history = all.filter((item) =>
      !visibleSet.has(item) && item.closingDate <= today && (!cardIds.length || cardIds.includes(item.card.id)))
    const byOrder = (a: CardPaymentPeriod, b: CardPaymentPeriod) => {
      const field = order.startsWith('end-') ? 'dueDate' : 'closingDate'
      return (a[field].getTime() - b[field].getTime()) * (order.endsWith('-asc') ? 1 : -1)
    }
    const cards = new Map<string, CardPaymentPeriod[]>()
    for (const item of [...visible, ...history]) {
      const entries = cards.get(item.card.id) ?? []
      entries.push(item)
      cards.set(item.card.id, entries)
    }
    return Array.from(cards.values(), (entries) => {
      const current = entries.filter(item => visibleSet.has(item))
      const pending = current.filter(item => item.closingDate <= today && item.remaining > 0)
      const paid = current.filter(item => item.remaining === 0)
      // Un vencido estimado no debe desplazar el corte vigente de la ficha.
      const active = pending.filter(item => item.statement || item.dueDate >= today)
      const main = active[0] ?? pending[0] ?? paid.at(-1) ?? current[0] ?? entries.at(-1)!
      const upcoming = current.find(item => item.closingDate > today)
      const section = pending.length ? (main.statement ? 'Por pagar' : 'Por revisar') : paid.length ? 'Pagada' : upcoming ? 'En curso' : 'Por revisar'
      const others = entries.filter(item => item !== main && item !== upcoming).sort((a, b) => {
        const priority = Number(pending.includes(b)) - Number(pending.includes(a))
        return priority || byOrder(a, b)
      })
      return { main, upcoming, section, pending, others, visibleSet }
    }).sort((a, b) => byOrder(a.main, b.main))
  }, [paymentMethods, transactions, recurringCharges, cardStatements, cardIds, holidays, order])

  const cards = ['Por pagar', 'Por revisar', 'En curso', 'Pagada'].flatMap(section =>
    groups.filter(group => group.section === section))
  const selected = groups.find(group => group.main.card.id === periodsCardId)

  if (cardStatementsError) return (
    <Card gap="$sm">
      <FormError>No se pudieron cargar los pagos de tarjetas.</FormError>
      <Button title="Reintentar" variant="secondary" onPress={() => void refresh()} />
    </Card>
  )

  return (
    <YStack gap="$lg">
      <XStack alignItems="center" justifyContent="space-between" gap="$sm" flexWrap="wrap">
        <Text {...TYPO.section} color="$text">Mis tarjetas</Text>
        {paymentMethods.some(method => isFinancedPaymentMethod(method.type)) && (
          <Button title="Pago manual" size="sm" variant="secondary" onPress={() => setEditor({})} />
        )}
      </XStack>
      {!groups.length && <Card><Text color="$textSecondary">No hay cortes para mostrar. Puedes registrar un pago con los datos de tu estado de cuenta.</Text></Card>}
      <div className="card-payment-grid">
        {cards.map(({ main, upcoming, pending, others, visibleSet, section }) => {
          const { card } = main
          const closed = main !== upcoming
          const color = getPaymentMethodColor(card.type)
          return (
            <Card key={card.id} gap="$md" className="card-payment-tile">
              <XStack gap="$sm" alignItems="center">
                <YStack width={40} height={40} borderRadius="$full" backgroundColor={translucent(color, 13)}
                  alignItems="center" justifyContent="center">
                  <AppIcon name={getPaymentMethodIcon(card.type)} size={21} color={color} />
                </YStack>
                <Text flex={1} fontSize={17} fontWeight="800" color="$text">{formatPaymentMethodName(card)}</Text>
                <Text fontSize={12} fontWeight="600" paddingHorizontal="$sm" paddingVertical="$xs" borderRadius="$sm"
                  backgroundColor={section === 'Pagada' ? '$incomeLight' : '$primaryLight'}
                  color={section === 'Pagada' ? '$income' : '$tint'}>
                  {pending.length > 1 ? `${pending.length} por pagar` : section}
                </Text>
              </XStack>
              <PeriodRow period={main} historical={!visibleSet.has(main)} onEdit={setEditor} summary />
              {upcoming && upcoming !== main && (
                <XStack gap="$sm" flexWrap="wrap" justifyContent="space-between" backgroundColor="$background" padding="$md" borderRadius="$md">
                  <YStack gap="$xs">
                    <Text fontSize={13} fontWeight="600" color="$text">Consumo actual</Text>
                    <Text fontSize={12} color="$textSecondary">Próximo corte {formatDateLabel(toISODate(upcoming.closingDate))}</Text>
                  </YStack>
                  <Text color="$text" fontWeight="700">{formatCurrency(upcoming.total)}</Text>
                </XStack>
              )}
              <YStack flex={1} />
              <YStack gap="$xs">
                {closed && main.remaining > 0 && (
                  <Button title="Registrar pago" ariaLabel={`Registrar pago de ${formatPaymentMethodName(card)}`}
                    onPress={() => setEditor({ period: main })} />
                )}
                {(closed || others.length > 0) && (
                  <Button title={others.length ? `Detalle e historial · ${others.length + Number(closed)}` : 'Ver detalle'}
                    variant="ghost" ariaLabel={`Ver detalle de ${formatPaymentMethodName(card)}`}
                    onPress={() => setPeriodsCardId(card.id)} />
                )}
              </YStack>
            </Card>
          )
        })}
      </div>
      {selected && sheetHost && createPortal(
        <Modal open title="Detalle e historial" subtitle={formatPaymentMethodName(selected.main.card)}
          onClose={() => setPeriodsCardId(null)}>
          {selected.main !== selected.upcoming && (
            <PeriodRow period={selected.main} historical={!selected.visibleSet.has(selected.main)} onEdit={setEditor} />
          )}
          {selected.others.length > 0 && <SectionLabel>Otros cortes</SectionLabel>}
          {selected.others.map(item => (
            <PeriodRow key={toISODate(item.closingDate)} period={item}
              historical={!selected.visibleSet.has(item)} onEdit={setEditor} />
          ))}
        </Modal>,
        sheetHost
      )}
      {editor && sheetHost && createPortal(
        <CardPaymentEditor {...editor} onClose={() => setEditor(null)} />,
        sheetHost
      )}
    </YStack>
  )
}

function PaymentGroup({ title, count, context, children }: {
  title: string
  count: number
  context: string
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  return (
    <CollapsibleGroup variant="inset" title={title} toggleLabel={`${title} de ${context}`} countLabel={String(count)}
      expanded={expanded} onToggle={() => setExpanded(value => !value)}>
      <YStack gap="$sm">{children}</YStack>
    </CollapsibleGroup>
  )
}

function PeriodRow({ period, historical, onEdit, summary = false }: {
  summary?: boolean
  period: CardPaymentPeriod
  historical: boolean
  onEdit: (editor: Editor) => void
}) {
  const { total, paid, remaining, closingDate, dueDate, statement, minimumRemaining } = period
  const today = startOfDay(new Date())
  const open = closingDate > today
  const settled = remaining === 0
  const overdue = !historical && !settled && dueDate < today && minimumRemaining !== 0
  const days = daysBetween(today, dueDate)
  const due = formatDateLabel(toISODate(dueDate))
  const closing = formatDateLabel(toISODate(closingDate))
  const progress = total ? Math.min(100, 100 * paid / total) : 0
  const label = open ? 'Consumo actual' : settled ? 'Total pagado' : !statement ? 'Total estimado' : 'Pendiente de este corte'
  const timing = days === 0 ? 'Vence hoy' : days === 1 ? 'Vence mañana' : days < 0 ? 'Venció' : 'Vence'
  return (
    <YStack gap="$md" borderTopWidth={1} borderColor="$border" paddingTop="$md">
      <YStack gap="$xs">
        <XStack justifyContent="space-between" flexWrap="wrap" gap="$xs">
          <Text color="$textSecondary" fontSize={13}>{label}</Text>
          <Text color="$textSecondary" fontSize={12}>{open ? 'Próximo corte' : 'Corte'} {closing}</Text>
        </XStack>
        <Text className="card-payment-amount" color={settled ? '$income' : '$text'} fontWeight="800">
          {formatCurrency(settled ? paid : remaining)}
        </Text>
        {open ? (
          <Text color="$textSecondary" fontSize={13}>Estimado para el próximo corte. Aún puede cambiar.</Text>
        ) : !settled && (
          <Text color={overdue ? '$expense' : days >= 0 && days <= 3 ? palette.warningText : '$textSecondary'} fontWeight="600" fontSize={13}>
            {timing} {days === 0 || days === 1 ? '· ' : 'el '}{due}{days > 1 ? ` · en ${days} días` : ''}
          </Text>
        )}
      </YStack>
      {paid > 0 && !settled && (
        <YStack gap="$sm">
          <YStack height={6} backgroundColor="$border" borderRadius="$full">
            <YStack height="100%" width={`${progress}%`} backgroundColor="$income" borderRadius="$full" />
          </YStack>
          <XStack justifyContent="space-between" flexWrap="wrap" gap="$xs">
            <Text fontSize={13} color="$textSecondary">Pagaste {formatCurrency(paid)} de {formatCurrency(total)}</Text>
            <Text fontSize={13} color="$income" fontWeight="700">{Math.floor(progress)}%</Text>
          </XStack>
        </YStack>
      )}
      {statement?.minimum_payment != null && (!settled || !summary) && (
        <Text alignSelf="flex-start" paddingHorizontal="$sm" paddingVertical="$xs" borderRadius="$sm"
          backgroundColor={minimumRemaining === 0 ? '$incomeLight' : '$primaryLight'}
          fontSize={13} color={minimumRemaining === 0 ? '$income' : '$tint'}>
          {minimumRemaining === 0 ? 'Mínimo cubierto' : 'Mínimo restante'} · {formatCurrency(minimumRemaining || statement.minimum_payment)}
        </Text>
      )}
      {!summary && !open && (
        <XStack flexWrap="wrap" gap="$xs" alignItems="center">
          {!settled && <Button title="Registrar pago" size="sm" ariaLabel={`Registrar pago del corte ${closing}`}
            onPress={() => onEdit({ period })} />}
          <Button title={statement ? 'Editar corte' : 'Confirmar corte'} size="sm" variant="ghost"
            onPress={() => onEdit({ period, editStatement: true })} />
        </XStack>
      )}
      {!summary && !!statement?.payments.length && (
        <PaymentGroup title="Pagos registrados" count={statement.payments.length}
          context={`${formatPaymentMethodName(period.card)}, corte ${closing}`}>
          {statement.payments.slice().sort((a, b) => b.paid_on.localeCompare(a.paid_on)).map(payment => (
            <XStack key={payment.id} gap="$sm" alignItems="center" justifyContent="space-between" flexWrap="wrap">
              <Text fontSize={13} color="$text">{formatDateLabel(payment.paid_on)} · {formatCurrency(payment.amount)}</Text>
              <Button title="Editar pago" size="sm" variant="ghost" onPress={() => onEdit({ period, payment })} />
            </XStack>
          ))}
        </PaymentGroup>
      )}
    </YStack>
  )
}

function readAmount(value: string, min: number) {
  const normalized = normalizeAmountInput(value)
  if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(normalized)) return null
  const amount = Number(normalized)
  return amount >= min && amount <= 9999999999.99 ? amount : null
}

function CardPaymentEditor({ period, payment, editStatement: initialEdit, onClose }: Editor & { onClose: () => void }) {
  const { addCardPayment, updateCardPayment, deleteCardPayment, saveCardStatement, paymentMethods, cardStatements } = useData()
  const { holidays } = useHolidays()
  const today = toISODate(new Date())
  const [cardId, setCardId] = useState<string | null>(period?.card.id ?? null)
  const [closing, setClosing] = useState(() => period ? toISODate(period.closingDate) : '')
  const card = period?.card ?? paymentMethods.find((method) => method.id === cardId)
  const currentStatement = period?.statement ?? cardStatements.find((statement) =>
    statement.payment_method_id === cardId && statement.closing_date === closing)
  const [step, setStep] = useState<'review' | 'details' | 'pay'>(
    initialEdit || !period ? 'details' : currentStatement ? 'pay' : 'review'
  )
  const [choice, setChoice] = useState<'balance' | 'minimum' | 'custom'>(payment ? 'custom' : 'balance')
  const [paidOn, setPaidOn] = useState(payment?.paid_on ?? today)
  const [amount, setAmount] = useState(() => payment?.amount.toFixed(2) ?? '')
  const [amountDue, setAmountDue] = useState(() => period?.total.toFixed(2) ?? '')
  const [minimumPayment, setMinimumPayment] = useState(() => currentStatement?.minimum_payment?.toFixed(2) ?? '')
  const [dueOn, setDueOn] = useState(() => period ? toISODate(period.dueDate) : '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const requestId = useRef<string | undefined>(undefined)

  const run = async (action: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    setError('')
    try {
      await action()
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el cambio.')
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const { remaining, minimumRemaining } = getCardStatementTotals(currentStatement ?? {
    amount_due: readAmount(amountDue, 0) ?? 0,
    minimum_payment: readAmount(minimumPayment, 0),
    payments: [],
  })
  const amountPaid = choice === 'balance' ? remaining : choice === 'minimum' ? minimumRemaining : readAmount(amount, 0.01)
  const goTo = (next: typeof step) => {
    setError('')
    setStep(next)
    setChoice('balance')
  }

  const changeManualCut = (id: string | null, date: string) => {
    setAmount('')
    setError('')
    setCardId(id)
    setClosing(date)
    const method = paymentMethods.find((item) => item.id === id)
    const cut = parseISODate(date)
    const confirmed = cardStatements.find((statement) => statement.payment_method_id === id && statement.closing_date === date)
    setDueOn(confirmed?.due_date ?? (method && cut ? toISODate(nextDueDate(cut, method, holidays).dueDate) : ''))
    if (confirmed) {
      setAmountDue(confirmed.amount_due.toFixed(2))
      setMinimumPayment(confirmed.minimum_payment?.toFixed(2) ?? '')
    } else {
      setAmountDue('')
      setMinimumPayment('')
    }
  }

  const save = (onlyStatement = false) => {
    if (!card) return setError('Selecciona una tarjeta.')
    if (!parseISODate(closing) || closing > today) return setError('Escribe una fecha de corte válida.')
    const total = readAmount(amountDue, 0)
    if (total === null) return setError('Escribe un total válido para el corte.')
    const minimum = readAmount(minimumPayment, 0)
    if (minimumPayment.trim() && (minimum === null || minimum > total)) {
      return setError('Escribe un pago mínimo válido, entre cero y el importe del corte, con hasta dos decimales.')
    }
    if (!parseISODate(dueOn) || dueOn < closing) {
      return setError('La fecha límite debe ser igual o posterior al corte.')
    }
    const statement = {
      payment_method_id: card.id, closing_date: closing, due_date: dueOn,
      amount_due: total, minimum_payment: minimum,
    }
    if (onlyStatement || initialEdit) return void run(() => saveCardStatement(statement, Boolean(currentStatement)))
    if (step !== 'pay') {
      if (!remaining) return setError('Este corte no tiene saldo pendiente.')
      return goTo('pay')
    }
    if (!amountPaid) return setError('Escribe un pago mayor a cero, con hasta dos decimales.')
    if (!parseISODate(paidOn) || paidOn > today) return setError('Escribe la fecha en que hiciste el pago.')
    if (payment) return void run(() => updateCardPayment({ id: payment.id, amount: amountPaid, paid_on: paidOn }))
    requestId.current ??= createUuid()
    const id = requestId.current
    void run(() => addCardPayment(statement, { id, amount: amountPaid, paid_on: paidOn }))
  }

  const reviewing = step === 'review'
  const paying = step === 'pay'
  const title = initialEdit ? (currentStatement ? 'Editar corte' : 'Confirmar corte')
    : payment ? 'Editar pago' : reviewing ? 'Revisa tu estado de cuenta' : 'Registrar pago'
  const action = initialEdit ? 'Guardar corte' : paying ? 'Guardar pago' : reviewing ? 'Sí, coincide' : 'Continuar'
  const options = [
    { id: 'balance', label: 'Saldo pendiente', value: remaining },
    ...(minimumRemaining && minimumRemaining < remaining
      ? [{ id: 'minimum' as const, label: 'Mínimo restante', value: minimumRemaining }] : []),
    { id: 'custom', label: 'Otro importe', value: null },
  ] as const

  return (
    <Modal open onClose={() => { if (!busy.current) onClose() }}
      title={title}
      subtitle={card && closing && (period || paying) ? `${formatPaymentMethodName(card)} · Corte ${formatDateLabel(closing)}` : undefined}
      footer={
        <XStack gap="$sm" flexWrap="wrap">
          {payment && (
            <Button title="Eliminar pago" variant="ghost" disabled={saving}
              onPress={() => {
                if (window.confirm('¿Eliminar este pago? Se volverá a calcular el saldo del corte.')) {
                  void run(() => deleteCardPayment(payment.id))
                }
              }} />
          )}
          {paying && !payment && (!period || !currentStatement) && (
            <Button title="Volver" variant="ghost" disabled={saving} onPress={() => goTo('details')} />
          )}
          <Button title={action} flex={1} loading={saving} onPress={() => save()} />
        </XStack>
      }>
      <Form onSubmit={() => save()}>
        {reviewing && (
          <YStack gap="$md">
            <YStack backgroundColor="$primaryLight" padding="$lg" gap="$sm" borderRadius="$lg">
              <Text color="$textSecondary">Según tus movimientos</Text>
              <Text fontSize={28} fontWeight="800" color="$text">{formatCurrency(remaining)}</Text>
              <Text color="$text">Fecha límite estimada · {formatDateLabel(dueOn)}</Text>
            </YStack>
            <Text fontSize={16} fontWeight="700" color="$text">¿Coincide con tu estado de cuenta?</Text>
            <Text fontSize={13} color="$textSecondary">Si coincide, elige cuánto pagaste en el siguiente paso.</Text>
            <Button title="Ajustar importe, mínimo o fecha" variant="secondary" onPress={() => goTo('details')} />
          </YStack>
        )}
        {!period && !paying && (
          <YStack gap="$sm">
            <SectionLabel>Tarjeta</SectionLabel>
            <SearchSelect ariaLabel="Tarjeta" placeholder="Selecciona una tarjeta" disabled={saving}
              options={paymentMethods.filter((method) => isFinancedPaymentMethod(method.type))
                .map((method) => ({ id: method.id, label: formatPaymentMethodName(method) }))}
              value={cardId} onChange={(id) => changeManualCut(id, closing)} />
            <SectionLabel>Fecha de corte</SectionLabel>
            <DateField ariaLabel="Fecha de corte" value={closing} onChange={(date) => changeManualCut(cardId, date)}
              max={today} disabled={saving} />
          </YStack>
        )}
        {step === 'details' && card && parseISODate(closing) && (!currentStatement || initialEdit) && (
          <YStack gap="$sm">
            <SectionLabel>Total a pagar</SectionLabel>
            <TextInput aria-label="Total a pagar" inputMode="decimal"
              value={amountDue} onChangeText={setAmountDue} disabled={saving} />
            <SectionLabel>Pago mínimo (opcional)</SectionLabel>
            <TextInput aria-label="Pago mínimo" inputMode="decimal"
              value={minimumPayment} onChangeText={setMinimumPayment} disabled={saving} />
            <SectionLabel>Fecha límite de pago</SectionLabel>
            <DateField ariaLabel="Fecha límite de pago" value={dueOn} onChange={setDueOn} min={closing} disabled={saving} />
          </YStack>
        )}
        {step === 'details' && currentStatement && !initialEdit && (
          <Text color="$text">Saldo pendiente · {formatCurrency(remaining)}</Text>
        )}
        {!paying && !initialEdit && !currentStatement && card && parseISODate(closing) && (
          <Button title="Confirmar corte sin registrar pago" variant="ghost" disabled={saving} onPress={() => save(true)} />
        )}
        {paying && (
          <YStack gap="$md">
            {!payment && (
              <YStack gap="$sm">
                <Text fontSize={17} fontWeight="700" color="$text">¿Cuánto pagaste?</Text>
                {options.map(option => (
                  <label key={option.id} className="card-payment-option">
                    <input type="radio" name="paymentAmount" checked={choice === option.id} disabled={saving}
                      onChange={() => { setChoice(option.id); setError('') }} />
                    <Text flex={1} color="$text" fontWeight="600">{option.label}</Text>
                    {option.value !== null && <Text color="$text" fontWeight="700">{formatCurrency(option.value)}</Text>}
                  </label>
                ))}
              </YStack>
            )}
            {choice === 'custom' && (
              <YStack gap="$sm">
                <SectionLabel>Importe del pago</SectionLabel>
                <TextInput aria-label="Importe del pago" inputMode="decimal" value={amount} onChangeText={setAmount} disabled={saving} />
              </YStack>
            )}
            <YStack gap="$sm">
              <SectionLabel>Fecha del pago</SectionLabel>
              <DateField ariaLabel="Fecha del pago" value={paidOn} onChange={setPaidOn} max={today} disabled={saving} />
            </YStack>
            {!payment && amountPaid != null && (
              <Text fontSize={13} color="$textSecondary" aria-live="polite">
                {amountPaid > remaining
                  ? 'El pago supera el saldo. El excedente no se aplica al siguiente corte.'
                  : `Saldo después del pago · ${formatCurrency(remaining - amountPaid)}`}
              </Text>
            )}
          </YStack>
        )}
        {!!error && <FormError>{error}</FormError>}
      </Form>
    </Modal>
  )
}
