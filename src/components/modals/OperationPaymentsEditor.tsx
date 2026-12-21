import { palette } from '@/constants/webTheme'
import { groupAmountInput, normalizeAmountInput } from '@/utils/amountInput'
import { useId, type ReactNode } from 'react'
import { Switch, Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { SectionLabel, TextInput } from '@/components/ui/Field'
import { SearchSelect, type SelectOption } from '@/components/ui/SearchSelect'
import { AppIcon } from '@/components/ui/Icon'
import type { PaymentMethod, SplitPayment } from '@/types'
import { createUuid } from '@/utils/createUuid'
import { formatCurrency } from '@/utils/format'
import { isFinancedPaymentMethod } from '@/utils/paymentMethod'
import { splitAmount } from '@/utils/installments'
import { CONTROL_HEIGHT, focusOutline } from '@/constants/ui'

import { ReceiptControl } from './ReceiptControl'

export type PaymentDraft = {
  key: string
  id?: string
  methodId: string | null
  amount: string
  installments: string
  financed: boolean
  receiptLabel?: string
  explicitAmount?: boolean
  amountSuggested?: boolean
  methodSuggested?: boolean
}

export const amountInCents = (text: string) => {
  const normalized = normalizeAmountInput(text)
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) return Number.NaN
  return Math.round(Number(normalized) * 100)
}

export function resolvePaymentDrafts(rows: PaymentDraft[], total: number): SplitPayment[] {
  const explicit = rows.map((row, index) =>
    rows.length > 1 && (index < rows.length - 1 || row.explicitAmount) ? amountInCents(row.amount) : null)
  const remaining = total - explicit.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)
  return rows.map((row, index) => ({
    id: row.id, method_id: row.methodId ?? '',
    amount: (explicit[index] ?? remaining) / 100,
    purchase_type: row.financed ? 'installments' : 'one_time',
    installments_count: row.financed ? Number(row.installments) : null,
  }))
}

