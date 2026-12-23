import { palette, getPaymentMethodColor } from '@/constants/webTheme'
import { useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { paymentPeriodLabel } from '@/utils/cardPaymentLinks'
import { createPortal } from 'react-dom'
import { Text, XStack, YStack } from 'tamagui'

import { PaymentStatus } from './PaymentStatus'
import { HistoryEntry } from '@/components/commitments/HistoryEntry'
import { PaymentPeriodSummary } from '@/components/commitments/PaymentPeriodSummary'
import { SidePeek } from '@/components/ui/SidePeek'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { useFeedback } from '@/hooks/useFeedback'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { DateField } from '@/components/ui/DateField'
import { Form, FormError, SectionLabel, TextInput } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { AppIcon } from '@/components/ui/Icon'
import { TYPO } from '@/constants/ui'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useToday } from '@/hooks/useToday'
import { useData } from '@/hooks/useData'
import type { CardPayment, PaymentMethod } from '@/types'
import { normalizeAmountInput } from '@/utils/amountInput'
import { getCardStatementTotals } from '@/utils/cardStatementAmounts'
import { addDays, clampDay, daysBetween, parseISODate } from '@/utils/bankingDates'
import type { CommitmentOrder } from '@/utils/commitmentFilters'
import { createUuid } from '@/utils/createUuid'
import { getStatementPeriod, nextClosingDate, nextDueDate } from '@/utils/creditCardRecommendation'
import { formatCurrency, formatDateLabel, toISODate } from '@/utils/format'
import { formatPaymentMethodName, getPaymentMethodIcon, isFinancedPaymentMethod } from '@/utils/paymentMethod'
import { getCardPaymentPeriods, type CardPaymentPeriod } from '@/utils/upcomingCardPayments'

type Editor = {
  period?: CardPaymentPeriod
  payment?: CardPayment
  editStatement?: boolean
}

type PaymentDates = {
  card: PaymentMethod
  closingDate: Date
  startDate?: Date
}

function paymentDatesLabel({ card, closingDate, startDate }: PaymentDates, compact = false) {
  const closingDay = closingDate.getDate()
  // Conserva el día configurado cuando el corte cae al final de un mes corto.
  const matchesSchedule = card.closing_day != null
    && clampDay(closingDate.getFullYear(), closingDate.getMonth(), card.closing_day) === closingDay
  const closing = toISODate(closingDate)
  const start = startDate ?? getStatementPeriod(
    closing, matchesSchedule ? card : { ...card, closing_day: closingDay }
  )?.startDate
  if (!start) return `Corte · ${formatDateLabel(closing)}`
  const range = paymentPeriodLabel(start, closingDate)
  if (startDate) return range
  return compact ? `≈ ${range}` : `${range} · Fechas estimadas`
}

function CardPaymentDates(props: PaymentDates) {
  return <Text fontSize={13} color="$textSecondary">{paymentDatesLabel(props)}</Text>
}

function PeriodStatus({ period, today }: { period: CardPaymentPeriod; today: Date }) {
  return <PaymentStatus open={period.closingDate > today} confirmed={Boolean(period.statement)}
    overdue={period.dueDate < today} minimumRemaining={period.minimumRemaining}
    settled={period.remaining === 0} paid={period.paid} />
}

function usePaymentEditor() {
  const sheetHost = document.getElementById('sheet-root')
  const [editor, setEditor] = useState<Editor | null>(null)
  const notify = useFeedback()
  const overlays = editor && sheetHost && createPortal(
    <CardPaymentEditor {...editor} onClose={() => setEditor(null)} onSuccess={notify} />,
    sheetHost
  )
  return { setEditor, overlays }
}

/** Reutiliza el corte y sus acciones sin desmontar el calendario. */
export function CardPeriodModal({ period, today, onClose }: {
  period: CardPaymentPeriod
  today: Date
  onClose: () => void
}) {
  const { setEditor, overlays } = usePaymentEditor()
  const host = document.getElementById('sheet-root')
  if (!host) return null
  return createPortal(
    <>
      <Modal open title="Detalle del periodo" subtitle={formatPaymentMethodName(period.card)}
        width={460} onClose={onClose} className="calendar-period-modal" initialFocus=".calendar-period-content">
        <div className="calendar-period-content" tabIndex={-1}>
          <PeriodRow period={period} today={today} onEdit={setEditor} />
        </div>
      </Modal>
      {overlays}
    </>, host
  )
}

