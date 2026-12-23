import { CardPeriodPanel } from '@/components/commitments/CardPaymentsSection'
import { PaymentStatus } from '@/components/commitments/PaymentStatus'
import { InfoTooltip } from '@/components/ui/Tooltip'
import { Metric } from '@/components/ui/Metric'
import { buttonKeys } from '@/utils/buttonKeys'
import { palette, getPaymentMethodColor, translucent } from '@/constants/webTheme'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Text, XStack, YStack } from 'tamagui'

import { paymentPeriodLabel } from '@/utils/cardPaymentLinks'
import { formatPaymentMethodName, isFinancedPaymentMethod } from '@/utils/paymentMethod'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { CardRecommendation } from '@/components/dashboard/CardRecommendation'
import { NotificationPrompt } from '@/components/dashboard/NotificationPrompt'
import { BreakdownCount, MovementCategoryBadge } from '@/components/transaction/MovementSummary'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { CategoryChart, SpendingInsights } from '@/components/dashboard/SpendingInsights'
import { compareExpenses, currentWeekExpenses, monthDayExpenses, summarizePeriod } from '@/utils/dashboardInsights'
import { AppIcon } from '@/components/ui/Icon'
import { MonthSelector } from '@/components/ui/MonthSelector'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { TransactionLink } from '@/components/ui/TransactionLink'
import { CONTROL_HEIGHT, TYPO, CSS_TRANSITION } from '@/constants/ui'
import { useHolidays } from '@/contexts/HolidaysContext'
import { isWithinPeriod, usePeriod } from '@/contexts/PeriodContext'
import { useToday } from '@/hooks/useToday'
import { useData } from '@/hooks/useData'
import { useMovementLedger } from '@/hooks/useMovementLedger'
import { useModals } from '@/contexts/ModalsContext'
import {
  formatCurrency,
  formatDateLabel,
  toISODate,
  toMonthKey,
} from '@/utils/format'
import { groupOperationEntries } from '@/utils/movementLedger'
import { getMovementPresentation } from '@/utils/movementPresentation'
import {
  getCardPaymentPeriods,
  getUpcomingCardPayments,
  type UpcomingCardPayment,
} from '@/utils/upcomingCardPayments'

/**
 * Resumen — equivale a `app/(tabs)/index.tsx` del móvil:
 * balance del periodo, gastos por categoría, presupuestos y (nuevo en web)
 * los últimos movimientos.
 */