export function OperationPaymentsEditor({ rows, onChange, total, options, methods, income, readOnly, category, breakdown }: {
  rows: PaymentDraft[]
  onChange: (rows: PaymentDraft[]) => void
  total: number
  options: SelectOption[]
  methods: PaymentMethod[]
  income: boolean
  readOnly: boolean
  category?: ReactNode
  breakdown?: ReactNode
}) {
  const split = rows.length > 1
  const resolved = resolvePaymentDrafts(rows, total)
  const validAmounts = resolved.every((payment) => Number.isFinite(payment.amount) && payment.amount > 0)
  const patch = (index: number, value: Partial<PaymentDraft>) =>
    onChange(rows.map((row, position) => position === index ? { ...row, ...value } : row))

  const addPayment = () => {
    const drafts = rows.map((row, index) => ({ ...row, financed: false, amount: index === rows.length - 1 && !row.explicitAmount ? '' : row.amount }))
    onChange([...drafts, { key: createUuid(), methodId: null, amount: '', financed: false, installments: '3' }])
  }

  const row = rows[0]
  const method = methods.find((item) => item.id === row.methodId)
  const index = 0
  const installments = Number(row.installments)
  const preview = row.financed && validAmounts && Number.isInteger(installments) && installments >= 2 && installments <= 60
    ? splitAmount(resolved[0].amount, installments) : []
  const financed = rows.some((payment) => payment.financed)
  const canFinance = !income && isFinancedPaymentMethod(method?.type)

  const paymentSelect = (payment: PaymentDraft, position: number, label: string) => (
    <YStack gap="$xs" minWidth={0}>
      {readOnly ? <Text color="$text">{methods.find(item => item.id === payment.methodId)?.name ?? 'Sin medio de pago'}</Text> : (
        <ReceiptControl selector suggested={payment.methodSuggested}>
          <SearchSelect ariaLabel={label} leadingIcon="card-outline"
            placeholder="Seleccionar…" searchPlaceholder="Buscar método…"
            emptyMessage="No hay otros métodos disponibles."
            options={options.filter(option => option.id === payment.methodId || !rows.some(other => other.methodId === option.id))}
            value={payment.methodId} onChange={(methodId) => patch(position, {
              methodId, methodSuggested: false, receiptLabel: undefined,
              financed: payment.financed && isFinancedPaymentMethod(methods.find(item => item.id === methodId)?.type),
            })} />
        </ReceiptControl>
      )}
    </YStack>
  )

  return (
    <YStack gap="$md">
      {category || !split ? (
        <XStack gap="$md" flexWrap="wrap">
          {category ? <YStack flex={1} minWidth={180}>{category}</YStack> : null}
          {!split ? (
            <YStack flex={1} minWidth={180} gap="$sm">
              <SectionLabel>Método de pago</SectionLabel>
              {paymentSelect(row, 0, 'Método de pago')}
              {!row.methodId && row.receiptLabel ? <Text color="$textSecondary" fontSize={12}>{row.receiptLabel}</Text> : null}
            </YStack>
          ) : null}
        </XStack>
      ) : null}
      <YStack gap="$xs" role="group" aria-label="Opciones del movimiento">
        {breakdown}
        <PaymentSwitch label="Dividir pago" checked={split}
          disabled={readOnly || financed || (!split && methods.length < 2)}
          reason={readOnly ? 'Pagos bloqueados por el plan MSI.' : financed ? 'Desactiva meses sin intereses para dividir.' : methods.length < 2 ? 'Agrega otro método de pago para dividir.' : undefined}
          onChange={(checked) => {
            if (checked) addPayment()
            else onChange([{ ...rows[0], amount: '', financed: false, explicitAmount: false, amountSuggested: false }])
          }} />
        {canFinance ? (
          <PaymentSwitch label="Comprar a meses sin intereses" checked={row.financed}
            disabled={readOnly || split}
            reason={readOnly ? 'Plan MSI existente.' : split ? 'Desactiva dividir pago para usar meses sin intereses.' : undefined}
            onChange={(financed) => patch(0, { financed })} />
        ) : null}
      </YStack>
      {split ? (
      <YStack gap="$md" padding="$md" borderRadius="$md" borderWidth={1}
        borderColor="$border" backgroundColor="$background" role="group" aria-label="Pago dividido">
        <SectionLabel>Pago dividido</SectionLabel>
        {rows.map((row, index) => {
          const remainder = index === rows.length - 1 && !row.explicitAmount
          const payment = resolved[index]
          const paymentLabel = index === 0 ? 'Método de pago' : index === 1 ? 'Segundo método de pago' : `Método de pago ${index + 1}`
          const removePayment = () => onChange(rows.filter((_, position) => position !== index))
          return (
            <YStack key={row.key} gap="$sm"
              borderTopWidth={index ? 1 : 0} borderTopColor="$border" paddingTop={index ? '$md' : 0}>
              <XStack alignItems="center" justifyContent="space-between" gap="$sm">
                <Text color="$text" fontSize={14} fontWeight="700">Pago {index + 1}</Text>
                {!readOnly ? (
                  <XStack role="button" tabIndex={0} width="$8" height="$8"
                    alignItems="center" justifyContent="center" borderRadius="$sm" cursor="pointer"
                    hoverStyle={{ backgroundColor: '$surfaceHover' }} focusVisibleStyle={focusOutline}
                    aria-label={`Quitar pago ${index + 1}`}
                    onPress={removePayment}
                    onKeyDown={(event) => {
                      const key = (event as unknown as { key?: string }).key
                      if (key === 'Enter' || key === ' ') {
                        event.preventDefault()
                        removePayment()
                      }
                    }}>
                    <AppIcon name="close" size={16} />
                  </XStack>
                ) : null}
              </XStack>
              <XStack gap="$sm" alignItems="flex-start" flexWrap="wrap">
                <YStack flexBasis={156} flexGrow={3} flexShrink={1} minWidth={0} gap="$xs">
                  <SectionLabel>Método de pago</SectionLabel>
                  {paymentSelect(row, index, paymentLabel)}
                </YStack>
                <YStack flexBasis={104} flexGrow={1} flexShrink={1} minWidth={0} gap="$xs">
                  <SectionLabel>{remainder ? 'Restante' : 'Importe'}</SectionLabel>
                  {remainder || readOnly ? (
                    <YStack height={CONTROL_HEIGHT} justifyContent="center" paddingHorizontal="$sm"
                      borderWidth={1} borderColor="$border" borderRadius="$md">
                      <Text fontSize={15} fontWeight="700" color={validAmounts ? '$text' : palette.warningText} numberOfLines={1}
                        aria-label={`Importe del pago ${index + 1}`}>
                        {Number.isFinite(payment.amount) ? formatCurrency(payment.amount) : '—'}
                      </Text>
                    </YStack>
                  ) : (
                    <ReceiptControl suggested={row.amountSuggested}>
                      <TextInput value={row.amount} onChangeText={(amount) => patch(index, { amount, amountSuggested: false })}
                        onBlur={() => patch(index, { amount: groupAmountInput(row.amount) })}
                        placeholder="0.00" inputMode="decimal"
                        aria-label={index === 0 ? 'Importe del primer pago' : `Importe del pago ${index + 1}`} />
                    </ReceiptControl>
                  )}
                </YStack>
              </XStack>
              {!row.methodId && row.receiptLabel ? <Text color="$textSecondary" fontSize={12}>{row.receiptLabel}</Text> : null}
              {readOnly && row.financed ? <Text color="$textSecondary" fontSize={12}>{row.installments} meses sin intereses</Text> : null}
            </YStack>
          )
        })}
        {!readOnly && rows.length < methods.length ? (
          <XStack alignSelf="flex-start">
            <Button title="Agregar otro medio de pago" variant="ghost" size="sm" onPress={addPayment} />
          </XStack>
        ) : null}
        {rows.some(row => !row.methodId) ? (
          <Text fontSize={12} color={palette.warningText}>Selecciona el método de cada pago pendiente.</Text>
        ) : null}
        {rows.some(row => row.explicitAmount) && !validAmounts ? (
          <Text fontSize={12} color={palette.warningText}>Completa los importes de los pagos pendientes.</Text>
        ) : validAmounts && Number.isFinite(total) &&
          resolved.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0) !== total ? (
          <Text fontSize={12} color={palette.warningText}>Revisa el reparto. Los importes deben sumar el total del ticket.</Text>
        ) : resolved.some((payment) => Number.isFinite(payment.amount) && payment.amount <= 0) ? (
          <Text fontSize={12} color={palette.warningText}>Cada pago debe ser mayor a cero.</Text>
        ) : null}
        {readOnly ? <Text fontSize={12} color="$textSecondary">El importe, la tarjeta y el plazo del plan MSI se conservan.</Text> : null}
      </YStack>
      ) : row.financed ? (
        <XStack id={`installments-${row.key}`} role="group"
          aria-label={`Plan de parcialidades del pago ${index + 1}`}
          alignItems="center" gap="$lg" flexWrap="wrap" padding="$md"
          backgroundColor="$background" borderWidth={1} borderColor="$border" borderRadius="$md">
          <YStack gap="$xs" width={100}>
            <SectionLabel>Parcialidades</SectionLabel>
            {readOnly ? <Text color="$text">{row.installments}</Text> : (
              <TextInput value={row.installments} onChangeText={(installments) => patch(index, { installments })}
                inputMode="numeric" placeholder="3" aria-label={index === 0 ? 'Número de parcialidades' : `Parcialidades del pago ${index + 1}`} />
            )}
          </YStack>
          <YStack gap="$xs" flex={1}>
            <SectionLabel>Pago mensual</SectionLabel>
            <Text fontSize={17} fontWeight="700" color="$text">{preview.length ? formatCurrency(preview[0]) : '—'}</Text>
          </YStack>
        </XStack>
      ) : null}
    </YStack>
  )
}

