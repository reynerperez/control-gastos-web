import { useFeedback } from '@/hooks/useFeedback'
import { palette, getPaymentMethodColor, translucent } from '@/constants/webTheme'
import { groupAmountInput } from '@/utils/amountInput'
import { applyReceiptDiscounts } from '@/utils/receiptDiscounts'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Switch, Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { AppIcon } from '@/components/ui/Icon'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { DateField } from '@/components/ui/DateField'
import { FormError, FormSection, MultilineInput, SectionLabel, TextInput } from '@/components/ui/Field'
import { HistoryInput } from '@/components/ui/HistoryInput'
import { Modal, type ModalHandle } from '@/components/ui/Modal'
import { SearchSelect, type SelectOption } from '@/components/ui/SearchSelect'
import { CURRENCY } from '@/constants/theme'
import { CSS_TRANSITION, focusOutline } from '@/constants/ui'
import { useTouchInput } from '@/hooks/useTouchInput'
import { useAuth } from '@/contexts/AuthContext'
import { captureWarning, indexOperations } from '@/utils/duplicateDetection'
import { getTransactionAuthorName } from '@/utils/transactionAuthor'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useData, type ReceiptScan } from '@/hooks/useData'
import type { AddTransactionInput, TransactionType } from '@/types'
import { createUuid } from '@/utils/createUuid'
import { getBestCreditCard, getStatementPeriod } from '@/utils/creditCardRecommendation'
import { formatAmount, formatCurrency, formatDateLabel, formatNumber, toISODate } from '@/utils/format'
import { formatPaymentMethodName, getPaymentMethodIcon, getPaymentMethodLabel } from '@/utils/paymentMethod'
import { hasOperationBreakdown } from '@/utils/transactionBreakdown'
import { getCurrentCoords } from '@/utils/location'
import { interpretMovementDictation } from '@/utils/movementDictation'
import { MovementDictation } from './MovementDictation'
import { OperationPaymentsEditor, amountInCents, resolvePaymentDrafts, type PaymentDraft } from './OperationPaymentsEditor'
import { ReceiptScanner } from './ReceiptScanner'
import { ReceiptControl } from './ReceiptControl'
import type { ScannedBreakdownItem } from './BreakdownModal'

type SuggestedField = 'concept' | 'amount' | 'merchant' | 'date' | 'category' | 'type' | 'note'

type Props = {
  open: boolean
  transactionId?: string
  onClose: () => void
  onOpenBreakdown: (id: string, items?: ScannedBreakdownItem[]) => void
}

export function TransactionFormModal({ open, ...props }: Props) {
  if (!open) return null
  return <TransactionFormDialog key={props.transactionId ?? 'nuevo'} {...props} />
}