export default function DashboardScreen() {
  const navigate = useNavigate()
  const today = useToday()
  const { transactions, budgets, paymentMethods, recurringCharges, cardStatements, cardStatementsError, historyError, loading, refreshing, refresh } =
    useData()
  const { period, bounds } = usePeriod()
  const { openPeriodPicker } = useModals()
  const { holidays } = useHolidays()

  const monthKey = toMonthKey(period.month)

  const hasCreditCards = useMemo(
    () => cardStatements.length > 0 || paymentMethods.some(
      (method) => isFinancedPaymentMethod(method.type) && method.closing_day != null
    ),
    [paymentMethods, cardStatements.length]
  )

  const [selectedPayment, setSelectedPayment] = useState<{ cardId: string; closing: string } | null>(null)
  const paymentData = useMemo(() => ({
    paymentMethods, transactions, recurringCharges, cardStatements, holidays, today,
  }), [paymentMethods, transactions, recurringCharges, cardStatements, holidays, today])
  const upcomingCardPayments = useMemo(
    () => getUpcomingCardPayments({ ...paymentData, includeOverdue: true }),
    [paymentData]
  )
  // El corte sigue disponible en el panel incluso si al pagarlo desaparece de la lista.
  const selectedPeriod = useMemo(() => selectedPayment
    ? getCardPaymentPeriods(paymentData).find(item =>
        item.card.id === selectedPayment.cardId && toISODate(item.closingDate) === selectedPayment.closing)
    : undefined, [paymentData, selectedPayment])

  // Filas efectivas: la compra a MSI es informativa en su mes y cada
  // parcialidad cuenta en el mes de su fecha de pago.
  const ledgerEntries = useMovementLedger(transactions, paymentMethods, holidays)

  const periodEntries = useMemo(
    () => ledgerEntries.filter((entry) => isWithinPeriod(entry.date, bounds)),
    [ledgerEntries, bounds]
  )

  const summary = useMemo(() => summarizePeriod(periodEntries), [periodEntries])
  const { income, expense, balance, categories } = summary
  const week = useMemo(() => currentWeekExpenses(ledgerEntries, today), [ledgerEntries, today])
  const monthDays = useMemo(() => monthDayExpenses(summary.expenses, bounds), [summary, bounds])
  const comparison = useMemo(
    () => loading || historyError ? null : compareExpenses(ledgerEntries, period.mode, bounds, today),
    [ledgerEntries, period.mode, bounds, today, loading, historyError]
  )
  const periodKey = [period.mode, bounds.start, bounds.end].join('/')

  const budgetProgress = useMemo(() => {
    return budgets
      .filter((budget) => budget.month === monthKey)
      .map((budget) => {
        const spent = categories.find(group => group.id === budget.category_id)?.value ?? 0
        return { budget, spent, progress: budget.amount > 0 ? spent / budget.amount : 0 }
      })
      .sort((a, b) => b.progress - a.progress)
  }, [budgets, monthKey, categories])

  const recentEntries = useMemo(() => groupOperationEntries(periodEntries).slice(0, 5), [periodEntries])

  return (
    <YStack gap="$lg">
      {/* Periodo + refrescar */}
      <XStack gap="$md" alignItems="center">
        <YStack flex={1}>
          <MonthSelector onOpenPicker={openPeriodPicker} />
        </YStack>
        <XStack
          className="field-control ui-refresh"
          aria-busy={refreshing}
          aria-disabled={refreshing}
          {...buttonKeys(() => { if (!refreshing) void refresh() })}
          width={CONTROL_HEIGHT}
          height={CONTROL_HEIGHT}
          alignItems="center"
          justifyContent="center"
          borderRadius="$lg"
          borderWidth={1}
          borderColor="$border"
          backgroundColor="$card"
          cursor={refreshing ? 'wait' : 'pointer'}
          hoverStyle={{ borderColor: palette.primary }}
          pressStyle={{ opacity: 0.7 }}
          onPress={() => { if (!refreshing) void refresh() }}
          role="button"
          aria-label="Actualizar datos">
          <AppIcon name="refresh" size={18} color={refreshing ? palette.primary : palette.muted} />
        </XStack>
      </XStack>

      <NotificationPrompt />

      {/* Balance del periodo */}
      <div className="balance-summary">
        <Metric label={period.mode === 'month' ? 'Balance del mes' : 'Balance del periodo'} amount={balance} />
        <Metric label="Ingresos" amount={income} tone="income" icon="arrow-down" />
        <Metric label="Gastos" amount={expense} tone="expense" icon="arrow-up" />
      </div>

      {expense > 0 && <SpendingInsights key={periodKey} summary={summary} comparison={comparison} week={week} monthDays={monthDays} />}

      <CardRecommendation paymentMethods={paymentMethods} holidays={holidays} loading={loading} />

      {selectedPayment && (
        <CardPeriodPanel period={selectedPeriod} today={today} onClose={() => setSelectedPayment(null)} />
      )}

      {/* Próximos pagos de tarjetas */}
      {hasCreditCards && (
        <UpcomingPaymentsSection today={today} payments={upcomingCardPayments} unavailable={cardStatementsError}
          onSelect={setSelectedPayment}
          onManage={() => navigate('/compromisos?vista=pagos')} />
      )}

      {/* Gastos por categoría */}
      <XStack gap="$lg" alignItems="flex-start" flexWrap="wrap">
        <YStack flex={1.4} minWidth={0} flexBasis={320} gap="$md">
          <XStack alignItems="center" gap="$xs">
            <Text {...TYPO.section} color="$text">Gastos por categoría</Text>
            <InfoTooltip label="Gastos por categoría"
              description="Cada porcentaje indica qué parte del gasto total corresponde a esa categoría. Si un ticket incluye varias, se reparte por artículo. Selecciona una categoría para ver sus cargos." />
          </XStack>
          <Card>
            {categories.length === 0 ? (
              <EmptyState
                icon="pie-chart-outline"
                text={
                  period.mode === 'month' ? 'Sin gastos este mes' : 'Sin gastos en este periodo'
                }
              />
            ) : (
              <CategoryChart key={periodKey} categories={categories} expense={expense} />
            )}
          </Card>
        </YStack>

        {/* Movimientos recientes */}
        <YStack flex={1} minWidth={0} flexBasis={280} gap="$md">
          <XStack alignItems="center" justifyContent="space-between" gap="$sm">
            <Text {...TYPO.section} color="$text">
              Movimientos recientes
            </Text>
            <Text
              fontSize={13}
              fontWeight="700"
              color="$primary"
              cursor="pointer"
              style={{ transition: CSS_TRANSITION }}
              pressStyle={{ opacity: 0.7 }}
              {...buttonKeys(() => navigate('/movimientos'))}
              onPress={() => navigate('/movimientos')}
              role="button"
              aria-label="Ver todos los movimientos">
              Ver todos
            </Text>
          </XStack>
          <Card noPadding overflow="hidden">
            {recentEntries.length === 0 ? (
              <EmptyState
                icon="receipt-outline"
                text={
                  loading
                    ? 'Cargando movimientos…'
                    : 'Aún no hay movimientos en este periodo.'
                }
              />
            ) : (
              recentEntries.map((entry, index) => {
                const transaction = entry.transaction
                const isIncome = transaction.type === 'income'
                const isPending = transaction.breakdown_status === 'pending'
                const isMsiPurchase = entry.kind === 'msi-purchase'
                const installment =
                  entry.kind === 'msi-installment' ? entry.installment : null
                const { title, secondary, category, categoryLabel, breakdown } = getMovementPresentation(transaction)

                return (
                  <TransactionLink
                    key={entry.id}
                    transactionId={transaction.id}
                    ariaLabel={`Abrir movimiento ${title}`}>
                    <XStack
                      alignItems="center"
                      gap="$md"
                      paddingHorizontal="$md"
                      paddingVertical={8}
                      borderTopWidth={index === 0 ? 0 : 1}
                      borderTopColor="$border"
                      cursor="pointer"
                      style={{ transition: CSS_TRANSITION }}
                      hoverStyle={{ backgroundColor: '$surfaceHover' }}
                      pressStyle={{ opacity: 0.8 }}>
                    <CategoryIcon
                      icon={category.icon}
                      color={category.color}
                      size={34}
                      categories={breakdown?.categories}
                    />
                    <YStack flex={1} minWidth={0} gap={2}>
                      <XStack alignItems="baseline" gap={4} minWidth={0}>
                        <Text
                          fontSize={14}
                          fontWeight="600"
                          letterSpacing={-0.1}
                          color="$text"
                          numberOfLines={1}
                          flexShrink={1}>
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
                        {breakdown ? <BreakdownCount count={breakdown.details.length} /> : null}
                      </XStack>
                      <XStack alignItems="center" gap={6} flexWrap="wrap" minWidth={0}>
                        <MovementCategoryBadge color={category.color} label={categoryLabel} />
                        <Text fontSize={11} color="$tabIconDefault">
                          {formatDateLabel(entry.date)}
                        </Text>
                        {installment ? (
                          <XStack
                            paddingHorizontal={6}
                            paddingVertical={1}
                            borderRadius="$full"
                            backgroundColor={palette.creditLight}>
                            <Text
                              fontSize={9.5}
                              fontWeight="800"
                              color={palette.creditText}>
                              MSI {installment.number}/{transaction.installments_count}
                            </Text>
                          </XStack>
                        ) : isMsiPurchase ? (
                          <XStack
                            paddingHorizontal={6}
                            paddingVertical={1}
                            borderRadius="$full"
                            backgroundColor={translucent(palette.muted, 8)}>
                            <Text
                              fontSize={9.5}
                              fontWeight="800"
                              color="$tabIconDefault">
                              MSI · no cuenta
                            </Text>
                          </XStack>
                        ) : null}
                        {isPending ? (
                          <Text
                            fontSize={9.5}
                            fontWeight="800"
                            textTransform="uppercase"
                            letterSpacing={0.4}
                            color={palette.warningText}>
                            Pendiente
                          </Text>
                        ) : null}
                      </XStack>
                    </YStack>
                    <Text
                      fontSize={14}
                      fontWeight="800"
                      color={entry.muted ? '$tabIconDefault' : isIncome ? '$income' : '$expense'}
                      opacity={entry.muted ? 0.65 : 1}
                      style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {isIncome ? '+' : '-'}
                      {formatCurrency(entry.displayAmount)}
                    </Text>
                    </XStack>
                  </TransactionLink>
                )
              })
            )}
          </Card>
        </YStack>
      </XStack>

      {/* Presupuestos del mes */}
      {period.mode === 'month' && budgetProgress.length > 0 ? (
        <YStack gap="$md">
          <XStack alignItems="center" justifyContent="space-between">
            <Text {...TYPO.section} color="$text">
              Presupuestos
            </Text>
            <Text
              fontSize={13}
              fontWeight="700"
              color="$primary"
              cursor="pointer"
              style={{ transition: CSS_TRANSITION }}
              pressStyle={{ opacity: 0.7 }}
              role="button"
              aria-label="Ver todos los presupuestos"
              {...buttonKeys(() => navigate('/presupuestos'))}
              onPress={() => navigate('/presupuestos')}>
              Ver todos
            </Text>
          </XStack>
          <Card gap="$lg">
            {budgetProgress.slice(0, 4).map(({ budget, spent, progress }) => (
              <YStack key={budget.id} gap="$sm">
                <XStack alignItems="center" justifyContent="space-between" gap="$md">
                  <XStack alignItems="center" gap="$sm" flex={1} minWidth={0}>
                    <CategoryIcon
                      icon={budget.category?.icon ?? 'pricetag'}
                      color={budget.category?.color ?? palette.primary}
                      size={32}
                    />
                    <Text fontSize={14} fontWeight="700" color="$text" numberOfLines={1}>
                      {budget.category?.name ?? 'Categoría'}
                    </Text>
                  </XStack>
                  <Text
                    fontSize={13}
                    fontWeight="700"
                    color={progress > 1 ? '$expense' : '$textSecondary'}>
                    {formatCurrency(spent)} / {formatCurrency(budget.amount)}
                  </Text>
                </XStack>
                <ProgressBar progress={progress} color={budget.category?.color} />
              </YStack>
            ))}
          </Card>
        </YStack>
      ) : null}

      {!loading && transactions.length === 0 ? (
        <Card>
          <EmptyState
            icon="receipt-outline"
            text="Aún no tienes movimientos. Usa el botón «Nuevo movimiento» para registrar tu primer ingreso o gasto."
          />
        </Card>
      ) : null}
    </YStack>
  )
}

