import { palette, getPaymentMethodColor, translucent } from '@/constants/webTheme'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Text, XStack, YStack } from 'tamagui'

import { isFinancedPaymentMethod } from '@/utils/paymentMethod'
import { CardPaymentsSection } from '@/components/commitments/CardPaymentsSection'
import { CommitmentFiltersControl } from '@/components/commitments/CommitmentFiltersControl'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { AppIcon } from '@/components/ui/Icon'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { TransactionLink } from '@/components/ui/TransactionLink'
import { CSS_TRANSITION, TYPO } from '@/constants/ui'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useModals } from '@/contexts/ModalsContext'
import { useData } from '@/hooks/useData'
import { PaymentMethod, RecurringCharge, Transaction } from '@/types'
import { DEFAULT_COMMITMENT_ORDER, getVisibleCommitments, type CommitmentOrder } from '@/utils/commitmentFilters'
import { getMonthlyInstallmentSummary } from '@/utils/commitmentSummary'
import {
  formatCurrency,
  formatNumber,
  formatDateLabel,
  formatMonthLabel,
  startOfMonth,
  toISODate,
} from '@/utils/format'
import {
  getInstallmentPlan,
  isInstallmentTransaction,
  type InstallmentPlan,
} from '@/utils/installments'
import {
  getNextRecurringOccurrence,
  getRecurringMonthlyTotal,
} from '@/utils/recurringCharges'
import { getTransactionLabel } from '@/utils/text'

type Tab = 'msi' | 'recurring' | 'payments'

/** Resuelve la tarjeta de una transacción usando la relación o el catálogo. */
function resolveMethod(
  transaction: Transaction,
  paymentMethods: PaymentMethod[]
): PaymentMethod | null {
  return (
    transaction.payment_method ??
    paymentMethods.find((method) => method.id === transaction.payment_method_id) ??
    null
  )
}

/**
 * Compromisos — vista global de deudas y cargos recurrentes.
 *
 * Complementa el acordeón de "Periodo de pago" de Movimientos:
 *   • Allí se ve QUÉ toca pagar en cada tarjeta.
 *   • Aquí se ve el SALDO pendiente total y se administran/pausan/liquidan.
 */