export function CardPeriodPanel({ period, today, onClose }: {
  period: CardPaymentPeriod | undefined
  today: Date
  onClose: () => void
}) {
  const { setEditor, overlays } = usePaymentEditor()
  const host = document.getElementById('sheet-root')
  if (!host) return null
  return createPortal(
    <>
      <SidePeek title="Detalle del periodo" subtitle={period && formatPaymentMethodName(period.card)} onClose={onClose}>
        {period ? <PeriodRow today={today} period={period} onEdit={setEditor} />
          : <Text color="$textSecondary">Este periodo ya no está disponible.</Text>}
      </SidePeek>
      {overlays}
    </>, host
  )
}

export function CardPaymentsSection({ cardIds, order }: { cardIds: string[]; order: CommitmentOrder }) {
  const { paymentMethods, transactions, recurringCharges, cardStatements, cardStatementsError, refresh } = useData()
  const { holidays } = useHolidays()
  const today = useToday()
  const { setEditor, overlays } = usePaymentEditor()
  const [periodsCardId, setPeriodsCardId] = useState<string | null>(null)
  const [search, setSearch] = useSearchParams()
  const targetId = search.get('tarjeta')
  const targetDate = search.get('corte')
  const sheetHost = document.getElementById('sheet-root')
  const { groups, target } = useMemo(() => {
    const all = getCardPaymentPeriods({
      paymentMethods, transactions, recurringCharges, cardStatements, holidays, today,
    })
    const target = all.find(item => item.card.id === targetId && toISODate(item.closingDate) === targetDate)
    const projectedCards = new Set<string>()
    const visible = all.filter(({ card, closingDate, statement }) => {
      if (cardIds.length && !cardIds.includes(card.id)) return false
      if (statement || closingDate <= today) return true
      if (projectedCards.has(card.id)) return false
      projectedCards.add(card.id)
      return true
    })
    const byOrder = (a: CardPaymentPeriod, b: CardPaymentPeriod) => {
      const field = order.startsWith('end-') ? 'dueDate' : 'closingDate'
      return (a[field].getTime() - b[field].getTime()) * (order.endsWith('-asc') ? 1 : -1)
    }
    const cards = new Map<string, CardPaymentPeriod[]>()
    for (const item of visible) {
      const entries = cards.get(item.card.id) ?? []
      entries.push(item)
      cards.set(item.card.id, entries)
    }
    const groups = Array.from(cards.values(), (entries) => {
      // La urgencia ordena las tarjetas. El cierre más reciente determina la ficha.
      const closed = entries.filter(item => item.closingDate <= today)
      const upcoming = entries.find(item => item.closingDate > today)
      const main = closed.reduce((latest, item) =>
        item.closingDate > latest.closingDate ? item : latest, closed[0] ?? entries[0])
      const pending = closed.filter(item => item.remaining > 0 && !item.financed && !item.absorbed)
      const late = pending.filter(item => item.dueDate < today && item.minimumRemaining !== 0)
      const previous = late.find(item => item !== main) ?? pending.find(item => item !== main)
      const priority = late.length ? 0 : pending.length ? 1 : main === upcoming ? 2 : 3
      // El historial mantiene su cronología aunque se reordene la lista de tarjetas.
      const others = closed.filter(item => item !== main)
        .sort((a, b) => b.closingDate.getTime() - a.closingDate.getTime())
      return { main, upcoming, priority, pending, previous, others }
    }).sort((a, b) => a.priority - b.priority || byOrder(a.main, b.main))
    return { groups, target }
  }, [paymentMethods, transactions, recurringCharges, cardStatements, cardIds, holidays, order, targetId, targetDate, today])

  const selected = groups.find(group => group.main.card.id === periodsCardId)

  const hasCards = paymentMethods.some(method => isFinancedPaymentMethod(method.type))
  if (cardStatementsError) return (
    <Card gap="$sm">
      <FormError>No se pudieron cargar los pagos de tarjetas.</FormError>
      <Button title="Reintentar" variant="secondary" onPress={() => void refresh()} />
    </Card>
  )

  return (
    <YStack className="card-payments" gap="$lg">
      <XStack alignItems="center" justifyContent="space-between" gap="$sm" flexWrap="wrap">
        <Text {...TYPO.section} color="$text">Mis tarjetas</Text>
        {hasCards && (
          <Button title="Corte manual" size="sm" variant="secondary" onPress={() => setEditor({})} />
        )}
      </XStack>
      {!groups.length && (
        <Card gap="$sm">
          <Text color="$textSecondary">{hasCards
            ? 'Aún no hay cortes para mostrar. Usa «Corte manual» para ingresar tu estado de cuenta.'
            : 'Agrega una tarjeta de crédito o departamental para consultar sus cortes y registrar pagos.'}</Text>
          {!hasCards && <Link className="payment-link" to="/ajustes/metodos-de-pago">Ir a métodos de pago</Link>}
        </Card>
      )}
      <div className="card-payment-grid">
        {groups.map(({ main, upcoming, pending, previous }) => {
          const { card } = main
          const closed = main !== upcoming
          const color = getPaymentMethodColor(card.type)
          const canPay = closed && !main.financed && main.remaining > 0
          // El corte de hoy ya forma parte de los periodos cerrados.
          const nextCut = !previous && card.closing_day != null
            ? nextClosingDate(addDays(today, 1), card.closing_day) : null
          const daysToCut = nextCut && daysBetween(today, nextCut)
          return (
            <Card key={card.id} gap="$md" className="card-payment-tile">
              <XStack gap="$sm" alignItems="center">
                <CategoryIcon icon={getPaymentMethodIcon(card.type)} color={color} size={42} />
                <YStack flex={1} minWidth={0} gap="$xs">
                  <Text fontSize={17} fontWeight="700" color="$text" style={{ overflowWrap: 'anywhere' }}>{card.name}</Text>
                  {card.last_four_digits && <Text fontSize={13} color="$textSecondary">•••• {card.last_four_digits}</Text>}
                </YStack>
                <PeriodStatus period={main} today={today} />
              </XStack>
              <PeriodRow today={today} period={main} onEdit={setEditor} summary />
              {(previous || nextCut || (closed && upcoming)) && (
                <YStack borderTopWidth={1} borderColor="$border" paddingTop="$md" gap="$sm">
                  {previous && <RelatedPeriodSummary pendingCount={pending.length} period={previous} today={today} />}
                  {closed && upcoming && <RelatedPeriodSummary period={upcoming} today={today} />}
                  {nextCut && (
                    <XStack alignItems="center" justifyContent="space-between" gap="$sm" flexWrap="wrap">
                      <YStack gap="$xs">
                        <Text fontSize={13} color="$text" fontWeight="600">Próximo corte</Text>
                        <Text fontSize={12} color="$textSecondary">
                          {daysToCut === 1 ? 'Mañana' : `En ${daysToCut} días`}
                        </Text>
                      </YStack>
                      <Text fontSize={14} color="$text" fontWeight="700">{formatDateLabel(toISODate(nextCut))}</Text>
                    </XStack>
                  )}
                </YStack>
              )}
              <div className="card-payment-actions">
                {canPay && <PeriodAction period={main} onEdit={setEditor} />}
                <Button title="Ver detalle" variant="secondary" ariaLabel={`Ver detalle de ${formatPaymentMethodName(card)}`}
                  onPress={() => setPeriodsCardId(card.id)} />
              </div>
            </Card>
          )
        })}
      </div>
      {targetId && targetDate && (
        <CardPeriodPanel period={target} today={today}
          onClose={() => setSearch({ vista: 'pagos' }, { replace: true })} />
      )}
      {selected && sheetHost && createPortal(
        <SidePeek title="Detalle e historial" subtitle={formatPaymentMethodName(selected.main.card)}
          onClose={() => setPeriodsCardId(null)}>
          <YStack className="payment-history" gap="$lg" flexShrink={0}>
            {selected.upcoming && (
              <Card className="payment-period" backgroundColor="$primaryLight" gap="$xs" padding="$md">
                <XStack alignItems="center" justifyContent="space-between" gap="$sm" flexWrap="wrap">
                  <XStack alignItems="center" gap="$sm">
                    <AppIcon name="time" color={palette.tint} size={16} />
                    <Text color="$tint" fontSize={14} fontWeight="700">{selected.upcoming.carried ? 'Próximo corte estimado' : 'Consumo actual'}</Text>
                  </XStack>
                  <Text className="card-payment-amount" color="$text" fontWeight="700">{formatCurrency(selected.upcoming.total)}</Text>
                </XStack>
                <CardPaymentDates card={selected.upcoming.card} closingDate={selected.upcoming.closingDate}
                  startDate={selected.upcoming.period?.startDate} />
              </Card>
            )}
            {selected.main !== selected.upcoming && (
              <Card backgroundColor="$background">
                <PeriodRow today={today} period={selected.main} latest onEdit={setEditor} />
              </Card>
            )}
            <PeriodHistory title="Saldos pendientes anteriores" periods={selected.others.filter(item => item.remaining > 0 && !item.financed && !item.absorbed)}
              today={today} onEdit={setEditor} />
            <PeriodHistory title="Saldos de cortes anteriores" periods={selected.others.filter(item => item.financed || item.absorbed)}
              today={today} onEdit={setEditor} />
            <PeriodHistory title="Cortes sin saldo" periods={selected.others.filter(item => item.remaining === 0)}
              today={today} onEdit={setEditor} />
          </YStack>
        </SidePeek>,
        sheetHost
      )}
      {overlays}
    </YStack>
  )
}