function UpcomingPaymentsSection({ today, payments, unavailable, onSelect, onManage }: {
  today: Date
  payments: UpcomingCardPayment[]
  unavailable: boolean
  onSelect: (selection: { cardId: string; closing: string }) => void
  onManage: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1)
  const visible = payments.filter(({ period, carried }) => carried > 0 || period.dueDate < nextMonth)
  const future = payments.filter(({ period, carried }) => !carried && period.dueDate >= nextMonth)
  const renderPayment = (payment: UpcomingCardPayment) => (
    <CardPaymentRow key={`${payment.card.id}:${payment.period.key}`} payment={payment}
      onOpen={() => onSelect({ cardId: payment.card.id, closing: payment.period.key })} />
  )

  return (
    <YStack gap="$md">
      <XStack gap="$sm" alignItems="center" justifyContent="space-between">
        <Text {...TYPO.section} flex={1} color="$text">Próximos pagos de tarjetas</Text>
        <Button title="Ver pagos" size="sm" variant="secondary" onPress={onManage} />
      </XStack>
      {unavailable ? (
        <Card><Text color="$textSecondary">No se pudieron cargar los saldos de los cortes.</Text></Card>
      ) : payments.length === 0 ? (
        <Card>
          <EmptyState
            icon="card-outline"
            text="No hay pagos de tarjetas pendientes en este momento."
          />
        </Card>
      ) : (
        <Card noPadding overflow="hidden" className="upcoming-payments">
          {visible.map(renderPayment)}
          {future.length > 0 && (
            <CollapsibleGroup title="Meses siguientes" toggleLabel="pagos de meses siguientes"
              countLabel={future.length === 1 ? '1 pago' : `${future.length} pagos`}
              expanded={expanded} onToggle={() => setExpanded(value => !value)}>
              {future.map(renderPayment)}
            </CollapsibleGroup>
          )}
        </Card>
      )}
    </YStack>
  )
}