export default function CommitmentsScreen() {
  const { transactions, recurringCharges, paymentMethods, cardStatements, loading } = useData()
  const { holidays } = useHolidays()
  const { openTransactionForm, openRecurringCharge } = useModals()
  const [search, setSearch] = useSearchParams()
  const [commitmentTab, setCommitmentTab] = useState<Exclude<Tab, 'payments'>>('msi')
  const tab: Tab = search.get('vista') === 'pagos' ? 'payments' : commitmentTab
  const setTab = (next: Tab) => {
    if (next !== 'payments') setCommitmentTab(next)
    setSearch(next === 'payments' ? { vista: 'pagos' } : {}, { replace: true })
  }
  const [cardIds, setCardIds] = useState<string[]>([])
  const [order, setOrder] = useState<CommitmentOrder>(DEFAULT_COMMITMENT_ORDER)
  const [paymentOrder, setPaymentOrder] = useState<CommitmentOrder>('end-asc')

  const plans = useMemo<InstallmentPlan[]>(() => {
    return transactions
      .filter(isInstallmentTransaction)
      .map((transaction) =>
        getInstallmentPlan(
          transaction,
          resolveMethod(transaction, paymentMethods),
          new Date(),
          holidays,
          cardStatements
        )
      )
      .filter((plan): plan is InstallmentPlan => !!plan)
  }, [transactions, paymentMethods, holidays, cardStatements])

  const { activePlans, previousPlans } = useMemo(() => {
    const activePlans: InstallmentPlan[] = []
    const previousPlans: InstallmentPlan[] = []
    for (const plan of plans) {
      const group = plan.settled || plan.paidCount >= plan.count ? previousPlans : activePlans
      group.push(plan)
    }
    return { activePlans, previousPlans }
  }, [plans])
  const activeRecurring = recurringCharges.filter((charge) => charge.active)
  const visible = useMemo(
    () => getVisibleCommitments({ activePlans, previousPlans, recurringCharges }, cardIds, order),
    [activePlans, previousPlans, recurringCharges, cardIds, order]
  )
  const hasCardFilter = cardIds.length > 0
  const visibleActiveRecurringCount = visible.recurringCharges.filter((charge) => charge.active).length

  const totalDebt = useMemo(
    () =>
      Math.round(
        activePlans.reduce((sum, plan) => sum + plan.remainingAmount, 0) * 100
      ) / 100,
    [activePlans]
  )

  const monthlyCommitment = useMemo(
    () => getRecurringMonthlyTotal(recurringCharges),
    [recurringCharges]
  )

  const currentMonth = startOfMonth(new Date())
  const monthStart = currentMonth.getTime()
  const monthlyInstallments = useMemo(
    () => getMonthlyInstallmentSummary(plans, new Date(monthStart)),
    [plans, monthStart]
  )
  const monthLabel = formatMonthLabel(currentMonth)
  const installmentCountLabel = monthlyInstallments.count === 1
    ? '1 parcialidad'
    : `${formatNumber(monthlyInstallments.count)} parcialidades`

  return (
    <YStack gap="$lg">
      {tab !== 'payments' && (
        <YStack gap="$lg">
          {/* Acciones */}
          <XStack gap="$sm" flexWrap="wrap" alignItems="center">
            <Button
              title="Nueva compra a MSI"
              variant="secondary"
              size="sm"
              onPress={() => openTransactionForm()}
            />
            <Button
              title="Agregar compromiso"
              size="sm"
              onPress={() => openRecurringCharge()}
            />
            <YStack flex={1} minWidth={0} />
            <XStack alignItems="center" gap="$xs">
              <AppIcon name="information-circle" size={14} color={palette.muted} />
              <Text fontSize={11} color="$tabIconDefault">
                Las proyecciones no crean movimientos reales
              </Text>
            </XStack>
          </XStack>

          {/* Resumen global */}
          <XStack gap="$md" flexWrap="wrap">
            <SummaryCard
              flex={1}
              minWidth={210}
              label="Deuda MSI pendiente"
              value={formatCurrency(totalDebt)}
              hint={`${formatNumber(activePlans.length)} plan${activePlans.length === 1 ? '' : 'es'} activo${activePlans.length === 1 ? '' : 's'}`}
              color={palette.expense}
              icon="card"
            />
            <SummaryCard
              flex={1}
              minWidth={210}
              label="Compromisos al mes"
              value={formatCurrency(monthlyCommitment)}
              hint={`${formatNumber(activeRecurring.length)} activo${activeRecurring.length === 1 ? '' : 's'} · anuales prorrateados`}
              color={palette.warning}
              icon="repeat"
            />
            <SummaryCard
              flex={1}
              minWidth={210}
              label="MSI con vencimiento este mes"
              value={loading ? '—' : formatCurrency(monthlyInstallments.amount)}
              hint={loading ? monthLabel : `${monthLabel} · ${installmentCountLabel}`}
              color={palette.primary}
              icon="calendar-outline"
            />
          </XStack>
        </YStack>
      )}

      <CommitmentFiltersControl
        cardStatements={tab === 'payments'}
        paymentMethods={tab === 'payments' ? paymentMethods.filter((method) => isFinancedPaymentMethod(method.type)) : paymentMethods}
        cardIds={cardIds}
        order={tab === 'payments' ? paymentOrder : order}
        onOrderChange={tab === 'payments' ? setPaymentOrder : setOrder}
        onChange={setCardIds}>
        <XStack flexWrap="wrap" gap={2} padding={3} borderRadius="$md" borderWidth={1} borderColor="$border" backgroundColor="$background">
          {(
            [
              { key: 'msi' as const, label: `MSI (${formatNumber(visible.activePlans.length)})` },
              { key: 'recurring' as const, label: `Recurrentes (${formatNumber(visibleActiveRecurringCount)})` },
              { key: 'payments' as const, label: 'Pagos de tarjetas' },
            ]
          ).map((option) => {
            const active = tab === option.key
            return (
              <XStack
                key={option.key}
                height={34}
                paddingHorizontal="$md"
                borderRadius="$sm"
                alignItems="center"
                justifyContent="center"
                cursor="pointer"
                style={{ transition: CSS_TRANSITION }}
                backgroundColor={active ? '$primaryLight' : 'transparent'}
                pressStyle={{ opacity: 0.8 }}
                onPress={() => setTab(option.key)}
                role="button"
                aria-pressed={active}
                aria-label={option.label}>
                <Text fontSize={12} fontWeight="700" color={active ? '$primary' : '$tabIconDefault'}>
                  {option.label}
                </Text>
              </XStack>
            )
          })}
        </XStack>
      </CommitmentFiltersControl>

      {loading ? (
        <Text fontSize={14} color="$tabIconDefault">
          Cargando compromisos…
        </Text>
      ) : tab === 'payments' ? (
        <CardPaymentsSection cardIds={cardIds.filter((id) => paymentMethods.some(
          (method) => method.id === id && isFinancedPaymentMethod(method.type)
        ))} order={paymentOrder} />
      ) : tab === 'msi' ? (
        <MsiSection
          activePlans={visible.activePlans}
          previousPlans={visible.previousPlans}
          hasCardFilter={hasCardFilter}
          onCreate={() => openTransactionForm()}
        />
      ) : (
        <RecurringSection
          recurringCharges={visible.recurringCharges}
          hasCardFilter={hasCardFilter}
          onEdit={(id) => openRecurringCharge(id)}
          onCreate={() => openRecurringCharge()}
        />
      )}
    </YStack>
  )
}

