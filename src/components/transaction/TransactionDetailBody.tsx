import { palette, getPaymentMethodColor, translucent } from '@/constants/webTheme'
import { useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { formatPaymentMethodName, getPaymentMethodLabel, getPaymentMethodIcon } from '@/utils/paymentMethod'
import { BorderedView } from '@/components/ui/BorderedStack'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { BreakdownCount, MovementCategoryBadge } from '@/components/transaction/MovementSummary'
import { HistoryInput } from '@/components/ui/HistoryInput'
import { AppIcon } from '@/components/ui/Icon'
import type { SelectOption } from '@/components/ui/SearchSelect'
import { inlineFocusLine } from '@/constants/ui'
import { useAuth } from '@/contexts/AuthContext'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useModals } from '@/contexts/ModalsContext'
import { getTransactionBreakdown } from '@/utils/transactionBreakdown'
import { getMovementPresentation } from '@/utils/movementPresentation'
import { useData } from '@/hooks/useData'
import type { TransactionEditController } from '@/hooks/useTransactionEdit'
import type {
  Transaction,
} from '@/types'
import { formatCurrency, formatDateLabel, formatNumber, toISODate } from '@/utils/format'
import { getInstallmentPlan } from '@/utils/installments'
import { getTransactionAuthorName } from '@/utils/transactionAuthor'
import {
  InlineAmountField,
  InlineDateField,
  InlineNoteField,
  InlineRow,
  InlineSelectField,
  InlineTypeField,
} from '@/components/transaction/InlineFields'
import { activateInlineField } from '@/utils/inlineFocus'

const NO_CATEGORY_ID = '__sin_categoria__'

const paymentMethodColor = getPaymentMethodColor

const paymentMethodLabel = getPaymentMethodLabel

/**
 * Cuerpo del detalle, compartido por la página y el side peek.
 *
 * Los controles se renderizan siempre. En modo bloqueado son `readOnly` y no
 * muestran hover; al desbloquear siguen ocupando exactamente el mismo espacio.
 */