function PeriodHistory({ title, periods, today, onEdit }: {
  title: string
  periods: CardPaymentPeriod[]
  today: Date
  onEdit: (editor: Editor) => void
}) {
  if (!periods.length) return null
  return (
    <YStack gap="$sm">
      <SectionLabel>{title} · {periods.length}</SectionLabel>
      <Card noPadding backgroundColor="$background" overflow="hidden">
        {periods.map(item => {
          const settled = item.remaining === 0
          const late = !settled && !item.absorbed && item.dueDate < today && item.minimumRemaining !== 0
          const due = formatDateLabel(toISODate(item.dueDate))
          const status = settled ? (item.paid ? 'Total pagado' : 'Sin saldo')
            : item.absorbed ? 'Incluido en un corte posterior' : item.financed ? 'Saldo financiado'
            : late ? `Vencido · ${due}` : item.minimumRemaining === 0 ? 'Mínimo cubierto'
              : `${item.statement ? 'Por pagar' : 'Por revisar'} · ${due}`
          return (
            <HistoryEntry key={toISODate(item.closingDate)} amount={settled ? item.paid : item.remaining}
              dates={paymentDatesLabel({ ...item, startDate: item.period?.startDate }, true)}
              estimated={!item.period?.startDate}
              status={status} tone={settled ? 'paid' : late ? 'late' : 'pending'}>
              <PeriodRow today={today} period={item} onEdit={onEdit} expanded />
            </HistoryEntry>
          )
        })}
      </Card>
    </YStack>
  )
}