function SummaryCard({
  label,
  value,
  hint,
  color,
  icon,
  flex,
  minWidth,
}: {
  label: string
  value: string
  hint: string
  color: string
  icon: string
  flex?: number
  minWidth?: number
}) {
  return (
    <Card flex={flex} minWidth={minWidth} gap="$sm" borderColor={translucent(color, 20)} backgroundColor={translucent(color, 5)}>
      <XStack alignItems="center" gap="$sm">
        <YStack
          width={30}
          height={30}
          borderRadius="$full"
          alignItems="center"
          justifyContent="center"
          backgroundColor={translucent(color, 12)}>
          <AppIcon name={icon} size={15} color={color} />
        </YStack>
        <Text {...TYPO.label} color="$tabIconDefault" flex={1} numberOfLines={2}>
          {label}
        </Text>
      </XStack>
      <Text fontSize={24} fontWeight="800" letterSpacing={-0.4} color="$text">
        {value}
      </Text>
      <Text fontSize={11} color="$tabIconDefault" numberOfLines={2}>
        {hint}
      </Text>
    </Card>
  )
}

function MsiSection({
  activePlans,
  previousPlans,
  hasCardFilter,
  onCreate,
}: {
  activePlans: InstallmentPlan[]
  previousPlans: InstallmentPlan[]
  hasCardFilter: boolean
  onCreate: () => void
}) {
  const { settleInstallmentPlan } = useData()
  const [activeExpanded, setActiveExpanded] = useState(true)
  const [previousExpanded, setPreviousExpanded] = useState(false)

  if (activePlans.length === 0 && previousPlans.length === 0) {
    if (hasCardFilter) return <NoCardMatches />
    return (
      <Card>
        <YStack alignItems="center" gap="$md" padding="$xl">
          <AppIcon name="card-outline" size={40} color={palette.muted} />
          <Text fontSize={14} color="$tabIconDefault" textAlign="center">
            No hay compras a meses sin intereses. Al registrar un gasto con
            tarjeta de crédito o departamental puedes dividirlo en parcialidades.
          </Text>
          <Button title="Registrar compra a MSI" size="sm" onPress={onCreate} />
        </YStack>
      </Card>
    )
  }

  return (
    <YStack gap="$md">
      <Text {...TYPO.section} color="$text">
        Planes de Meses Sin Intereses
      </Text>
      {[
        { title: 'Activos', plans: activePlans, expanded: activeExpanded, setExpanded: setActiveExpanded },
        { title: 'Anteriores', plans: previousPlans, expanded: previousExpanded, setExpanded: setPreviousExpanded },
      ].map(({ title, plans, expanded, setExpanded }) => (
        <CollapsibleGroup
          key={title}
          title={title}
          countLabel={`${formatNumber(plans.length)} ${plans.length === 1 ? 'plan' : 'planes'}`}
          expanded={expanded}
          onToggle={() => setExpanded((wasExpanded) => !wasExpanded)}>
          <YStack gap="$md" padding="$md" borderTopWidth={1} borderTopColor="$border">
            {plans.length === 0 ? (
              <Text fontSize={12} color="$tabIconDefault">
                No hay planes {title.toLocaleLowerCase('es-MX')}.
              </Text>
            ) : (
              plans.map((plan) => (
                <MsiPlanCard
                  key={plan.transaction.id}
                  plan={plan}
                  onSettle={settleInstallmentPlan}
                />
              ))
            )}
          </YStack>
        </CollapsibleGroup>
      ))}
    </YStack>
  )
}

