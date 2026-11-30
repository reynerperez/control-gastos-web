import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Switch, Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { DateField } from '@/components/ui/DateField'
import { FormError, FormSection, MultilineInput, SectionLabel, TextInput } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { SearchSelect, type SelectOption } from '@/components/ui/SearchSelect'
import { palette } from '@/constants/theme'
import { CSS_TRANSITION, focusOutline } from '@/constants/ui'
import { useTouchInput } from '@/hooks/useTouchInput'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useData } from '@/hooks/useData'
import type { AddTransactionInput, TransactionType } from '@/types'
import { createUuid } from '@/utils/createUuid'
import { getBestCreditCard, getStatementPeriod } from '@/utils/creditCardRecommendation'
import { formatCurrency, toISODate } from '@/utils/format'
import { formatPaymentMethodName, getPaymentMethodColor, getPaymentMethodIcon, getPaymentMethodLabel } from '@/utils/paymentMethod'
import { hasOperationBreakdown } from '@/utils/transactionBreakdown'
import { getCurrentCoords } from '@/utils/location'
import { OperationPaymentsEditor, amountInCents, resolvePaymentDrafts, type PaymentDraft } from './OperationPaymentsEditor'

type Props = {
  open: boolean
  transactionId?: string
  onClose: () => void
  onOpenBreakdown: (id: string) => void
}

export function TransactionFormModal({ open, ...props }: Props) {
  if (!open) return null
  return <TransactionFormDialog key={props.transactionId ?? 'nuevo'} {...props} />
}

const mobileSheetQuery = '(max-width: 767px), (pointer: coarse) and (max-height: 500px)'
const reducedMotionQuery = '(prefers-reduced-motion: reduce)'