function PaymentSwitch({ label, checked, disabled, reason, onChange }: {
  label: string
  checked: boolean
  disabled: boolean
  reason?: string
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <XStack gap="$md" alignItems="center" paddingVertical="$sm">
      <YStack flex={1} gap="$xs">
        <label htmlFor={id} style={{ cursor: disabled ? 'default' : 'pointer' }}>
          <Text fontSize={14} fontWeight="600" color={disabled ? '$textSecondary' : '$text'}>{label}</Text>
        </label>
        {reason ? <Text id={id + '-reason'} fontSize={12} color="$textSecondary">{reason}</Text> : null}
      </YStack>
      <Switch id={id} unstyled width="$11" height="$6.5" minHeight="$6.5" borderRadius="$full"
        checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={label}
        aria-describedby={reason ? id + '-reason' : undefined}
        backgroundColor={checked ? '$primary' : '$borderStrong'}
        borderColor={checked ? '$primary' : '$borderStrong'} opacity={disabled ? 0.5 : 1}
        borderWidth={1} padding={2} flexShrink={0} focusVisibleStyle={focusOutline}>
        <Switch.Thumb unstyled width="$5" height="$5" borderRadius="$full" backgroundColor="$white"
          style={{ transition: 'transform var(--ui-control) ease' }} />
      </Switch>
    </XStack>
  )
}