function MsiPlanCard({ plan, onSettle }: {
  plan: InstallmentPlan
  onSettle: (id: string) => void
}) {
  const detail = plan.transaction.details?.[0]
  const { title, secondary, label } = getTransactionLabel(plan.transaction, 'Compra a MSI')
  const progress = plan.count > 0 ? plan.paidCount / plan.count : 0
  const status = plan.settled
    ? 'Liquidado'
    : plan.paidCount >= plan.count
      ? 'Concluido'
      : `${formatNumber(plan.count - plan.paidCount)} restantes`
  const statusColor = plan.settled
    ? palette.income
    : plan.paidCount >= plan.count
      ? palette.income
      : palette.warning

  return (
    <Card gap="$md" opacity={plan.settled ? 0.75 : 1}>
      <XStack alignItems="flex-start" gap="$md">
        <CategoryIcon
          icon={detail?.category?.icon ?? 'card'}
          color={detail?.category?.color ?? getPaymentMethodColor(plan.transaction.payment_method?.type ?? 'credit')}
          size={44}
        />
        <YStack flex={1} minWidth={0} gap={3}>
          <XStack alignItems="baseline" gap="$xs" minWidth={0}>
            <Text {...TYPO.cardTitle} color="$text" numberOfLines={1} flexShrink={1}>
              {title}
            </Text>
            {secondary ? (
              <Text
                fontSize={13}
                fontWeight="600"
                color="$textSecondary"
                numberOfLines={1}
                flexShrink={4}
                minWidth={0}>
                · {secondary}
              </Text>
            ) : null}
          </XStack>
          <Text fontSize={12} color="$tabIconDefault" numberOfLines={1}>
            {plan.method.name} · {formatNumber(plan.count)} parcialidades ·{' '}
            {detail?.category?.name ?? 'Sin categoría'}
          </Text>
          <XStack alignItems="center" gap="$xs">
            <Text fontSize={10} fontWeight="800" color={statusColor === palette.warning ? palette.warningText : statusColor} textTransform="uppercase" letterSpacing={0.4}>
              {status}
            </Text>
            <Text fontSize={11} color="$tabIconDefault">
              · {plan.transaction.date}
            </Text>
          </XStack>
        </YStack>
        <YStack alignItems="flex-end" gap={2}>
          <Text fontSize={11} color="$tabIconDefault">
            Parcialidad
          </Text>
          <Text fontSize={16} fontWeight="800" color="$text">
            {formatCurrency(plan.installments[0]?.amount ?? 0)}
          </Text>
          <Text fontSize={11} color="$tabIconDefault">
            /mes
          </Text>
        </YStack>
      </XStack>

      <YStack gap="$xs">
        <ProgressBar progress={Math.min(1, progress)} color={statusColor} />
        <XStack justifyContent="space-between" gap="$md">
          <Text fontSize={11} color="$tabIconDefault">
            {formatNumber(plan.paidCount)} de {formatNumber(plan.count)} pagadas · {formatNumber(Math.round(progress * 100))}%
          </Text>
          <Text fontSize={11} fontWeight="700" color={plan.remainingAmount > 0 ? '$expense' : '$income'}>
            Saldo: {formatCurrency(plan.remainingAmount)}
          </Text>
        </XStack>
      </YStack>

      <XStack alignItems="center" gap="$sm" flexWrap="wrap">
        <TransactionLink
          transactionId={plan.transaction.id}
          ariaLabel={`Ver movimiento ${label}`}
          style={{ display: 'inline-flex' }}>
          <XStack
            alignItems="center"
            gap={4}
            cursor="pointer"
            pressStyle={{ opacity: 0.7 }}>
            <AppIcon name="receipt-outline" size={14} color={palette.primary} />
            <Text fontSize={12} fontWeight="700" color="$primary">
              Ver movimiento
            </Text>
          </XStack>
        </TransactionLink>
        <YStack flex={1} />
        {plan.nextInstallment ? (
          <Text fontSize={11} color="$tabIconDefault">
            Próximo pago {formatDateLabel(toISODate(plan.nextInstallment.dueDate))}
          </Text>
        ) : null}
        {!plan.settled && plan.remainingAmount > 0 ? (
          <XStack
            height={30}
            alignItems="center"
            gap="$xs"
            paddingHorizontal="$md"
            borderRadius="$md"
            borderWidth={1}
            borderColor={translucent(palette.expense, 33)}
            backgroundColor={translucent(palette.expense, 7)}
            cursor="pointer"
            hoverStyle={{ borderColor: palette.expense }}
            pressStyle={{ opacity: 0.7 }}
            onPress={() => {
              if (
                window.confirm(
                  `¿Liquidar anticipadamente «${label}»? Se dejarán de proyectar las ${formatNumber(plan.count - plan.paidCount)} parcialidades restantes. Registra el pago real como movimiento.`
                )
              ) {
                onSettle(plan.transaction.id)
              }
            }}
            role="button"
            aria-label={`Liquidar ${label}`}>
            <AppIcon name="checkmark-circle" size={14} color={palette.expense} />
            <Text fontSize={12} fontWeight="700" color="$expense">
              Liquidar
            </Text>
          </XStack>
        ) : null}
      </XStack>
    </Card>
  )
}