function TransactionFormDialog({ transactionId, onClose: finishClose, onOpenBreakdown }: Omit<Props, 'open'>) {
  const formRef = useRef<HTMLFormElement>(null)
  const closing = useRef(false)
  const entrance = useRef<Animation | null>(null)
  const touch = useTouchInput()

  useLayoutEffect(() => {
    const shell = document.querySelector<HTMLElement>('.app-shell')
    if (!touch || !shell) return

    const previous = shell.inert
    const bounds = shell.getBoundingClientRect()
    shell.style.setProperty('--frozen-shell-height', bounds.height + 'px')
    shell.style.setProperty('--frozen-shell-top', bounds.top + 'px')
    shell.setAttribute('data-movement-open', '')
    shell.inert = true

    return () => {
      shell.inert = previous
      shell.removeAttribute('data-movement-open')
      shell.style.removeProperty('--frozen-shell-height')
      shell.style.removeProperty('--frozen-shell-top')
    }
  }, [touch])

  useLayoutEffect(() => {
    const form = formRef.current
    const amountInput = form?.querySelector<HTMLInputElement>('.movement-amount')
    amountInput?.focus({ preventScroll: true })
    const panel = form?.closest<HTMLElement>('.modal-panel')
    if (!panel || !window.matchMedia(mobileSheetQuery).matches ||
        window.matchMedia(reducedMotionQuery).matches) return
    const opensKeyboard = Boolean(amountInput) && window.matchMedia('(pointer: coarse)').matches
    const play = () => {
      if (!closing.current) {
        entrance.current = panel.animate([
          { transform: 'translateY(100%)' },
          { transform: 'translateY(0)' },
        ], { duration: 440, easing: 'cubic-bezier(0.22, 0.55, 0.38, 1)', fill: 'backwards' })
      }
      panel.removeAttribute('data-entrance-pending')
    }
    const viewport = window.visualViewport
    if (!opensKeyboard || !viewport) {
      play()
      return () => entrance.current?.cancel()
    }

    // Creamos la animación cuando el teclado ya dejó de redimensionar el área visible.
    panel.setAttribute('data-entrance-pending', '')
    let frame = 0
    const start = () => {
      window.clearTimeout(settleTimer)
      window.clearTimeout(deadline)
      viewport.removeEventListener('resize', schedule)
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(play)
      })
    }
    const schedule = () => {
      if (document.documentElement.clientHeight - viewport.height <= 100) return
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(start, 120)
    }
    let settleTimer: number | undefined
    const deadline = window.setTimeout(start, 500)
    viewport.addEventListener('resize', schedule)
    schedule()
    return () => {
      window.clearTimeout(settleTimer)
      window.clearTimeout(deadline)
      window.cancelAnimationFrame(frame)
      viewport.removeEventListener('resize', schedule)
      panel.removeAttribute('data-entrance-pending')
      entrance.current?.cancel()
    }
  }, [])

  const onClose = () => {
    if (closing.current) return
    const panel = formRef.current?.closest<HTMLElement>('.modal-panel')
    const overlay = panel?.closest<HTMLElement>('.modal-overlay')
    if (!panel || !overlay || !window.matchMedia(mobileSheetQuery).matches ||
        window.matchMedia(reducedMotionQuery).matches) return finishClose()
    closing.current = true
    const focused = document.activeElement
    if (panel.hasAttribute('data-entrance-pending')) {
      if (focused instanceof HTMLElement && panel.contains(focused)) focused.blur()
      return finishClose()
    }

    const start = getComputedStyle(panel).transform
    const panelHeight = panel.offsetHeight
    const bounds = overlay.getBoundingClientRect()
    const viewportBottom = Math.max(document.documentElement.clientHeight, bounds.bottom)
    const distance = panelHeight + viewportBottom - bounds.bottom
    // Conservamos la posición y altura de la hoja mientras se retira el teclado.
    overlay.style.setProperty('--visible-top', bounds.top + 'px')
    overlay.style.setProperty('--visible-height', bounds.height + 'px')
    overlay.setAttribute('data-exiting', '')
    entrance.current?.cancel()
    const animation = panel.animate(
      [{ transform: start }, { transform: `translateY(${distance}px)` }],
      { duration: 380, easing: 'cubic-bezier(0.42, 0, 0.72, 1)', fill: 'forwards' }
    )
    if (focused instanceof HTMLElement && panel.contains(focused)) focused.blur()
    animation.onfinish = finishClose
  }
  const { transactions, categories, paymentMethods, addTransaction, updateOperation, deleteTransaction } = useData()
  const { holidays } = useHolidays()
  const editing = transactions.find((item) => item.id === transactionId)
  const operation = editing?.operation
  const expectedVersion = useRef(operation?.version)
  const [requestId] = useState(createUuid)
  const [type, setType] = useState<TransactionType>(editing?.type ?? 'expense')
  const [amount, setAmount] = useState(String(operation?.amount ?? editing?.amount ?? ''))
  const [merchant, setMerchant] = useState(editing?.merchant ?? '')
  const [concept, setConcept] = useState(editing?.details?.[0]?.description ?? '')
  const [categoryId, setCategoryId] = useState<string | null>(editing?.details?.[0]?.category_id ?? null)
  const [date, setDate] = useState(editing?.date ?? toISODate(new Date()))
  const [note, setNote] = useState(editing?.note ?? '')
  const [requiresBreakdown, setRequiresBreakdown] = useState(!!editing && editing.breakdown_status !== 'not_required')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const bestMethod = getBestCreditCard(paymentMethods, holidays)?.method.id ?? paymentMethods[0]?.id ?? null
  const [payments, setPayments] = useState<PaymentDraft[]>(() => operation
    ? operation.transactions.map((payment) => ({
        key: payment.id, id: payment.id, methodId: payment.payment_method_id,
        amount: String(payment.amount), financed: payment.purchase_type === 'installments',
        installments: String(payment.installments_count ?? 3),
      }))
    : [{ key: createUuid(), methodId: bestMethod, amount: '', financed: false, installments: '3' }])
  useEffect(() => {
    if (!operation && bestMethod) setPayments((rows) => rows.map((row, index) =>
      index === 0 && !row.methodId ? { ...row, methodId: bestMethod } : row))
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
  const categoryOptions = categories.filter((category) => category.type === type).map((category) => ({
    id: category.id, label: category.name, icon: category.icon, color: category.color,
  }))
  const paymentReady = resolvedPayments.every((payment) => paymentMethods.some((method) => method.id === payment.method_id) &&
    Number.isFinite(payment.amount) && payment.amount > 0 &&
    (payment.purchase_type !== 'installments' || (Number.isInteger(payment.installments_count) &&
      payment.installments_count! >= 2 && payment.installments_count! <= 60)))
  const canSave = !!date && Number.isFinite(total) && total > 0 && paymentReady &&
    (merchant.trim().length > 0 || concept.trim().length > 0)

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType)
    setCategoryId(null)
    setRequiresBreakdown(false)
    if (nextType === 'income') setPayments((rows) => rows.map((row) => ({ ...row, financed: false })))
  }

  const onSave = async () => {
    if (!canSave || saving) return
    setError(null)
    setSaving(true)
    try {
      const charges = resolvedPayments.map((payment) => {
        const stored = operation?.transactions.find((item) => item.id === payment.id)
        const period = payment.purchase_type === 'installments'
          ? getStatementPeriod(date, paymentMethods.find((method) => method.id === payment.method_id)!, holidays)
          : null
        if (payment.purchase_type === 'installments' && !period && !stored?.installments_start_date) {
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
      if (operation) await updateOperation(operation.id, payload, charges, expectedVersion.current)
      else await addTransaction(payload, charges, requestId)
      onClose()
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
      onClose()
    } catch (cause) {
      setError((cause as Error).message)
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={editing ? 'Editar operación' : 'Nuevo movimiento'}
      width={640}
      footer={
        <YStack gap="$sm">
          {error ? <FormError>{error}</FormError> : null}
          {deleteConfirm ? (
            <YStack gap="$sm">
              <Text fontSize={13} color="$text">Se eliminarán la operación y todos sus pagos.{requiresBreakdown ? ' También se eliminará su desglose.' : ''}</Text>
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
      <form ref={formRef} className="movement-form" onSubmit={event => event.preventDefault()}
        onKeyDownCapture={event => {
          if (!touch || event.key !== 'Enter' || event.nativeEvent.isComposing ||
              !(event.target instanceof HTMLInputElement) || event.target.type !== 'text') return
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
        {!editing ? (
          <XStack gap="$xs" padding={3} borderRadius="$md" borderWidth={1} borderColor="$border" backgroundColor="$background"
            role="radiogroup" aria-label="Tipo de movimiento">
            {(['expense', 'income'] as const).map((option) => {
              const active = type === option
              const activeColor = option === 'expense' ? palette.expense : palette.income
              return (
                <XStack key={option} flex={1} height={36} borderRadius="$sm" borderWidth={1}
                  borderColor={active ? activeColor + '66' : 'transparent'} alignItems="center" justifyContent="center"
                  cursor="pointer" style={{ transition: CSS_TRANSITION }} pressStyle={{ opacity: 0.8 }}
                  backgroundColor={active ? activeColor + '1F' : 'transparent'} focusVisibleStyle={focusOutline}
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
        ) : null}
        <YStack gap="$sm" alignItems="center">
          <SectionLabel>{payments.length > 1 ? 'Total de la operación' : 'Monto'}</SectionLabel>
          {detailed || existingPlan ? <Text fontSize={32} fontWeight="800" color="$text">{formatCurrency(total / 100)}</Text> : (
            <TextInput value={amount} onChangeText={setAmount} placeholder="0.00" inputMode="decimal"
              textAlign="center" fontSize={34} fontWeight="800" height={56} width={220} aria-label="Monto" className="movement-amount" enterKeyHint={touch ? "next" : "done"} />
          )}
          {detailed && editing ? <Button title="Editar desglose" variant="secondary" onPress={() => onOpenBreakdown(editing.id)} /> : null}
        </YStack>
        <XStack gap="$md" flexWrap="wrap">
          <YStack flex={1} minWidth={200} gap="$sm">
            <SectionLabel>{type === 'expense' ? 'Comercio' : 'Origen del ingreso'}</SectionLabel>
            <TextInput enterKeyHint={touch ? (detailed ? 'done' : 'next') : undefined} autoCapitalize="words" value={merchant} onChangeText={setMerchant} placeholder={type === 'expense' ? 'Ej. Supermercado' : 'Ej. Mi empresa'} aria-label="Comercio" />
          </YStack>
          {!detailed ? (
            <YStack flex={1} minWidth={200} gap="$sm">
              <SectionLabel>Concepto</SectionLabel>
              <TextInput enterKeyHint={touch ? "done" : undefined} autoCapitalize="sentences" value={concept} onChangeText={setConcept} placeholder={type === 'expense' ? 'Ej. Despensa' : 'Ej. Sueldo y bono'} aria-label="Concepto" />
            </YStack>
          ) : null}
        </XStack>
      </FormSection>
      <FormSection title="Detalles">
        <OperationPaymentsEditor
          rows={payments} onChange={setPayments} total={total} options={paymentOptions}
          methods={paymentMethods} income={type === 'income'} readOnly={existingPlan}
          breakdown={!detailed ? (
            <XStack alignItems="center" gap="$md" paddingVertical="$sm">
              <label htmlFor="requires-breakdown" style={{ flex: 1, cursor: 'pointer' }}>
                <Text fontSize={14} fontWeight="600" color="$text">Requiere desglose</Text>
              </label>
              <Switch id="requires-breakdown" unstyled width="$11" height="$6.5" minHeight="$6.5" borderRadius="$full" checked={requiresBreakdown} onCheckedChange={setRequiresBreakdown}
                aria-label="Requiere desglose"
                backgroundColor={requiresBreakdown ? '$primary' : '$borderStrong'}
                borderColor={requiresBreakdown ? '$primary' : '$borderStrong'}
                borderWidth={1} padding={2} focusVisibleStyle={focusOutline}>
                <Switch.Thumb unstyled width="$5" height="$5" borderRadius="$full" backgroundColor="$white"
                  style={{ transition: 'transform 160ms ease' }} />
              </Switch>
            </XStack>
          ) : null}
          category={!detailed ? (
            <YStack gap="$sm">
              <SectionLabel>Categoría</SectionLabel>
              <SearchSelect ariaLabel="Categoría" leadingIcon="pricetag" placeholder="Sin categoría"
                searchPlaceholder="Buscar categoría…" emptyMessage="No hay categorías para este tipo."
                options={categoryOptions} value={categoryId} onChange={(id) => {
                  setCategoryId(id)
                  setRequiresBreakdown(categories.find((category) => category.id === id)?.requires_breakdown ?? false)
                }} />
            </YStack>
          ) : null}
        />
        <YStack gap="$sm">
          <SectionLabel>Fecha</SectionLabel>
          {existingPlan ? <Text color="$text">{date.split('-').reverse().join('/')}</Text> : <DateField value={date} onChange={setDate} ariaLabel="Fecha" />}
        </YStack>
        <YStack gap="$sm">
          <SectionLabel>Nota (opcional)</SectionLabel>
          <MultilineInput value={note} onChangeText={setNote} placeholder="Agrega una nota" aria-label="Nota" minHeight={80} />
        </YStack>

      </FormSection>
      </form>
    </Modal>
  )
}