export function TransactionDetailBody({
  transaction,
  edit,
}: {
  transaction: Transaction
  edit: TransactionEditController
}) {
  const { user } = useAuth()
  const { holidays } = useHolidays()
  const { categories, paymentMethods, householdMembers, cardStatements } = useData()
  const { openBreakdown, openTransactionForm } = useModals()
  const [openInlineSelect, setOpenInlineSelect] = useState<
    'category' | 'paymentMethod' | null
  >(null)

  const isPending = transaction.breakdown_status === 'pending'
  const primary = transaction.details?.[0]
  const { title, category, categoryLabel, breakdown } = getMovementPresentation(transaction)
  const details = breakdown?.details ?? getTransactionBreakdown(transaction)
  const plan = getInstallmentPlan(
    transaction,
    transaction.payment_method,
    new Date(),
    holidays,
    cardStatements
  )
  const authorName = getTransactionAuthorName(
    transaction.user_id,
    user,
    householdMembers
  )

  const type = transaction.type
  const selectedMethod =
    paymentMethods.find((method) => method.id === edit.draft.paymentMethodId) ??
    null
  const selectedCategory =
    categories.find((category) => category.id === edit.draft.categoryId) ?? null

  const categoryOptions: SelectOption[] = [
    {
      id: NO_CATEGORY_ID,
      label: 'Sin categoría',
      icon: 'pricetag',
      color: palette.muted,
    },
    ...categories
      .filter((category) => category.type === type && (!category.archived || category.id === edit.draft.categoryId))
      .map((category) => ({
        id: category.id,
        label: category.name,
        icon: category.icon,
        color: category.color,
      })),
  ]

  const paymentOptions: SelectOption[] = paymentMethods.map((method) => ({
    id: method.id,
    label: formatPaymentMethodName(method),
    icon: getPaymentMethodIcon(method.type),
    color: paymentMethodColor(method.type),
    hint: paymentMethodLabel(method.type),
  }))

  const setCategory = (value: string | null) => {
    edit.setField('categoryId', value === NO_CATEGORY_ID ? null : value)
  }

  const openBreakdownSafely = () => {
    if (edit.saving) return
    if (edit.unlocked) {
      if (
        edit.dirty &&
        !window.confirm('¿Descartar los cambios sin guardar antes de editar el desglose?')
      ) {
        return
      }
      edit.cancel()
    }
    openBreakdown(transaction.id)
  }

  return (
    <YStack gap="$lg">
      {/* Encabezado con monto, tipo y fecha */}
      <Card gap="$sm">
        {breakdown ? (
          <XStack alignItems="center" gap="$sm">
            <CategoryIcon icon={category.icon} color={category.color} categories={breakdown.categories} />
            <YStack flex={1} minWidth={0} gap="$xs">
              <XStack alignItems="baseline" gap="$xs">
                <Text fontSize={16} fontWeight="800" color="$text" numberOfLines={1} flexShrink={1}>
                  {title}
                </Text>
                <BreakdownCount count={details.length} />
              </XStack>
              <YStack alignSelf="flex-start" maxWidth="100%">
                <MovementCategoryBadge color={category.color} label={categoryLabel} />
              </YStack>
            </YStack>
          </XStack>
        ) : null}
        <YStack alignItems="center" gap="$sm" paddingVertical="$md">
          <InlineTypeField value={type} />

          <InlineAmountField
            value={edit.draft.amount}
            onChange={(value) => edit.setField('amount', value)}
            editable={edit.unlocked && edit.fields.amount}
            type={type}
          />

          {plan ? (
            <Text fontSize={11} color="$tabIconDefault">
              Monto total de la compra
            </Text>
          ) : null}

          <InlineDateField
            value={edit.draft.date}
            onChange={(value) => edit.setField('date', value)}
            editable={edit.unlocked && edit.fields.date}
          />

          {isPending ? (
            <XStack alignItems="center" gap="$xs">
              <AppIcon name="time" size={14} color={palette.warning} />
              <Text
                fontSize={12}
                fontWeight="800"
                textTransform="uppercase"
                letterSpacing={0.5}
                color={palette.warningText}>
                Pendiente de desglosar
              </Text>
            </XStack>
          ) : null}
          {plan ? (
            <XStack
              alignItems="center"
              gap="$xs"
              paddingHorizontal="$md"
              paddingVertical="$xs"
              borderRadius="$full"
              backgroundColor={translucent(palette.primary, 9)}
              borderWidth={1}
              borderColor={translucent(palette.primary, 27)}>
              <AppIcon name="card" size={13} color={getPaymentMethodColor(selectedMethod?.type ?? 'credit')} />
              <Text fontSize={11} fontWeight="800" color="$primary">
                Compra a {plan.count} MSI · {plan.paidCount}/{plan.count} pagadas
              </Text>
            </XStack>
          ) : null}
        </YStack>
      </Card>

      {/* Plan de Meses Sin Intereses */}
      {plan ? (
        <BorderedView borderRadius="$lg" backgroundColor="$card" padding="$lg" gap="$md">
          <XStack alignItems="center" gap="$xs">
            <AppIcon name="card" size={16} color={getPaymentMethodColor(selectedMethod?.type ?? 'credit')} />
            <Text fontSize={13} fontWeight="700" color="$tabIconDefault">
              Plan de Meses Sin Intereses
            </Text>
          </XStack>
          <XStack flexWrap="wrap" gap="$lg">
            <SummaryStat
              label="Parcialidad mensual"
              value={formatCurrency(plan.installments[0]?.amount ?? 0)}
            />
            <SummaryStat
              label="Saldo restante"
              value={formatCurrency(plan.remainingAmount)}
              color={plan.remainingAmount > 0 ? palette.expense : palette.income}
            />
            <SummaryStat
              label="Próximo pago"
              value={
                plan.nextInstallment
                  ? formatCurrency(plan.nextInstallment.amount) +
                    ' · ' +
                    plan.nextInstallment.dueDate.toLocaleDateString('es-MX', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : plan.settled
                    ? 'Liquidado'
                    : 'Concluido'
              }
            />
          </XStack>
          <Text fontSize={11} color="$tabIconDefault">
            El monto superior es el total de la compra. Cada parcialidad se cuenta en su
            mes de pago; la primera vence el{' '}
            {plan.installments[0]
              ? formatDateLabel(toISODate(plan.installments[0].dueDate))
              : '—'}
            . El plan no se edita aquí: elimina el movimiento si necesitas recrearlo.
          </Text>
        </BorderedView>
      ) : null}

      {/* Información general */}
      <BorderedView borderRadius="$lg" backgroundColor="$card" overflow="hidden">
        <InlineRow
          icon="pricetag"
          label="Categoría"
          first
          active={edit.unlocked && openInlineSelect === 'category'}
          editable={edit.unlocked && edit.fields.category}
          cursor="pointer"
          iconNode={
            <CategoryIcon
              icon={selectedCategory?.icon ?? 'pricetag'}
              color={selectedCategory?.color ?? palette.muted}
              size={32}
            />
          }>
          <InlineSelectField
            options={categoryOptions}
            value={edit.draft.categoryId}
            onChange={setCategory}
            placeholder="Sin categoría"
            ariaLabel="Categoría"
            emptyMessage="No hay categorías para este tipo."
            leadingIcon="pricetag"
            editable={edit.unlocked && edit.fields.category}
            onOpenChange={(open) =>
              setOpenInlineSelect(open ? 'category' : null)
            }
          />
        </InlineRow>

        {edit.fields.description || primary?.description ? (
          <InlineRow
            icon="text-outline"
            label="Concepto"
            editable={edit.unlocked && edit.fields.description}
            cursor="text">
            <HistoryInput
              inline
              field="concept"
              type={type}
              merchant={edit.draft.merchant}
              excludeId={transaction.operation_id}
              value={edit.draft.description}
              onChangeText={(value) => edit.setField('description', value)}
              placeholder="Sin concepto"
              aria-label="Concepto"
              readOnly={!edit.unlocked || !edit.fields.description}
            />
          </InlineRow>
        ) : null}

        <InlineRow
          icon="storefront-outline"
          label={type === 'income' ? 'Origen del ingreso' : 'Comercio'}
          editable={edit.unlocked}
          cursor="text">
          <HistoryInput
            inline
            field="merchant"
            type={type}
            excludeId={transaction.operation_id}
            value={edit.draft.merchant}
            onChangeText={(value) => edit.setField('merchant', value)}
            placeholder="Sin comercio"
            aria-label="Comercio"
            readOnly={!edit.unlocked}
          />
        </InlineRow>

        <InlineRow
          icon={getPaymentMethodIcon(selectedMethod?.type ?? 'cash')}
          label="Método de pago"
          active={edit.unlocked && openInlineSelect === 'paymentMethod'}
          editable={edit.unlocked && edit.fields.paymentMethod}
          cursor="pointer"
          iconNode={
            <CategoryIcon
              icon={getPaymentMethodIcon(selectedMethod?.type ?? 'cash')}
              color={paymentMethodColor(selectedMethod?.type ?? 'cash')}
              size={32}
            />
          }>
          <InlineSelectField
            options={paymentOptions}
            value={edit.draft.paymentMethodId}
            onChange={(value) => edit.setField('paymentMethodId', value)}
            placeholder="Sin método"
            ariaLabel="Método de pago"
            emptyMessage="No hay métodos de pago."
            leadingIcon="card-outline"
            editable={edit.unlocked && edit.fields.paymentMethod}
            onOpenChange={(open) =>
              setOpenInlineSelect(open ? 'paymentMethod' : null)
            }
          />
        </InlineRow>

        <InfoRow
          icon="person-outline"
          label="Registrado por"
          value={authorName}
          isLast
        />
      </BorderedView>

      {/* Nota: siempre visible para que desbloquear no agregue una fila */}
      <BorderedView borderRadius="$lg" backgroundColor="$card" padding="$lg">
        <YStack
          className={edit.unlocked ? 'inline-field is-editable' : 'inline-field'}
          gap="$xs"
          borderRadius="$md"
          padding="$xs"
          style={{ transition: 'var(--ui-transition)' }}
          hoverStyle={edit.unlocked ? { backgroundColor: '$surfaceHover' } : undefined}
          focusWithinStyle={
            edit.unlocked
              ? { backgroundColor: '$surfaceHover', ...inlineFocusLine }
              : undefined
          }
          onPress={edit.unlocked ? activateInlineField : undefined}>
          <XStack alignItems="center" gap="$xs">
            <AppIcon
              name="chatbubble-ellipses-outline"
              size={16}
              color={palette.muted}
            />
            <Text fontSize={13} fontWeight="700" color="$tabIconDefault">
              Nota
            </Text>
          </XStack>
          <InlineNoteField
            value={edit.draft.note}
            onChange={(value) => edit.setField('note', value)}
            editable={edit.unlocked}
          />
        </YStack>
      </BorderedView>

      {transaction.operation ? (
        <BorderedView borderRadius="$lg" backgroundColor="$card" padding="$lg" gap="$md">
          <Text fontSize={14} fontWeight="700" color="$text">Pagos de la operación</Text>
          <Text fontSize={13} color="$textSecondary">Total {formatCurrency(transaction.operation.amount)}</Text>
          {transaction.operation.transactions.map((payment) => (
            <XStack key={payment.id} alignItems="center" justifyContent="space-between" gap="$sm">
              <Text fontSize={13} color="$textSecondary">{payment.payment_method?.name ?? 'Medio de pago'}{payment.id === transaction.id ? ' · Este movimiento' : ''}</Text>
              <Text fontSize={14} fontWeight="700" color="$text">{formatCurrency(payment.amount)}</Text>
            </XStack>
          ))}
          <Button title="Editar operación y pagos" variant="secondary" onPress={() => openTransactionForm(transaction.id)} />
        </BorderedView>
      ) : null}
      {/* Desglose */}
      {breakdown || isPending ? (
        <BorderedView borderRadius="$lg" backgroundColor="$card" padding="$lg" gap="$md">
          <XStack alignItems="center" justifyContent="space-between">
            <XStack alignItems="center" gap="$xs">
              <AppIcon name="receipt-outline" size={16} color={palette.muted} />
              <Text fontSize={13} fontWeight="700" color="$tabIconDefault">
                {(transaction.operation?.transactions.length ?? 0) > 1 ? 'Desglose compartido' : `Desglose (${formatNumber(details.length)} ${details.length === 1 ? 'ítem' : 'ítems'})`}
              </Text>
            </XStack>
            {isPending ? (
              <Text
                fontSize={13}
                fontWeight="800"
                color={palette.warningText}
                cursor="pointer"
                pressStyle={{ opacity: 0.7 }}
                role="button" tabIndex={0} aria-label={isPending ? 'Desglosar operación' : 'Editar desglose de la operación'}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openBreakdownSafely() }
                }}
                onPress={openBreakdownSafely}>
                {(transaction.operation?.transactions.length ?? 0) > 1 ? 'Desglosar ticket' : 'Desglosar'}
              </Text>
            ) : (
              <Text
                fontSize={13}
                fontWeight="800"
                color="$primary"
                cursor="pointer"
                pressStyle={{ opacity: 0.7 }}
                role="button" tabIndex={0} aria-label={isPending ? 'Desglosar operación' : 'Editar desglose de la operación'}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openBreakdownSafely() }
                }}
                onPress={openBreakdownSafely}>
                {(transaction.operation?.transactions.length ?? 0) > 1 ? 'Abrir ticket' : 'Editar ítems'}
              </Text>
            )}
          </XStack>

          {breakdown
            ? details.map((detail) => (
                <XStack key={detail.id} alignItems="center" gap="$md">
                  <CategoryIcon
                    icon={detail.category?.icon ?? 'pricetag'}
                    color={detail.category?.color ?? palette.muted}
                    size={28}
                  />
                  <YStack flex={1} minWidth={0}>
                    <Text fontSize={14} fontWeight="600" color="$text" numberOfLines={1}>
                      {detail.description || detail.category?.name || 'Ítem'}
                    </Text>
                    <Text fontSize={12} color="$tabIconDefault">
                      {formatNumber(detail.quantity)} × {formatCurrency(detail.unit_price)}
                    </Text>
                  </YStack>
                  <Text fontSize={14} fontWeight="700" color="$text">
                    {formatCurrency(detail.quantity * detail.unit_price)}
                  </Text>
                </XStack>
              ))
            : null}
        </BorderedView>
      ) : null}

      {/* Ubicación */}
      {transaction.latitude != null && transaction.longitude != null ? (
        <BorderedView borderRadius="$lg" backgroundColor="$card" padding="$lg" gap="$sm">
          <XStack alignItems="center" gap="$xs">
            <AppIcon name="location-outline" size={16} color={palette.muted} />
            <Text fontSize={13} fontWeight="700" color="$tabIconDefault">
              Ubicación
            </Text>
          </XStack>
          <XStack alignItems="center" justifyContent="space-between" gap="$md">
            <YStack flex={1}>
              <Text fontSize={14} color="$text">
                {transaction.latitude.toFixed(5)}, {transaction.longitude.toFixed(5)}
              </Text>
              <Text fontSize={12} color="$tabIconDefault">
                Dónde se registró el movimiento
              </Text>
            </YStack>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${transaction.latitude},${transaction.longitude}`}
              target="_blank"
              rel="noreferrer"
              style={{ textDecoration: 'none' }}>
              <XStack
                alignItems="center"
                gap="$xs"
                paddingHorizontal="$md"
                paddingVertical="$sm"
                borderRadius="$full"
                borderWidth={1}
                borderColor="$border"
                backgroundColor="$background"
                cursor="pointer"
                hoverStyle={{ borderColor: palette.primary }}>
                <AppIcon name="map-outline" size={16} color={palette.primary} />
                <Text fontSize={13} fontWeight="700" color="$primary">
                  Ver en mapa
                </Text>
              </XStack>
            </a>
          </XStack>
        </BorderedView>
      ) : null}
    </YStack>
  )
}

function SummaryStat({
  label,
  value,
  color,
}: {
  label: string
  value: string
  color?: string
}) {
  return (
    <YStack flex={1} minWidth={130} gap={2}>
      <Text fontSize={11} color="$tabIconDefault">
        {label}
      </Text>
      <Text fontSize={15} fontWeight="800" color={color ?? '$text'}>
        {value}
      </Text>
    </YStack>
  )
}

function InfoRow({
  icon,
  label,
  value,
  isLast = false,
}: {
  icon: string
  label: string
  value: string
  isLast?: boolean
}) {
  return (
    <XStack
      alignItems="center"
      gap="$md"
      minHeight={64}
      paddingHorizontal="$lg"
      paddingVertical="$sm"
      borderBottomWidth={isLast ? 0 : 1}
      borderBottomColor="$border">
      <YStack
        width={32}
        height={32}
        borderRadius="$full"
        alignItems="center"
        justifyContent="center"
        backgroundColor="$background">
        <AppIcon name={icon} size={16} color={palette.muted} />
      </YStack>
      <YStack flex={1} minWidth={0}>
        <Text fontSize={12} color="$tabIconDefault">
          {label}
        </Text>
        <Text
          fontSize={15}
          fontWeight="600"
          color="$text"
          numberOfLines={1}
          style={{ userSelect: 'text' }}>
          {value}
        </Text>
      </YStack>
    </XStack>
  )
}