function NoCardMatches() {
  return (
    <Card>
      <Text fontSize={14} color="$tabIconDefault" textAlign="center">
        No hay compromisos con las tarjetas seleccionadas.
      </Text>
    </Card>
  )
}

function RecurringSection({
  recurringCharges,
  hasCardFilter,
  onEdit,
  onCreate,
}: {
  recurringCharges: RecurringCharge[]
  hasCardFilter: boolean
  onEdit: (id: string) => void
  onCreate: () => void
}) {
  const { paymentMethods, updateRecurringCharge } = useData()
  const { holidays } = useHolidays()

  if (recurringCharges.length === 0) {
    if (hasCardFilter) return <NoCardMatches />
    return (
      <Card>
        <YStack alignItems="center" gap="$md" padding="$xl">
          <AppIcon name="repeat" size={40} color={palette.muted} />
          <Text fontSize={14} color="$tabIconDefault" textAlign="center">
            Agrega servicios, renta o suscripciones para proyectarlos en tus
            fechas límite de pago.
          </Text>
          <Button title="Agregar compromiso" size="sm" onPress={onCreate} />
        </YStack>
      </Card>
    )
  }

  return (
    <YStack gap="$md">
      <Text {...TYPO.section} color="$text">
        Servicios y suscripciones
      </Text>
      {recurringCharges.map((charge) => {
        const method = charge.payment_method ??
          paymentMethods.find((entry) => entry.id === charge.payment_method_id) ??
          null
        const occurrence = getNextRecurringOccurrence(charge, method, new Date(), holidays)
        const isCredit = isFinancedPaymentMethod(method?.type)
        return (
          <Card key={charge.id} gap="$md" opacity={charge.active ? 1 : 0.55}>
            <XStack alignItems="flex-start" gap="$md">
              <CategoryIcon
                icon={charge.category?.icon ?? 'repeat'}
                color={charge.category?.color ?? palette.warning}
                size={42}
              />
              <YStack flex={1} minWidth={0} gap={3}>
                <XStack alignItems="center" gap="$xs">
                  <Text {...TYPO.cardTitle} color="$text" numberOfLines={1} flexShrink={1}>
                    {charge.name}
                  </Text>
                  {!charge.active ? (
                    <Text fontSize={10} fontWeight="800" textTransform="uppercase" letterSpacing={0.4} color="$tabIconDefault">
                      Pausado
                    </Text>
                  ) : null}
                  {charge.is_variable_amount ? (
                    <Text fontSize={10} fontWeight="800" textTransform="uppercase" letterSpacing={0.4} color={palette.warningText}>
                      Estimado
                    </Text>
                  ) : null}
                </XStack>
                <Text fontSize={12} color="$tabIconDefault" numberOfLines={1}>
                  {charge.category?.name ?? 'Sin categoría'} · {method?.name ?? 'Sin método'} ·
                  día {charge.charge_day}
                </Text>
                <Text fontSize={11} color="$tabIconDefault">
                  {isCredit
                    ? `Se paga con el corte de ${method?.name ?? 'la tarjeta'}`
                    : 'Se proyecta en el mes natural'}
                  {occurrence
                    ? ` · próximo ${formatDateLabel(toISODate(occurrence.dueDate))}`
                    : ''}
                </Text>
              </YStack>
              <YStack alignItems="flex-end" gap={2}>
                <Text fontSize={16} fontWeight="800" color="$text">
                  {formatCurrency(charge.amount)}
                </Text>
                <Text fontSize={11} color="$tabIconDefault">
                  /{charge.frequency === 'yearly' ? 'año' : 'mes'}
                </Text>
              </YStack>
            </XStack>

            <XStack alignItems="center" gap="$sm">
              <XStack
                alignItems="center"
                gap={4}
                cursor="pointer"
                pressStyle={{ opacity: 0.7 }}
                onPress={() =>
                  void updateRecurringCharge(charge.id, { active: !charge.active })
                }
                role="button"
                aria-label={charge.active ? `Pausar ${charge.name}` : `Activar ${charge.name}`}>
                <AppIcon
                  name={charge.active ? 'checkbox' : 'square-outline'}
                  size={18}
                  color={charge.active ? palette.income : palette.muted}
                />
                <Text fontSize={12} fontWeight="600" color="$tabIconDefault">
                  {charge.active ? 'Activo' : 'Pausado'}
                </Text>
              </XStack>
              <YStack flex={1} />
              {charge.note ? (
                <Text fontSize={11} color="$tabIconDefault" numberOfLines={1} maxWidth={260}>
                  {charge.note}
                </Text>
              ) : null}
              <XStack
                height={30}
                alignItems="center"
                gap="$xs"
                paddingHorizontal="$md"
                borderRadius="$md"
                borderWidth={1}
                borderColor="$border"
                cursor="pointer"
                hoverStyle={{ borderColor: palette.primary }}
                pressStyle={{ opacity: 0.7 }}
                onPress={() => onEdit(charge.id)}
                role="button"
                aria-label={`Editar ${charge.name}`}>
                <AppIcon name="pencil-outline" size={14} color={palette.primary} />
                <Text fontSize={12} fontWeight="700" color="$primary">
                  Editar
                </Text>
              </XStack>
            </XStack>
          </Card>
        )
      })}
    </YStack>
  )
}