function RelatedPeriodSummary({ period, today, pendingCount }: { period: CardPaymentPeriod; today: Date; pendingCount?: number }) {
  const { closingDate, dueDate, minimumRemaining, remaining } = period
  const open = closingDate > today
  const late = dueDate < today && minimumRemaining !== 0
  const label = period.financed ? 'Saldo financiado' : period.carried ? 'Próximo corte estimado' : open ? 'Consumo en curso' : late ? 'Pago anterior vencido' : 'Saldo anterior'
  const count = pendingCount ? ` · ${pendingCount}\u00a0pendiente${pendingCount === 1 ? '' : 's'}` : ''
  return (
    <PaymentPeriodSummary label={label + count} amount={remaining} late={late}
      hint={open ? undefined : `${late ? 'Venció el' : 'Fecha límite ·'} ${formatDateLabel(toISODate(dueDate))}`} />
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

function PeriodAction({ period, onEdit, compact = false }: {
  period: CardPaymentPeriod
  onEdit: (editor: Editor) => void
  compact?: boolean
}) {
  const confirmed = Boolean(period.statement)
  const title = confirmed ? 'Registrar pago' : 'Confirmar corte'
  const context = compact ? `del corte ${formatDateLabel(toISODate(period.closingDate))}` : `de ${formatPaymentMethodName(period.card)}`
  return (
    <Button title={title} size={compact ? 'sm' : 'md'} ariaLabel={`${title} ${context}`}
      onPress={() => onEdit({ period, editStatement: !confirmed })} />
  )
}

function PeriodRow({ period, onEdit, summary = false, expanded, latest, today }: {
  expanded?: boolean
  latest?: boolean
  today: Date
  summary?: boolean
  period: CardPaymentPeriod
  onEdit: (editor: Editor) => void
}) {
  const { total, paid, remaining, closingDate, dueDate, statement, minimumRemaining } = period
  const open = closingDate > today
  const settled = remaining === 0
  const overdue = !settled && dueDate < today && minimumRemaining !== 0
  const days = daysBetween(today, dueDate)
  const due = formatDateLabel(toISODate(dueDate))
  const closing = formatDateLabel(toISODate(closingDate))
  const lastPayment = summary && settled && statement?.payments.reduce(
    (latest, payment) => payment.paid_on > latest ? payment.paid_on : latest, ''
  )
  const progress = total ? Math.min(100, 100 * paid / total) : 0
  const label = period.financed ? 'Saldo financiado' : period.carried ? 'Total estimado' : open ? 'Consumo actual' : settled ? (paid ? 'Total pagado' : 'Sin saldo') : !statement ? 'Total estimado' : 'Saldo pendiente'
  const timing = !statement ? 'Fecha límite estimada' : overdue ? 'Venció' : days < 0 ? 'Fecha límite'
    : days === 0 ? 'Vence hoy' : days === 1 ? 'Vence mañana' : 'Vence'
  return (
    <YStack className={expanded ? undefined : 'payment-period'} flexGrow={summary ? 1 : 0} gap={summary ? '$sm' : '$md'}>
      {!expanded && <YStack gap="$xs">
        <XStack alignItems="center" justifyContent="space-between" gap="$xs">
          {latest ? <Text fontSize={16} color="$text" fontWeight="700">Último corte</Text>
            : <Text color="$textSecondary" fontSize={13}>{label}</Text>}
          {!summary && <PeriodStatus period={period} today={today} />}
        </XStack>
        {latest && <Text color="$textSecondary" fontSize={13}>{label}</Text>}
        <Text className="card-payment-amount" color={settled ? '$income' : '$text'} fontWeight="800">
          {formatCurrency(settled ? paid : remaining)}
        </Text>
        {period.carried > 0 && <Text color="$textSecondary" fontSize={13}>Incluye {formatCurrency(period.carried)} de saldo financiado.</Text>}
        {!summary && <CardPaymentDates card={period.card} closingDate={closingDate} startDate={period.period?.startDate} />}
        {open ? (
          <Text color="$textSecondary" fontSize={13}>Estimado para el próximo corte. Aún puede cambiar.</Text>
        ) : !settled && (
          <Text color={overdue ? '$expense' : days >= 0 && days <= 3 ? palette.warningText : '$textSecondary'} fontWeight="600" fontSize={13}>
            {timing} · {due}{days > 1 ? ` · en ${days} días` : ''}
          </Text>
        )}
        {lastPayment && <Text color="$income" fontWeight="600" fontSize={13}>Último pago · {formatDateLabel(lastPayment)}</Text>}
        {summary && <CardPaymentDates card={period.card} closingDate={closingDate} startDate={period.period?.startDate} />}
      </YStack>}
      {paid > 0 && total > 0 && (
        <YStack gap="$sm">
          <ProgressBar progress={progress / 100} color={settled ? palette.incomeAccent : palette.brand} />
          {summary && settled && statement && (
            <XStack justifyContent="space-between" gap="$xs">
              <Text fontSize={13} color="$textSecondary">
                {statement.payments.length === 1 ? '1 pago registrado' : `${statement.payments.length} pagos registrados`}
              </Text>
              <Text fontSize={13} color="$income" fontWeight="700">100%</Text>
            </XStack>
          )}
          {!settled && (
            <XStack justifyContent="space-between" flexWrap="wrap" gap="$xs">
              <Text fontSize={13} color="$textSecondary">Pagaste {formatCurrency(paid)} de {formatCurrency(total)}</Text>
              <Text fontSize={13} color="$tint" fontWeight="700">{Math.floor(progress)}%</Text>
            </XStack>
          )}
        </YStack>
      )}
      {statement?.minimum_payment != null && (!summary || (!settled && minimumRemaining !== 0)) && (
        summary ? <PaymentPeriodSummary label="Mínimo restante" amount={minimumRemaining ?? statement.minimum_payment} /> :
        <Text fontSize={13} color="$textSecondary">
          {minimumRemaining === 0 ? 'Mínimo cubierto' : 'Mínimo restante'} · {formatCurrency(minimumRemaining || statement.minimum_payment)}
        </Text>
      )}
      {!summary && !open && (
        <XStack flexWrap="wrap" gap="$xs" alignItems="center">
          {!settled && !period.absorbed && <PeriodAction period={period} onEdit={onEdit} compact />}
          {statement && (
            <Button title="Editar corte" size="sm" variant="ghost"
              onPress={() => onEdit({ period, editStatement: true })} />
          )}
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

function CardPaymentEditor({ period, payment, editStatement, onClose, onSuccess }: Editor & { onClose: () => void; onSuccess: (message: string) => void }) {
  const { addCardPayment, updateCardPayment, deleteCardPayment, saveCardStatement, paymentMethods, cardStatements } = useData()
  const { holidays } = useHolidays()
  const today = toISODate(useToday())
  const [cardId, setCardId] = useState<string | null>(period?.card.id ?? null)
  const [closing, setClosing] = useState(() => period ? toISODate(period.closingDate) : '')
  const card = period?.card ?? paymentMethods.find((method) => method.id === cardId)
  const currentStatement = cardStatements.find((statement) =>
    statement.payment_method_id === cardId && statement.closing_date === closing)
  const paying = Boolean(payment || (period && !editStatement && currentStatement))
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

  const run = async (action: () => Promise<void>, message: string) => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    setError('')
    try {
      await action()
      onSuccess(message)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el cambio.')
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const { remaining, minimumRemaining } = currentStatement
    ? getCardStatementTotals(currentStatement)
    : { remaining: 0, minimumRemaining: null }
  const amountPaid = choice === 'balance' ? remaining : choice === 'minimum' ? minimumRemaining : readAmount(amount, 0.01)

  // Al editar, sustituimos el abono original antes de calcular el saldo en centavos.
  const preview = currentStatement ? getCardStatementTotals({
    ...currentStatement,
    payments: [
      ...currentStatement.payments.filter(item => item.id !== payment?.id),
      { id: payment?.id ?? '', paid_on: paidOn, amount: amountPaid ?? 0 },
    ],
  }) : null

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

  const save = () => {
    if (!card) return setError('Selecciona una tarjeta.')
    if (!parseISODate(closing) || closing > today) return setError('Escribe una fecha de corte válida.')
    if (!paying) {
      const total = readAmount(amountDue, 0)
      if (total === null) return setError('Escribe un total válido para el corte.')
      const minimum = readAmount(minimumPayment, 0)
      if (minimumPayment.trim() && (minimum === null || minimum > total)) {
        return setError('Escribe un pago mínimo válido, entre cero y el importe del corte, con hasta dos decimales.')
      }
      if (!parseISODate(dueOn) || dueOn < closing) {
        return setError('La fecha límite debe ser igual o posterior al corte.')
      }
      return void run(() => saveCardStatement({
        payment_method_id: card.id, closing_date: closing, due_date: dueOn,
        amount_due: total, minimum_payment: minimum,
      }, Boolean(currentStatement)), currentStatement ? 'Corte actualizado' : 'Corte confirmado')
    }
    if (!amountPaid) return setError('Escribe un pago mayor a cero, con hasta dos decimales.')
    if (!parseISODate(paidOn) || paidOn > today) return setError('Escribe la fecha en que hiciste el pago.')
    if (payment) return void run(() => updateCardPayment({ id: payment.id, amount: amountPaid, paid_on: paidOn }), 'Pago actualizado')
    if (!currentStatement) return setError('Confirma el corte antes de registrar un pago.')
    if (!remaining) return setError('Este corte no tiene saldo pendiente.')
    requestId.current ??= createUuid()
    const id = requestId.current
    void run(() => addCardPayment(currentStatement, { id, amount: amountPaid, paid_on: paidOn }),
      preview?.remaining === 0 ? 'Pago registrado · Corte liquidado' : `Pago registrado · ${formatCurrency(amountPaid)}`)
  }

  const closingDate = parseISODate(closing)
  const title = payment ? 'Editar pago' : paying ? 'Registrar pago'
    : !period ? 'Corte manual' : currentStatement ? 'Editar corte' : 'Confirmar corte'
  const action = paying ? 'Guardar pago' : 'Guardar corte'
  const options = [
    { id: 'balance', label: 'Saldo pendiente', value: remaining },
    ...(minimumRemaining && minimumRemaining < remaining
      ? [{ id: 'minimum' as const, label: 'Mínimo restante', value: minimumRemaining }] : []),
    { id: 'custom', label: 'Otro importe', value: null },
  ] as const

  return (
    <Modal open onClose={() => { if (!busy.current) onClose() }}
      title={title}
      subtitle={card && (period || paying) ? formatPaymentMethodName(card) : undefined}
      footer={
        <YStack gap="$md">
          {paying && currentStatement && (
            <div className="payment-preview" aria-live="polite" aria-atomic="true">
              {preview && preview.paid > currentStatement.amount_due ? (
                <Text color={palette.warningText} fontSize={13} fontWeight="600">
                  El excedente de {formatCurrency(preview.paid - currentStatement.amount_due)} no se aplica al siguiente corte.
                </Text>
              ) : (
                <XStack alignItems="center" justifyContent="space-between" gap="$xs" flexWrap="wrap">
                  <Text color="$textSecondary" fontSize={13}>Saldo después del pago</Text>
                  <Text color={preview?.remaining === 0 ? '$income' : '$text'} fontWeight="700" fontSize={17}>
                    {preview && amountPaid ? formatCurrency(preview.remaining) : '—'}
                  </Text>
                </XStack>
              )}
              <ProgressBar progress={preview && currentStatement.amount_due ? Math.min(1, preview.paid / currentStatement.amount_due) : 0}
                color={preview?.remaining === 0 ? palette.incomeAccent : palette.brand} height={6} />
            </div>
          )}
          <XStack gap="$sm" flexWrap="wrap">
            {payment && (
              <Button title="Eliminar pago" variant="ghost" disabled={saving}
                onPress={() => {
                  if (window.confirm('¿Eliminar este pago? Se volverá a calcular el saldo del corte.')) {
                    void run(() => deleteCardPayment(payment.id), 'Pago eliminado')
                  }
                }} />
            )}
            <Button title={action} flex={1} loading={saving} onPress={() => save()} />
          </XStack>
        </YStack>
      }>
      <Form onSubmit={() => save()}>
        {period && (
          <CardPaymentDates card={period.card} closingDate={period.closingDate} startDate={period.period?.startDate} />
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
        {!period && card && closingDate && (
          <CardPaymentDates card={card} closingDate={closingDate} />
        )}
        {!paying && card && closingDate && (
          <YStack gap="$sm">
            <Text color="$textSecondary" fontSize={13}>
              Verifica el total y la fecha límite con tu estado de cuenta. Guardar el corte no registra un pago.
            </Text>
            {!!period?.carried && <Text color="$textSecondary" fontSize={13}>
              Ya incluimos {formatCurrency(period.carried)} del corte anterior. Escribe el total del banco sin volver a sumarlo.
            </Text>}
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
        {paying && (
          <YStack gap="$md">
            {!payment && (
              <YStack gap="$sm" role="radiogroup" aria-label="¿Cuánto pagaste?">
                <Text fontSize={17} fontWeight="700" color="$text">¿Cuánto pagaste?</Text>
                <Text fontSize={13} color="$textSecondary">Registra un pago que ya hiciste. No se enviará dinero al banco.</Text>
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
                <TextInput aria-label="Importe del pago" inputMode="decimal" placeholder="0.00" value={amount} onChangeText={value => { setAmount(value); setError('') }} disabled={saving} />
              </YStack>
            )}
            <YStack gap="$sm">
              <SectionLabel>Fecha del pago</SectionLabel>
              <DateField ariaLabel="Fecha del pago" value={paidOn} onChange={setPaidOn} max={today} disabled={saving} />
            </YStack>
          </YStack>
        )}
        {!!error && <FormError>{error}</FormError>}
      </Form>
    </Modal>
  )
}