function TransactionFormDialog({ transactionId, onClose, onOpenBreakdown }: Omit<Props, 'open'>) {
  const notify = useFeedback()
  const modal = useRef<ModalHandle>(null)
  const touch = useTouchInput()
  const { user } = useAuth()
  const { household, householdMembers, operations, transactions, categories, paymentMethods, addTransaction, updateOperation, deleteTransaction, interpretDictation } = useData()
  const { holidays } = useHolidays()
  const editing = transactions.find((item) => item.id === transactionId)
  const operation = editing?.operation
  const expectedVersion = useRef(operation?.version)
  const [requestId] = useState(createUuid)
  const [type, setType] = useState<TransactionType>(editing?.type ?? 'expense')
  const [amount, setAmount] = useState(editing ? formatAmount(operation?.amount ?? editing.amount) : '')
  const [merchant, setMerchant] = useState(editing?.merchant ?? '')
  const [concept, setConcept] = useState(editing?.details?.[0]?.description ?? '')
  const [categoryId, setCategoryId] = useState<string | null>(editing?.details?.[0]?.category_id ?? null)
  const [date, setDate] = useState(editing?.date ?? toISODate(new Date()))
  const [note, setNote] = useState(editing?.note ?? '')
  const [requiresBreakdown, setRequiresBreakdown] = useState(!!editing && editing.breakdown_status !== 'not_required')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const editedFields = useRef(new Set<SuggestedField | 'breakdown'>())
  const paymentEdited = useRef(false)
  const [paymentReview, setPaymentReview] = useState(false)
  const [dictationReview, setDictationReview] = useState('')
  const [scannedItems, setScanItems] = useState<NonNullable<ReceiptScan['items']> | null>(null)
  const scanItems = scannedItems ?? []
  const bestMethod = getBestCreditCard(paymentMethods, holidays)?.method.id ?? paymentMethods[0]?.id ?? null
  const [payments, setPayments] = useState<PaymentDraft[]>(() => operation
    ? operation.transactions.map((payment) => ({
        key: payment.id, id: payment.id, methodId: payment.payment_method_id,
        amount: formatAmount(payment.amount), financed: payment.purchase_type === 'installments',
        installments: String(payment.installments_count ?? 3),
      }))
    : [{ key: createUuid(), methodId: bestMethod, amount: '', financed: false, installments: '3' }])
  useEffect(() => {
    if (!operation && bestMethod && !paymentEdited.current) setPayments((rows) => rows.map((row, index) =>
      rows.length === 1 && index === 0 && !row.methodId ? { ...row, methodId: bestMethod } : row))
  }, [bestMethod, operation])

  const total = amountInCents(amount)
  const resolvedPayments = resolvePaymentDrafts(payments, total)
  const existingPlan = !!operation?.transactions.some((payment) => payment.purchase_type === 'installments')
  const detailed = hasOperationBreakdown(operation)
  const paymentOptions = useMemo<SelectOption[]>(() => paymentMethods.map((method) => ({
    id: method.id, label: formatPaymentMethodName(method), icon: getPaymentMethodIcon(method.type),
    color: getPaymentMethodColor(method.type), hint: getPaymentMethodLabel(method.type),
    badge: method.id === bestMethod ? 'Recomendado' : undefined,
  })), [paymentMethods, bestMethod])
  const categoryOptions = categories.filter((category) => category.type === type && (!category.archived || category.id === categoryId)).map((category) => ({
    id: category.id, label: category.name, icon: category.icon, color: category.color,
  }))
  const paymentReady = resolvedPayments.every((payment) => paymentMethods.some((method) => method.id === payment.method_id) &&
    Number.isFinite(payment.amount) && payment.amount > 0 &&
    (payment.purchase_type !== 'installments' || (Number.isInteger(payment.installments_count) &&
      payment.installments_count! >= 2 && payment.installments_count! <= 60)))
  const hasMixedItems = new Set(scanItems.flatMap(item => item.categoryId ? [item.categoryId] : [])).size > 1
  const scanBreakdown = scanItems.map((item): ScannedBreakdownItem => {
    const detectedCategory = categories.find(category => category.id === item.categoryId &&
      category.household_id === household?.id && category.type === 'expense' && !category.archived)
    return {
      description: item.quantity && item.quantity !== 1 ? `${formatNumber(item.quantity)} × ${item.description}` : item.description,
      amount: (item.amountCents ?? 0) / 100,
      category_id: detectedCategory?.id ?? categoryId,
      categorySuggested: !!detectedCategory,
    }
  })
  const canSave = !!date && Number.isFinite(total) && total > 0 && paymentReady &&
    resolvedPayments.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0) === total &&
    (merchant.trim().length > 0 || concept.trim().length > 0)

  const findDuplicates = useMemo(() => indexOperations(operations), [operations])
  const duplicate = !transactionId && canSave ? captureWarning(findDuplicates, {
    type, date, amountCents: total, merchant, concept, categoryId, payments: resolvedPayments, excludeId: requestId,
  }) : undefined
  const previous = duplicate?.operation
  const previousLabel = previous && [
    previous.merchant || previous.details[0]?.description || 'Movimiento',
    formatCurrency(previous.amount), formatDateLabel(previous.date),
    ...previous.transactions.map(p => p.payment_method?.name ?? paymentMethods.find(m => m.id === p.payment_method_id)?.name),
  ].filter(Boolean).join(' · ')

  const [suggestedFields, setSuggestedFields] = useState<SuggestedField[]>([])
  const markEdited = (field: SuggestedField) => {
    editedFields.current.add(field)
    setSuggestedFields(previous => previous.includes(field) ? previous.filter(value => value !== field) : previous)
  }
  const receiptControl = (field: SuggestedField, control: ReactNode) => (
    <ReceiptControl field={field} selector={field === 'category'} suggested={suggestedFields.includes(field)}>
      {control}
    </ReceiptControl>
  )


  const handleTypeChange = (nextType: TransactionType, manual = true) => {
    if (manual) markEdited('type')
    setType(nextType)
    setPaymentReview(false)
    setScanItems(null)
    setSuggestedFields(previous => previous.filter(field => field !== 'category'))
    setCategoryId(null)
    setRequiresBreakdown(false)
    if (nextType === 'income') setPayments((rows) => rows.map((row) => ({ ...row, financed: false, methodSuggested: false, amountSuggested: false })))
  }

  const applyDictation = async (text: string, signal: AbortSignal) => {
    const activeCategories = categories.filter(category => !category.archived)
    const catalog = activeCategories.map(({ name, type }) => ({ name, type }))
    const model = text.length <= 2_000 ? await interpretDictation(text, type, catalog, signal).catch(() => null) : null
    if (signal.aborted) return false
    const draft = interpretMovementDictation(text, { type, categories: activeCategories, paymentMethods, model: model ?? undefined })
    if (!draft) return false

    const edited = editedFields.current
    const canChangeType = !edited.has('type') && !edited.has('category')
    const nextType = canChangeType ? draft.type ?? type : type
    const filled: string[] = []
    let appliedAI = false
    const markSuggestion = (field: SuggestedField) => {
      if (draft.ai[field]) appliedAI = true
      setSuggestedFields(previous => {
        const remaining = previous.filter(item => item !== field)
        return draft.ai[field] ? [...remaining, field] : remaining
      })
    }
    const apply = (field: SuggestedField, label: string, value: string | undefined, update: (value: string) => void) => {
      if (!value || edited.has(field)) return
      update(value)
      filled.push(label)
      markSuggestion(field)
    }

    if (nextType !== type) {
      handleTypeChange(nextType, false)
      filled.push('tipo')
      markSuggestion('type')
    }
    apply('amount', 'monto', draft.amount !== undefined ? formatAmount(draft.amount) : undefined, setAmount)
    apply('merchant', 'origen o comercio', draft.merchant, setMerchant)
    apply('concept', 'concepto', draft.concept, setConcept)
    apply('date', 'fecha', draft.date, setDate)
    apply('note', 'nota', draft.note, setNote)
    const category = activeCategories.find(item => item.id === draft.categoryId && item.type === nextType)
    if (category && !edited.has('category')) {
      setCategoryId(category.id)
      if (!edited.has('breakdown')) setRequiresBreakdown(category.requires_breakdown)
      filled.push('categoría')
      markSuggestion('category')
    }
    const canChangePayment = !paymentEdited.current && payments.length === 1
    if (canChangePayment && (draft.methodId || draft.paymentMentioned)) {
      paymentEdited.current = true
      setPayments(rows => rows.map(row => ({ ...row, methodId: draft.methodId ?? null, methodSuggested: draft.ai.method })))
      if (draft.ai.method) appliedAI = true
      if (draft.methodId) filled.push('método de pago')
    }
    const review = [
      draft.foreignCurrency ? `Revisa la moneda y captura el monto en ${CURRENCY.code}.` : '',
      draft.paymentMentioned && !draft.methodId ? 'Selecciona el método de pago.' : '',
    ].filter(Boolean).join(' ')
    if (!filled.length && !review) return false
    setDictationReview(`${appliedAI ? 'Las sugerencias de Gemini están resaltadas. ' : 'Se aplicaron reglas locales. '}${filled.length ? `Campos del dictado: ${filled.join(', ')}. ` : ''}Revisa los datos antes de guardar.${review ? ` ${review}` : ''}`)
    return true
  }

  const applyReceipt = (receipt: ReceiptScan) => {
    const suggested: SuggestedField[] = []
    const missing: string[] = []
    const edited = editedFields.current
    if (!edited.has('merchant')) {
      setMerchant(receipt.merchant ?? '')
      if (receipt.merchant) suggested.push('merchant')
      else missing.push('comercio')
    }
    if (!edited.has('concept')) {
      setConcept(receipt.description ?? '')
      if (receipt.description) suggested.push('concept')
      else missing.push('concepto')
    }
    if (!edited.has('date')) {
      setDate(receipt.date ?? '')
      if (receipt.date) suggested.push('date')
      else missing.push('fecha')
    }
    const otherCurrency = receipt.currency && receipt.currency !== CURRENCY.code
    if (!edited.has('amount')) {
      const suggestedAmount = receipt.totalCents && !otherCurrency ? formatAmount(receipt.totalCents / 100) : ''
      setAmount(suggestedAmount)
      if (suggestedAmount) suggested.push('amount')
      else missing.push('monto')
    }
    if (!edited.has('category')) {
      const category = categories.find((option) =>
        option.id === receipt.categoryId && option.type === 'expense' && !option.archived && option.household_id === household?.id)
      setCategoryId(category?.id ?? null)
      if (!edited.has('breakdown')) setRequiresBreakdown(category?.requires_breakdown ?? false)
      if (category) suggested.push('category')
      else missing.push('categoría')
    }

    const breakdown = applyReceiptDiscounts(receipt)
    setScanItems(otherCurrency ? null : breakdown.items)
    if (breakdown.pending) missing.push(`descuentos pendientes en el desglose (${breakdown.pending})`)
    const receiptPayments = receipt.payments ?? []
    const split = receiptPayments.length > 1
    const usedMethods = new Set<string>()
    const drafts = receiptPayments.map(payment => {
      const matches = paymentMethods.filter(method => {
        if (method.household_id !== household?.id) return false
        if (payment.lastFour) return method.type !== 'cash' && method.last_four_digits === payment.lastFour
        return payment.kind === 'cash' && method.type === 'cash'
      })
      const match = matches.length === 1 ? matches[0].id : null
      const methodId = match && !usedMethods.has(match) ? match : null
      if (methodId) usedMethods.add(methodId)
      const amount = !otherCurrency && payment.amountCents !== null ? formatAmount(payment.amountCents / 100) : ''
      return {
        key: createUuid(), methodId, amount,
        explicitAmount: split, methodSuggested: !!methodId, amountSuggested: split && !!amount,
        financed: false, installments: '3',
        receiptLabel: payment.lastFour ? `Tarjeta detectada •${payment.lastFour}. Selecciona el método de pago.`
          : payment.kind === 'card' ? 'El ticket no identifica la tarjeta. Selecciona el método de pago.'
          : payment.kind === 'cash' ? 'Selecciona el método de efectivo' : 'Selecciona el método del ticket',
      }
    })
    if (drafts.length > 0) {
      paymentEdited.current = true
      setPayments(drafts)
      setPaymentReview(false)
    } else {
      setPayments(rows => rows.map(row => ({ ...row, methodSuggested: false, amountSuggested: false })))
      setPaymentReview(true)
    }
    setSuggestedFields(suggested)
    const review = missing.length ? `Por revisar: ${missing.join(', ')}.` : 'Revisa los datos antes de guardar.'
    if (otherCurrency) return `El ticket indica ${receipt.currency}. Captura el equivalente en ${CURRENCY.code}. ${review}`
    if (!receipt.currency && receipt.totalCents && !edited.has('amount')) {
      return `Verifica que el monto esté en ${CURRENCY.code}. ${review}`
    }
    return review
  }

  const onSave = async () => {
    if (!canSave || saving) return
    if (duplicate?.level === 'confirm' && !window.confirm(
      `Ya existe un movimiento muy similar.\n\n${previousLabel}\n\n¿Guardar de todas formas?`
    )) return
    setError(null)
    setSaving(true)
    try {
      const charges = resolvedPayments.map((payment) => {
        const stored = operation?.transactions.find((item) => item.id === payment.id)
        const storedPlan = stored?.purchase_type === 'installments'
        const period = !storedPlan && payment.purchase_type === 'installments'
          ? getStatementPeriod(date, paymentMethods.find((method) => method.id === payment.method_id)!, holidays)
          : null
        if (payment.purchase_type === 'installments' && !storedPlan && !period) {
          throw new Error('Configura el corte de la tarjeta para calcular sus parcialidades.')
        }
        return { ...payment, installments_start_date: stored?.installments_start_date ?? period?.key ?? null }
      })
      const coords = editing ? null : await getCurrentCoords()
      const payload: AddTransactionInput = {
        amount: total / 100, type, merchant: merchant.trim() || null,
        date, note: note.trim() || null, category_id: categoryId,
        description: concept.trim() || null, payment_method_id: charges[0].method_id,
        breakdown_status: requiresBreakdown
          ? editing?.breakdown_status === 'completed' ? 'completed' : 'pending'
          : 'not_required',
        latitude: operation?.latitude ?? coords?.latitude ?? null,
        longitude: operation?.longitude ?? coords?.longitude ?? null,
      }
      if (operation) {
        await updateOperation(operation.id, payload, charges, expectedVersion.current)
        notify('Movimiento actualizado')
      } else {
        const priced = scanBreakdown.filter(item => item.amount > 0)
        const persistItems = requiresBreakdown && priced.reduce((sum, item) => sum + Math.round(item.amount * 100), 0) <= total
          ? priced : undefined
        await addTransaction(payload, charges, requestId, persistItems)
        notify(type === 'income' ? 'Ingreso registrado' : 'Gasto registrado')
        if (requiresBreakdown && scannedItems !== null) {
          modal.current?.(() => onOpenBreakdown(requestId, scanBreakdown.length ? scanBreakdown : undefined))
          return
        }
      }
      modal.current?.()
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async () => {
    if (!editing || saving) return
    setSaving(true)
    try {
      await deleteTransaction(editing.id, expectedVersion.current)
      notify('Movimiento eliminado')
      modal.current?.()
    } catch (cause) {
      setError((cause as Error).message)
      setSaving(false)
    }
  }

  return (
    <Modal ref={modal} open initialFocus=".movement-amount" onClose={onClose} title={editing ? 'Editar operación' : 'Nuevo movimiento'}
      width={640}
      footer={
        <YStack gap="$sm">
          {duplicate && previous && (
            <YStack role="alert" gap="$xs" padding="$sm" backgroundColor="$background">
              <XStack gap="$sm" alignItems="center" flexWrap="wrap" justifyContent="space-between">
                <StatusBadge tone="warning"
                  description={duplicate.level === 'confirm'
                    ? 'Hay una coincidencia alta con un movimiento registrado. Revisa ambos antes de guardar.'
                    : 'Este movimiento comparte datos con otro. Comprueba si corresponden a la misma operación.'}
                  label={duplicate.level === 'confirm' ? 'Muy probable duplicado' : 'Posible duplicado'} />
                {previous.transactions[0] && (
                  <a className="transaction-link duplicate-original" target="_blank" rel="noopener noreferrer"
                    href={`/movimientos/${previous.transactions[0].id}`} aria-label="Ver movimiento en otra pestaña">
                    Ver movimiento <AppIcon name="open-outline" size={14} color="currentColor" />
                  </a>
                )}
              </XStack>
              <Text fontSize={13} color="$text" numberOfLines={2}>{previousLabel}</Text>
              <Text fontSize={12} color="$textSecondary" numberOfLines={1}>
                Registrado por {getTransactionAuthorName(previous.user_id, user, householdMembers)}
              </Text>
              <Text fontSize={12} color="$textSecondary">{duplicate.reasons.join(' · ')}</Text>
            </YStack>
          )}
          {error ? <FormError>{error}</FormError> : null}
          {deleteConfirm ? (
            <YStack gap="$sm">
              <Text fontSize={13} color="$text">La operación y todos sus pagos irán a la papelera.{requiresBreakdown ? ' Se conservará su desglose.' : ''}</Text>
              <XStack gap="$sm">
                <Button title="Cancelar eliminación" variant="secondary" onPress={() => setDeleteConfirm(false)} />
                <Button title="Eliminar operación completa" variant="danger" loading={saving} onPress={() => void onDelete()} flex={1} />
              </XStack>
            </YStack>
          ) : (
            <XStack gap="$sm">
              {editing ? <Button title="Eliminar" variant="ghost" disabled={saving} onPress={() => setDeleteConfirm(true)} /> : null}
              <Button title={editing ? 'Guardar cambios' : 'Agregar movimiento'} loading={saving}
                disabled={!canSave} onPress={() => void onSave()} flex={1} />
            </XStack>
          )}
        </YStack>
      }>
      <form className="movement-form" onSubmit={event => event.preventDefault()}
        onKeyDown={event => {
          if (!touch || event.key !== 'Enter' || event.nativeEvent.isComposing ||
              !(event.target instanceof HTMLInputElement) || event.target.type !== 'text' ||
              !event.currentTarget.contains(event.target)) return
          if (event.target.enterKeyHint === 'done') {
            event.preventDefault()
            event.stopPropagation()
            event.target.blur()
            return
          }
          const fields = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
            'input:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])'
          )).filter(field => field.tabIndex >= 0 && field.offsetHeight > 0 &&
            (field instanceof HTMLTextAreaElement || ['text', 'date', 'number'].includes(field.type)))
          const next = fields[fields.indexOf(event.target) + 1]
          if (next) {
            event.preventDefault()
            event.stopPropagation()
            // El revelado lo hace el modal dentro de su propio scroller, con
            // desplazamiento animado; aquí solo evitamos el scroll de Safari.
            next.focus({ preventScroll: true })
          }
        }}>
      <FormSection title="Datos del movimiento" first>
        {!editing ? receiptControl('type', (
          <XStack className="segmented-control" gap="$xs" padding={3} borderRadius="$md" borderWidth={1} borderColor="$border" backgroundColor="$background"
            role="radiogroup" aria-label="Tipo de movimiento">
            {(['expense', 'income'] as const).map((option) => {
              const active = type === option
              const activeColor = option === 'expense' ? palette.expense : palette.income
              return (
                <XStack key={option} flex={1} height={36} borderRadius="$sm" borderWidth={1}
                  borderColor={active ? translucent(activeColor, 40) : 'transparent'} alignItems="center" justifyContent="center"
                  cursor="pointer" style={{ transition: CSS_TRANSITION }} pressStyle={{ opacity: 0.8 }}
                  backgroundColor={active ? translucent(activeColor, 12) : 'transparent'} focusVisibleStyle={focusOutline}
                  role="radio" aria-checked={active} aria-label={option === 'expense' ? 'Gasto' : 'Ingreso'}
                  tabIndex={active ? 0 : -1} onPress={() => handleTypeChange(option)}
                  onKeyDown={(event) => {
                    const key = (event as unknown as { key?: string }).key
                    if (key === 'Enter' || key === ' ') { event.preventDefault(); handleTypeChange(option) }
                    if (key === 'ArrowLeft' || key === 'ArrowRight') {
                      event.preventDefault()
                      const nextType = option === 'expense' ? 'income' : 'expense'
                      handleTypeChange(nextType)
                      const current = event.currentTarget as unknown as HTMLElement
                      current.parentElement?.querySelector<HTMLElement>(`[aria-label="${nextType === 'expense' ? 'Gasto' : 'Ingreso'}"]`)?.focus()
                    }
                  }}>
                  <Text fontSize={13} fontWeight="700" color={active ? activeColor : '$tabIconDefault'}>
                    {option === 'expense' ? 'Gasto' : 'Ingreso'}
                  </Text>
                </XStack>
              )
            })}
          </XStack>
        )) : null}
        <YStack gap="$sm" alignItems="center">
          <SectionLabel>{payments.length > 1 ? 'Total de la operación' : 'Monto'}</SectionLabel>
          {detailed || existingPlan ? <Text fontSize={32} fontWeight="800" color="$text">{formatCurrency(total / 100)}</Text> : (
            receiptControl('amount', <TextInput value={amount} onChangeText={(value) => {
              markEdited('amount')
              setAmount(value)
            }} onBlur={() => setAmount(groupAmountInput(amount))} placeholder="0.00" inputMode="decimal"
              textAlign="center" fontSize={34} fontWeight="800" height={56} width={220} aria-label="Monto" className="movement-amount" enterKeyHint={touch ? "next" : "done"} />)
          )}
          {detailed && editing ? <Button title="Editar desglose" variant="secondary" onPress={() => modal.current?.(() => onOpenBreakdown(editing.id))} /> : null}
        </YStack>
        {!transactionId && (
          <XStack gap="$sm" flexWrap="wrap" alignItems="flex-start" justifyContent="center">
            {type === 'expense' && household ? <ReceiptScanner key={household.id} disabled={saving} onResult={applyReceipt} /> : null}
            <MovementDictation disabled={saving} onInterpret={applyDictation} />
          </XStack>
        )}
        {!!dictationReview && <Text role="status" color="$textSecondary" fontSize={13}>{dictationReview}</Text>}
        <XStack gap="$md" flexWrap="wrap">
          <YStack flex={1} minWidth={200} gap="$sm">
            <SectionLabel>{type === 'expense' ? 'Comercio' : 'Origen del ingreso'}</SectionLabel>
            <HistoryInput field="merchant" type={type} excludeId={operation?.id}
              decorate={(input) => receiptControl('merchant', input)} enterKeyHint={touch ? (detailed ? 'done' : 'next') : undefined} autoCapitalize="words" value={merchant} onChangeText={(value) => {
              markEdited('merchant')
              setMerchant(value)
            }} placeholder={type === 'expense' ? 'Ej. Supermercado' : 'Ej. Mi empresa'} aria-label="Comercio" />
          </YStack>
          {!detailed ? (
            <YStack flex={1} minWidth={200} gap="$sm">
              <SectionLabel>Concepto</SectionLabel>
              <HistoryInput field="concept" type={type} merchant={merchant} excludeId={operation?.id}
                decorate={(input) => receiptControl('concept', input)} enterKeyHint={touch ? "done" : undefined} autoCapitalize="sentences" value={concept} onChangeText={(value) => {
                markEdited('concept')
                setConcept(value)
              }} placeholder={type === 'expense' ? 'Ej. Despensa' : 'Ej. Sueldo y bono'} aria-label="Concepto" />
            </YStack>
          ) : null}
        </XStack>
      </FormSection>
      <FormSection title="Detalles">
        <OperationPaymentsEditor
          rows={payments} onChange={(rows) => {
            paymentEdited.current = true
            setPayments(rows)
            setPaymentReview(false)
          }} total={total} options={paymentOptions}
          methods={paymentMethods} income={type === 'income'} readOnly={existingPlan}
          breakdown={!detailed ? (
            <XStack alignItems="center" gap="$md" paddingVertical="$sm">
              <label htmlFor="requires-breakdown" style={{ flex: 1, cursor: 'pointer' }}>
                <Text fontSize={14} fontWeight="600" color="$text">Requiere desglose</Text>
              </label>
              <Switch id="requires-breakdown" unstyled width="$11" height="$6.5" minHeight="$6.5" borderRadius="$full" checked={requiresBreakdown} onCheckedChange={(checked) => {
                editedFields.current.add('breakdown')
                setRequiresBreakdown(checked)
              }}
                aria-label="Requiere desglose"
                backgroundColor={requiresBreakdown ? '$primary' : '$borderStrong'}
                borderColor={requiresBreakdown ? '$primary' : '$borderStrong'}
                borderWidth={1} padding={2} focusVisibleStyle={focusOutline}>
                <Switch.Thumb unstyled width="$5" height="$5" borderRadius="$full" backgroundColor="$white"
                  style={{ transition: 'transform var(--ui-control) ease' }} />
              </Switch>
            </XStack>
          ) : null}
          category={!detailed ? (
            <YStack gap="$sm">
              <SectionLabel>Categoría</SectionLabel>
              {receiptControl('category', <SearchSelect ariaLabel="Categoría" leadingIcon="pricetag" placeholder="Sin categoría"
                searchPlaceholder="Buscar categoría…" emptyMessage="No hay categorías para este tipo."
                options={categoryOptions} value={categoryId} onChange={(id) => {
                  markEdited('category')
                  setCategoryId(id)
                  setRequiresBreakdown(categories.find((category) => category.id === id)?.requires_breakdown ?? false)
                }} />)}
            </YStack>
          ) : null}
        />
        {paymentReview ? (
          <Text role="status" fontSize={13} color={palette.warningText}>El ticket no identifica un método de pago. Revisa la selección.</Text>
        ) : null}
        {requiresBreakdown && scanItems.length ? (
          <Text color="$textSecondary" fontSize={13}>Artículos detectados: {formatNumber(scanItems.length)}. Podrás revisarlos al agregar el movimiento.</Text>
        ) : hasMixedItems ? (
          <Button title="Desglosar artículos del ticket" variant="secondary" onPress={() => setRequiresBreakdown(true)} />
        ) : null}
        <YStack gap="$sm">
          <SectionLabel>Fecha</SectionLabel>
          {receiptControl('date', <DateField value={date} onChange={(value) => {
            markEdited('date')
            setDate(value)
          }} ariaLabel="Fecha" />)}
          {existingPlan ? (
            <Text fontSize={12} color="$textSecondary">Al cambiar la fecha se recalculan todas las parcialidades. Los abonos se conservan en el estado de cuenta donde se registraron.</Text>
          ) : null}
        </YStack>
        <YStack gap="$sm">
          <SectionLabel>Nota (opcional)</SectionLabel>
          {receiptControl('note', <MultilineInput value={note} onChangeText={value => { markEdited('note'); setNote(value) }}
            placeholder="Agrega una nota" aria-label="Nota" minHeight={80} />)}
        </YStack>
      </FormSection>
      </form>
    </Modal>
  )
}