function CardPaymentRow({ payment, onOpen }: { payment: UpcomingCardPayment; onOpen: () => void }) {
  const { card, period, daysUntilDue, minimumRemaining, pendingClosing, estimatedDate } = payment
  const overdue = daysUntilDue < 0
  const late = overdue && minimumRemaining !== 0
  const methodColor = getPaymentMethodColor(card.type)
  const name = formatPaymentMethodName(card)
  const range = paymentPeriodLabel(period.startDate, period.closingDate)
  const due = formatDateLabel(toISODate(period.dueDate))
  const amount = formatCurrency(payment.amount)
  const minimum = payment.confirmed && minimumRemaining != null && minimumRemaining > 0
    ? formatCurrency(minimumRemaining) : null

  return (
    <div className="upcoming-row" data-late={late}>
      <button type="button" className="upcoming-action" aria-label={`Ver periodo de ${name}, ${range}`}
        aria-haspopup="dialog" onClick={onOpen} />
      <YStack className="upcoming-icon" width={32} height={32} borderRadius="$full"
        alignItems="center" justifyContent="center" backgroundColor={translucent(methodColor, 13)}>
        <AppIcon name="card" size={16} color={methodColor} />
      </YStack>
      <div className="upcoming-card">
        <strong>{name}</strong>
        <small>{range}</small>
      </div>
      <div className="upcoming-due">
        <time dateTime={toISODate(period.dueDate)}>{overdue ? 'Venció' : 'Vence'} el {due}</time>
        <small>{formatDueHint(daysUntilDue)}{estimatedDate ? ' · Fecha estimada' : ''}</small>
      </div>
      <PaymentStatus open={pendingClosing} confirmed={payment.confirmed}
        overdue={overdue} minimumRemaining={minimumRemaining} />
      <div className="upcoming-amount">
        <strong>{amount}</strong>
        {payment.carried > 0 && <small>Incluye {formatCurrency(payment.carried)} de saldo financiado</small>}
        {minimum && <small>Mínimo {minimum}</small>}
      </div>
      <AppIcon name="chevron-forward" size={16} color={palette.muted} />
    </div>
  )
}

/** Texto relativo corto para la fecha límite. */
const formatDueHint = (days: number) => {
  if (days < 0) return days === -1 ? 'Ayer' : `Hace ${-days} días`
  if (days === 0) return 'Hoy'
  if (days === 1) return 'Mañana'
  return `En ${days} días`
}

function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <YStack alignItems="center" justifyContent="center" padding="$xl" gap="$md">
      <AppIcon name={icon} size={40} color={palette.muted} />
      <Text fontSize={14} lineHeight={20} textAlign="center" color="$tabIconDefault">
        {text}
      </Text>
    </YStack>
  )
}
