import { useCallback, useEffect, useMemo, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { getPaymentMethodColor, isFinancedPaymentMethod, getPaymentMethodIcon } from '@/utils/paymentMethod'
import { BorderedChip } from '@/components/ui/BorderedStack'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { TextInput } from '@/components/ui/Field'
import { AppIcon } from '@/components/ui/Icon'
import { MonthSelector } from '@/components/ui/MonthSelector'
import { TransactionLink } from '@/components/ui/TransactionLink'
import { palette } from '@/constants/theme'
import { CONTROL_HEIGHT, focusRing, CSS_TRANSITION, TYPO } from '@/constants/ui'
import { useAuth } from '@/contexts/AuthContext'
import { useFilters } from '@/contexts/FiltersContext'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useModals } from '@/contexts/ModalsContext'
import { isWithinPeriod, usePeriod } from '@/contexts/PeriodContext'
import { getTransactionBreakdown, hasVisibleBreakdown } from '@/utils/transactionBreakdown'
import { useData } from '@/hooks/useData'
import { RecurringCharge, Transaction } from '@/types'
import { type StatementPeriod } from '@/utils/creditCardRecommendation'
import { formatCurrency, formatDateLabel, formatMonthLabel, toISODate } from '@/utils/format'
import {
  getTransactionDisplayAmount,
  isInstallmentTransaction,
  type Installment,
  type InstallmentPlan,
} from '@/utils/installments'
import {
  buildMovementEntries,
  groupOperationEntries,
  getEntrySignedAmount,
  type MovementEntry,
} from '@/utils/movementLedger'
import {
  buildCardPeriodGroups,
  RECURRING_PROJECTION_MONTHS,
  type CardPeriodGroup,
} from '@/utils/paymentPeriods'
import { formatCreditPaymentSchedule } from '@/utils/paymentSchedule'
import { stopLinkActivation } from '@/utils/linkClicks'
import { capitalizeLabel, getUserInitials } from '@/utils/text'
import { getTransactionAuthorName } from '@/utils/transactionAuthor'

/** Fecha corta para rangos de ciclo: "16 oct" */
const formatShortDate = (date: Date) =>
  date.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })

/**
 * Movimientos — equivale a `app/(tabs)/transactions.tsx`:
 * búsqueda, filtros (tipo / categorías / método de pago / pendientes),
 * totales del filtro y filas con desglose expandible.
 */
export default function TransactionsScreen() {
  const { transactions, categories, paymentMethods, recurringCharges, loading } = useData()
  const { holidays } = useHolidays()
  const { period, bounds, setAll } = usePeriod()
  const { openFilters, openPeriodPicker, openBreakdown } = useModals()
  const {
    typeFilter,
    setTypeFilter,
    selectedCategories,
    toggleCategory,
    selectedPaymentMethods,
    togglePaymentMethod,
    clearFilters,
    onlyPending,
    setOnlyPending,
  } = useFilters()
  const [search, setSearch] = useState('')
  const [groupingMode, setGroupingMode] = useState<'auto' | 'month' | 'period'>('auto')
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())

  const toggleGroup = (key: string) =>
    setCollapsedGroups((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const query = search.trim().toLowerCase()
  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    selectedCategories.length +
    selectedPaymentMethods.length +
    (onlyPending ? 1 : 0) +
    (query ? 1 : 0)

  /**
   * Filtros que NO dependen de la fecha. Se reutilizan en la agrupación por
   * periodos para incluir el ciclo completo sin perder categoría/búsqueda.
   */
  const matchesNonDateFilters = useCallback(
    (transaction: Transaction) => {
      const typeOk = typeFilter === 'all' || transaction.type === typeFilter
      const pendingOk = !onlyPending || transaction.breakdown_status === 'pending'
      const categoryOk =
        selectedCategories.length === 0 ||
        (transaction.details ?? []).some(
          (detail) => detail.category_id && selectedCategories.includes(detail.category_id)
        )
      const searchOk =
        !query ||
        [transaction.note, transaction.merchant, ...getTransactionBreakdown(transaction).map((detail) => detail.description)]
          .some((value) => value?.toLowerCase().includes(query))
      const paymentOk =
        selectedPaymentMethods.length === 0 ||
        (transaction.payment_method_id != null &&
          selectedPaymentMethods.includes(transaction.payment_method_id))
      return typeOk && categoryOk && pendingOk && searchOk && paymentOk
    },
    [typeFilter, onlyPending, selectedCategories, selectedPaymentMethods, query]
  )

  /**
   * Filas efectivas por mes: una compra a MSI genera una fila informativa en
   * su mes y una fila por parcialidad en cada mes de pago.
   */
  const ledgerEntries = useMemo(
    () =>
      buildMovementEntries({
        transactions,
        paymentMethods,
        holidays,
        includeMsiPurchaseInfo: true,
      }),
    [transactions, paymentMethods, holidays]
  )

  const monthlyEntries = useMemo(
    () =>
      ledgerEntries.filter(
        (entry) =>
          isWithinPeriod(entry.date, bounds) &&
          matchesNonDateFilters(entry.transaction)
      ),
    [ledgerEntries, bounds, matchesNonDateFilters]
  )

  const total = useMemo(
    () =>
      monthlyEntries.reduce(
        (sum, entry) => sum + getEntrySignedAmount(entry),
        0
      ),
    [monthlyEntries]
  )

  // Agrupa por mes respetando el orden (el ledger ya viene por fecha desc)
  const visibleMonthlyEntries = useMemo(() => {
    if (selectedPaymentMethods.length > 0) return monthlyEntries
    return groupOperationEntries(monthlyEntries)
  }, [monthlyEntries, selectedPaymentMethods.length])

  const groups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string
        label: string
        entries: MovementEntry[]
        total: number
        transactionCount: number
        installmentCount: number
      }
    >()
    for (const entry of visibleMonthlyEntries) {
      const [year, month] = entry.date.split('-').map(Number)
      const key = `${year}-${String(month).padStart(2, '0')}`
      let group = map.get(key)
      if (!group) {
        group = {
          key,
          label: formatMonthLabel(new Date(year, month - 1, 1)),
          entries: [],
          total: 0,
          transactionCount: 0,
          installmentCount: 0,
        }
        map.set(key, group)
      }
      group.entries.push(entry)
      group.total += getEntrySignedAmount(entry)
      if (entry.kind === 'msi-installment') {
        group.installmentCount += 1
      } else {
        group.transactionCount += 1
      }
    }
    return [...map.values()]
  }, [visibleMonthlyEntries])

  // Agrupación por periodo de facturación: solo aplica cuando el filtro tiene
  // exactamente una tarjeta de crédito (los ciclos dependen de su día de corte).
  const activeCreditCard = useMemo(() => {
    if (selectedPaymentMethods.length !== 1) return null
    const method = paymentMethods.find((entry) => entry.id === selectedPaymentMethods[0])
    return method && isFinancedPaymentMethod(method.type) && method.closing_day != null ? method : null
  }, [selectedPaymentMethods, paymentMethods])

  useEffect(() => {
    // Al cambiar de tarjeta volvemos al modo automático (periodos)
    setGroupingMode('auto')
  }, [activeCreditCard?.id])

  const usePeriodGroups = !!activeCreditCard && groupingMode !== 'month'

  /** Los compromisos también respetan búsqueda, categoría y tipo. */
  const matchesRecurringFilters = useCallback(
    (charge: RecurringCharge) => {
      if (typeFilter === 'income') return false
      // Una proyección no tiene estado de desglose: en "Pendientes" no aplica.
      if (onlyPending) return false
      if (
        selectedCategories.length > 0 &&
        (!charge.category_id || !selectedCategories.includes(charge.category_id))
      ) {
        return false
      }
      if (query) {
        const haystack = [charge.name, charge.note, charge.category?.name]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(query)) return false
      }
      if (
        selectedPaymentMethods.length > 0 &&
        charge.payment_method_id != null &&
        !selectedPaymentMethods.includes(charge.payment_method_id)
      ) {
        return false
      }
      return true
    },
    [typeFilter, onlyPending, selectedCategories, selectedPaymentMethods, query]
  )

  /**
   * En modo periodos, el rango de fechas selecciona por FECHA LÍMITE DE PAGO
   * y cada grupo incluye su ciclo completo. Las proyecciones recurrentes se
   * limitan a 12 meses desde el mes actual.
   */
  const periodGroups = useMemo(() => {
    if (!usePeriodGroups || !activeCreditCard) return null
    return buildCardPeriodGroups({
      card: activeCreditCard,
      transactions,
      recurringCharges,
      paymentMethods,
      mode: period.mode,
      bounds,
      includeTransaction: matchesNonDateFilters,
      includeRecurring: matchesRecurringFilters,
      holidays,
      projectionMonths: RECURRING_PROJECTION_MONTHS,
    })
  }, [
    usePeriodGroups,
    activeCreditCard,
    transactions,
    recurringCharges,
    paymentMethods,
    period.mode,
    bounds,
    holidays,
    matchesNonDateFilters,
    matchesRecurringFilters,
  ])

  const periodSummary = useMemo(() => {
    if (!periodGroups) return null
    return periodGroups.reduce(
      (summary, group) => ({
        transactions: summary.transactions + group.transactions.length,
        projected:
          summary.projected +
          group.installmentLines.length +
          group.recurringLines.length,
        total: summary.total + group.total,
      }),
      { transactions: 0, projected: 0, total: 0 }
    )
  }, [periodGroups])

  const monthlyTransactionCount = visibleMonthlyEntries.filter(
    (entry) => entry.kind !== 'msi-installment'
  ).length
  const monthlyInstallmentCount = visibleMonthlyEntries.length - monthlyTransactionCount
  const displayCount = periodSummary?.transactions ?? monthlyTransactionCount
  const displayExtraCount = periodSummary?.projected ?? monthlyInstallmentCount
  const displayExtraKind: 'projected' | 'msi' = periodGroups ? 'projected' : 'msi'
  const displayTotal = periodSummary?.total ?? total

  return (
    <YStack gap="$md">
      {/* Periodo */}
      <MonthSelector onOpenPicker={openPeriodPicker} />

      {/* Búsqueda + filtros */}
      <XStack gap="$sm" alignItems="center">
        <XStack
          flex={1}
          alignItems="center"
          gap="$sm"
          height={CONTROL_HEIGHT}
          paddingHorizontal="$md"
          borderRadius="$md"
          borderWidth={1}
          borderColor="$border"
          backgroundColor="$card"
          style={{ transition: CSS_TRANSITION }}
          hoverStyle={{ borderColor: '$borderStrong' }}
          focusWithinStyle={focusRing}>
          <AppIcon name="search" size={17} color="#8A8A8A" />
          <YStack flex={1}>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar por comercio, concepto o nota…"
              height={CONTROL_HEIGHT - 2}
              borderWidth={0}
              backgroundColor="transparent"
              paddingHorizontal={0}
              fontSize={14}
              focusStyle={{ outlineWidth: 0, shadowOpacity: 0 }}
              aria-label="Buscar movimiento"
            />
          </YStack>
          {search.length > 0 ? (
            <XStack
              cursor="pointer"
              style={{ transition: CSS_TRANSITION }}
              pressStyle={{ opacity: 0.6 }}
              hoverStyle={{ opacity: 0.8 }}
              onPress={() => setSearch('')}
              aria-label="Limpiar búsqueda"
              role="button">
              <AppIcon name="close-circle" size={16} color="#8A8A8A" />
            </XStack>
          ) : null}
        </XStack>

        <XStack
          width={CONTROL_HEIGHT}
          height={CONTROL_HEIGHT}
          alignItems="center"
          justifyContent="center"
          borderRadius="$md"
          borderWidth={1}
          position="relative"
          cursor="pointer"
          style={{ transition: CSS_TRANSITION }}
          pressStyle={{ opacity: 0.75 }}
          hoverStyle={{ borderColor: '$primary' }}
          backgroundColor={activeFilterCount > 0 ? '$primaryLight' : '$card'}
          borderColor={activeFilterCount > 0 ? '$primary' : '$border'}
          onPress={openFilters}
          role="button"
          aria-label="Filtros">
          <AppIcon
            name="options-outline"
            size={19}
            color={activeFilterCount > 0 ? palette.primary : '#8A8A8A'}
          />
          {activeFilterCount > 0 ? (
            <YStack
              position="absolute"
              top={-5}
              right={-5}
              minWidth={17}
              height={17}
              paddingHorizontal={4}
              borderRadius="$full"
              alignItems="center"
              justifyContent="center"
              backgroundColor="$primary">
              <Text fontSize={10} fontWeight="800" color="#FFFFFF">
                {activeFilterCount}
              </Text>
            </YStack>
          ) : null}
        </XStack>
      </XStack>

      {/* Chips de filtros activos */}
      {activeFilterCount > 0 ? (
        <XStack flexWrap="wrap" gap="$sm" alignItems="center">
          {typeFilter !== 'all' ? (
            <RemovableChip
              label={typeFilter === 'expense' ? 'Gastos' : 'Ingresos'}
              icon="filter"
              color={palette.primary}
              onRemove={() => setTypeFilter('all')}
            />
          ) : null}
          {onlyPending ? (
            <RemovableChip
              label="Pendientes"
              icon="time"
              color={palette.warning}
              onRemove={() => setOnlyPending(false)}
            />
          ) : null}
          {selectedCategories.map((categoryId) => {
            const category = categories.find((entry) => entry.id === categoryId)
            if (!category) return null
            return (
              <RemovableChip
                key={categoryId}
                label={category.name}
                icon={category.icon}
                color={category.color}
                onRemove={() => toggleCategory(categoryId)}
              />
            )
          })}
          {selectedPaymentMethods.map((methodId) => {
            const method = paymentMethods.find((entry) => entry.id === methodId)
            if (!method) return null
            return (
              <RemovableChip
                key={methodId}
                label={method.name}
                icon={getPaymentMethodIcon(method.type)}
                color={getPaymentMethodColor(method.type)}
                onRemove={() => togglePaymentMethod(methodId)}
              />
            )
          })}
          <Text
            fontSize={12}
            fontWeight="700"
            color="$primary"
            cursor="pointer"
            style={{ transition: CSS_TRANSITION }}
            pressStyle={{ opacity: 0.7 }}
            onPress={() => {
              clearFilters()
              setSearch('')
            }}>
            Limpiar todo
          </Text>
        </XStack>
      ) : null}

      {/* Agrupación por periodos de una tarjeta de crédito */}
      {activeCreditCard ? (
        <XStack alignItems="center" justifyContent="space-between" flexWrap="wrap" gap="$sm">
          <XStack alignItems="center" gap="$sm">
            <Text fontSize={11} fontWeight="600" color="$tabIconDefault">
              Agrupar por
            </Text>
            <GroupingToggle
              value={usePeriodGroups ? 'period' : 'month'}
              onChange={(value) => setGroupingMode(value)}
            />
          </XStack>
          <XStack alignItems="center" gap={4}>
            <AppIcon name="card-outline" size={13} color={palette.muted} />
            <Text fontSize={11} color="$tabIconDefault">
              {activeCreditCard.name} · {formatCreditPaymentSchedule(activeCreditCard)}
            </Text>
          </XStack>
        </XStack>
      ) : null}

      {usePeriodGroups ? (
        <XStack
          alignItems="center"
          gap="$sm"
          paddingHorizontal="$sm"
          paddingVertical="$xs"
          borderRadius="$sm"
          backgroundColor={palette.primary + '0F'}
          borderWidth={1}
          borderColor={palette.primary + '22'}>
          <AppIcon name="information-circle" size={14} color={palette.primary} />
          <Text flex={1} fontSize={11} color="$tabIconDefault">
            {period.mode === 'all'
              ? `Historial completo. Los compromisos recurrentes se proyectan hasta ${RECURRING_PROJECTION_MONTHS} meses.`
              : `El rango selecciona periodos por fecha límite de pago. Cada periodo incluye su ciclo completo; los recurrentes se proyectan desde el mes actual y hasta ${RECURRING_PROJECTION_MONTHS} meses.`}
          </Text>
          {period.mode !== 'all' ? (
            <Text
              fontSize={11}
              fontWeight="700"
              color="$primary"
              cursor="pointer"
              style={{ transition: CSS_TRANSITION }}
              pressStyle={{ opacity: 0.7 }}
              onPress={setAll}
              role="button"
              aria-label="Ver todo el historial">
              Ver todo el historial
            </Text>
          ) : null}
        </XStack>
      ) : null}

      {/* Totales del filtro */}
      <XStack justifyContent="space-between" alignItems="center" paddingHorizontal="$xs">
        <Text fontSize={12} fontWeight="500" color="$tabIconDefault">
          {formatMovementSummary(displayCount, displayExtraCount, displayExtraKind)}
        </Text>
        <Text fontSize={14} fontWeight="800" color={displayTotal >= 0 ? '$income' : '$expense'}>
          {displayTotal >= 0 ? '+' : ''}
          {formatCurrency(displayTotal)}
        </Text>
      </XStack>

      {/* Lista */}
      {loading ? (
        <Text fontSize={14} color="$tabIconDefault">
          Cargando movimientos…
        </Text>
      ) : periodGroups ? (
        periodGroups.length === 0 ? (
          <YStack alignItems="center" gap="$md" paddingVertical="$xxl">
            <AppIcon name="calendar-outline" size={44} color={palette.muted} />
            <Text color="$tabIconDefault" textAlign="center">
              No hay periodos con fecha límite de pago en este rango.
            </Text>
            <Text fontSize={12} color="$tabIconDefault" textAlign="center">
              Prueba con el mes siguiente o cambia la agrupación a «Meses».
            </Text>
          </YStack>
        ) : (
          <YStack gap="$lg">
            {periodGroups.map((group) => {
              const collapsed = collapsedGroups.has(group.key)
              return (
                <YStack
                  key={group.key}
                  borderRadius="$lg"
                  borderWidth={1}
                  borderColor="$border"
                  backgroundColor="$card"
                  overflow="hidden">
                  <PeriodHeader
                    period={group.period}
                    cardName={activeCreditCard?.name ?? 'Tarjeta'}
                    count={group.transactions.length}
                    projectedCount={group.installmentLines.length + group.recurringLines.length}
                    total={group.total}
                    showTotal={periodGroups.length > 1}
                    collapsed={collapsed}
                    onToggle={() => toggleGroup(group.key)}
                  />
                  {!collapsed ? (
                    <>
                      {group.transactions.map((transaction) => (
                        <TransactionRow
                          key={transaction.id}
                          transaction={transaction}
                          onBreakdown={() => openBreakdown(transaction.id)}
                        />
                      ))}
                      <ProjectedCharges
                        installmentLines={group.installmentLines}
                        recurringLines={group.recurringLines}
                        total={group.projectedTotal}
                      />
                    </>
                  ) : null}
                </YStack>
              )
            })}
          </YStack>
        )
      ) : monthlyEntries.length === 0 ? (
        <YStack alignItems="center" gap="$md" paddingVertical="$xxl">
          <AppIcon name="receipt-outline" size={44} color={palette.muted} />
          <Text color="$tabIconDefault" textAlign="center">
            No hay movimientos con estos filtros.
          </Text>
        </YStack>
      ) : (
        <YStack gap="$lg">
          {groups.map((group) => {
            const collapsed = collapsedGroups.has(group.key)
            return (
              <YStack
                key={group.key}
                borderRadius="$lg"
                borderWidth={1}
                borderColor="$border"
                backgroundColor="$card"
                overflow="hidden">
                {/* Cabecera de mes — discreta y colapsable */}
                <XStack
                  alignItems="center"
                  justifyContent="space-between"
                  gap="$md"
                  paddingHorizontal="$md"
                  paddingVertical="$sm"
                  backgroundColor="$background"
                  cursor="pointer"
                  style={{ transition: CSS_TRANSITION }}
                  hoverStyle={{ backgroundColor: '$surfaceHover' }}
                  pressStyle={{ opacity: 0.7 }}
                  onPress={() => toggleGroup(group.key)}
                  role="button"
                  aria-expanded={!collapsed}
                  aria-label={`${collapsed ? 'Expandir' : 'Contraer'} ${group.label}`}>
                  <XStack alignItems="center" gap="$sm" minWidth={0}>
                    <AppIcon
                      name={collapsed ? 'chevron-forward' : 'chevron-down'}
                      size={14}
                      color={palette.muted}
                    />
                    <Text {...TYPO.label} color="$textSecondary" numberOfLines={1}>
                      {group.label}
                    </Text>
                    <Text fontSize={11} fontWeight="600" color="$tabIconDefault">
                      · {formatGroupCount(group.transactionCount, group.installmentCount)}
                    </Text>
                  </XStack>
                  {groups.length > 1 ? (
                    <Text
                      fontSize={12}
                      fontWeight="700"
                      color="$tabIconDefault"
                      style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {group.total >= 0 ? '+' : ''}
                      {formatCurrency(group.total)}
                    </Text>
                  ) : null}
                </XStack>

                {!collapsed
                  ? group.entries.map((entry) => (
                    <TransactionRow
                      key={entry.id}
                      transaction={entry.transaction}
                      onBreakdown={() => openBreakdown(entry.transaction.id)}
                      displayAmount={entry.displayAmount}
                      displayDate={entry.date}
                      muted={entry.muted}
                      installment={
                        entry.kind === 'msi-installment'
                          ? entry.installment
                          : undefined
                      }
                      msiPurchase={
                        entry.kind === 'msi-purchase' ? entry.plan : undefined
                      }
                    />
                  ))
                  : null}
              </YStack>
            )
          })}
        </YStack>
      )}
    </YStack>
  )
}

// ═══════════════════════════════════════════════════════════════
// 🧩 Subcomponentes
// ═══════════════════════════════════════════════════════════════

function RemovableChip({
  label,
  icon,
  color,
  onRemove,
}: {
  label: string
  icon: string
  color: string
  onRemove: () => void
}) {
  return (
    <BorderedChip
      size="sm"
      cursor="pointer"
      style={{ transition: CSS_TRANSITION }}
      pressStyle={{ opacity: 0.7 }}
      hoverStyle={{ opacity: 0.9 }}
      backgroundColor={color + '18'}
      borderColor={color + '55'}
      onPress={onRemove}>
      <AppIcon name={icon} size={12} color={color} />
      <Text fontSize={12} fontWeight="600" color="$text">
        {label}
      </Text>
      <AppIcon name="close" size={12} color={color} />
    </BorderedChip>
  )
}

function GroupingToggle({
  value,
  onChange,
}: {
  value: 'month' | 'period'
  onChange: (value: 'month' | 'period') => void
}) {
  const options: { key: 'month' | 'period'; label: string }[] = [
    { key: 'month', label: 'Meses' },
    { key: 'period', label: 'Periodos' },
  ]

  return (
    <XStack
      gap={2}
      padding={2}
      borderRadius="$md"
      borderWidth={1}
      borderColor="$border"
      backgroundColor="$background">
      {options.map((option) => {
        const active = value === option.key
        return (
          <XStack
            key={option.key}
            height={26}
            paddingHorizontal="$sm"
            borderRadius="$sm"
            alignItems="center"
            justifyContent="center"
            cursor="pointer"
            style={{ transition: CSS_TRANSITION }}
            backgroundColor={active ? '$primaryLight' : 'transparent'}
            pressStyle={{ opacity: 0.8 }}
            onPress={() => onChange(option.key)}
            role="button"
            aria-pressed={active}
            aria-label={option.label}>
            <Text fontSize={11} fontWeight="700" color={active ? '$primary' : '$tabIconDefault'}>
              {option.label}
            </Text>
          </XStack>
        )
      })}
    </XStack>
  )
}

function PeriodHeader({
  period,
  cardName,
  count,
  projectedCount = 0,
  total,
  showTotal,
  collapsed,
  onToggle,
}: {
  period: StatementPeriod
  cardName: string
  count: number
  projectedCount?: number
  total: number
  showTotal: boolean
  collapsed: boolean
  onToggle: () => void
}) {
  const closingLabel = formatDateLabel(toISODate(period.closingDate))

  return (
    <XStack
      alignItems="flex-start"
      justifyContent="space-between"
      gap="$md"
      paddingHorizontal="$md"
      paddingVertical="$sm"
      backgroundColor="$background"
      cursor="pointer"
      style={{ transition: CSS_TRANSITION }}
      hoverStyle={{ backgroundColor: '$surfaceHover' }}
      pressStyle={{ opacity: 0.7 }}
      onPress={onToggle}
      role="button"
      aria-expanded={!collapsed}
      aria-label={`${collapsed ? 'Expandir' : 'Contraer'} periodo con corte ${closingLabel}`}>
      <XStack flex={1} minWidth={0} alignItems="flex-start" gap="$sm">
        <AppIcon
          name={collapsed ? 'chevron-forward' : 'chevron-down'}
          size={14}
          color={palette.muted}
        />
        <YStack flex={1} minWidth={0} gap={2}>
          <Text {...TYPO.label} color="$textSecondary" numberOfLines={1}>
            {cardName} · Corte {closingLabel}
          </Text>
          <Text fontSize={11} color="$tabIconDefault" numberOfLines={1}>
            Ciclo {formatShortDate(period.startDate)} – {formatShortDate(period.closingDate)} ·{' '}
            {count} movimiento{count === 1 ? '' : 's'}
            {projectedCount > 0
              ? ` + ${projectedCount} proyectado${projectedCount === 1 ? '' : 's'}`
              : ''}
            {period.estimated ? ' · Pago estimado' : ` · Pago ${formatShortDate(period.dueDate)}`}
          </Text>
        </YStack>
      </XStack>
      {showTotal ? (
        <Text
          fontSize={12}
          fontWeight="700"
          color="$tabIconDefault"
          style={{ fontVariantNumeric: 'tabular-nums' }}>
          {total >= 0 ? '+' : ''}
          {formatCurrency(total)}
        </Text>
      ) : null}
    </XStack>
  )
}

function formatMovementSummary(
  count: number,
  extra: number,
  kind: 'projected' | 'msi'
) {
  const movements = `${count} movimiento${count === 1 ? '' : 's'}`
  if (extra <= 0) return movements
  const extraText =
    kind === 'projected'
      ? `${extra} proyectado${extra === 1 ? '' : 's'}`
      : `${extra} parcialidad${extra === 1 ? '' : 'es'} MSI`
  if (count === 0) return extraText
  return `${movements} + ${extraText}`
}

function formatGroupCount(transactions: number, installments: number) {
  const parts: string[] = []
  if (transactions > 0) parts.push(`${transactions} mov.`)
  if (installments > 0) {
    parts.push(
      `${installments} parcialidad${installments === 1 ? '' : 'es'} MSI`
    )
  }
  return parts.length > 0 ? parts.join(' + ') : '0 mov.'
}

function TransactionRow({
  transaction,
  onBreakdown,
  displayAmount,
  displayDate,
  muted = false,
  installment,
  msiPurchase,
}: {
  transaction: Transaction
  onBreakdown: () => void
  displayAmount?: number
  displayDate?: string
  muted?: boolean
  installment?: Installment
  msiPurchase?: InstallmentPlan
}) {
  const { user } = useAuth()
  const { householdMembers } = useData()
  const [expanded, setExpanded] = useState(false)

  const isIncome = transaction.type === 'income'
  const isPending = transaction.breakdown_status === 'pending'
  const operation = transaction.operation
  const paymentMethod = transaction.payment_method
  const isMSI = isInstallmentTransaction(transaction)
  const rowAmount = displayAmount ?? getTransactionDisplayAmount(transaction)
  const showAllPayments = !!operation && operation.transactions.length > 1 && Math.abs(rowAmount - operation.amount) < 0.005
  const rowDate = displayDate ?? transaction.date

  const primaryDetail = transaction.details?.[0]
  const categoryIcon = primaryDetail?.category?.icon ?? (isIncome ? 'cash' : 'pricetag')
  const categoryColor = primaryDetail?.category?.color ?? (isIncome ? palette.income : palette.expense)
  const categoryName = primaryDetail?.category?.name ?? (isIncome ? 'Ingreso' : 'Gasto')
  const rawConcept = primaryDetail?.description?.trim() || null
  const rawMerchant = transaction.merchant?.trim() || null
  const concept = rawConcept ? capitalizeLabel(rawConcept) : null
  const merchant = rawMerchant ? capitalizeLabel(rawMerchant) : null
  const title = merchant || concept || categoryName
  const showConcept =
    !!concept &&
    (!merchant ||
      concept.toLocaleLowerCase('es-MX') !== merchant.toLocaleLowerCase('es-MX'))
  const userName = getTransactionAuthorName(transaction.user_id, user, householdMembers)

  const details = getTransactionBreakdown(transaction)
  const hasMultipleDetails = hasVisibleBreakdown(transaction)
  const showPendingAction = isPending

  return (
    <YStack
      borderTopWidth={1}
      borderTopColor="$border"
      borderLeftWidth={2}
      borderLeftColor={showPendingAction ? palette.warning : 'transparent'}>
      {/* Fila compacta: icono de categoría, título + metadatos y monto */}
      <TransactionLink
        transactionId={transaction.id}
        ariaLabel={`Abrir movimiento ${title}`}>
        <XStack
          alignItems="center"
          gap="$md"
          paddingHorizontal="$md"
          paddingVertical={9}
          cursor="pointer"
          style={{ transition: CSS_TRANSITION }}
          hoverStyle={{ backgroundColor: '$surfaceHover' }}
          pressStyle={{ opacity: 0.9 }}>
        <YStack display="none" $gtXs={{ display: 'flex' }} flexShrink={0}>
          <CategoryIcon icon={categoryIcon} color={categoryColor} size={34} />
        </YStack>

        <YStack flex={1} minWidth={0} gap={6}>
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
            {showConcept ? (
              <Text
                fontSize={13}
                fontWeight="600"
                color="$textSecondary"
                numberOfLines={1}
                flexShrink={4}
                minWidth={0}>
                · {concept}
              </Text>
            ) : null}
            {showPendingAction && !showConcept ? (
              <XStack
                flexShrink={0}
                alignSelf="center"
                alignItems="center"
                height={19}
                paddingHorizontal={7}
                borderRadius="$full"
                backgroundColor="$warning12"
                marginLeft={2}>
                <Text
                  fontSize={10}
                  fontWeight="800"
                  textTransform="uppercase"
                  letterSpacing={0.5}
                  color="$warning">
                  Pendiente
                </Text>
              </XStack>
            ) : null}
            {hasMultipleDetails && details.length > 1 ? (
              <Text
                display="none"
                $gtXs={{ display: 'flex' }}
                fontSize={10}
                fontWeight="700"
                color="$tabIconDefault"
                flexShrink={0}>
                +{details.length - 1}
              </Text>
            ) : null}
          </XStack>

          <XStack alignItems="center" gap={8} flexWrap="wrap" minWidth={0}>
            <CategoryTag color={categoryColor} label={categoryName} />
            <Text fontSize={11} color="$tabIconDefault">
              {formatDateLabel(rowDate)}
            </Text>
            <XStack
              alignItems="center"
              gap={4}
              paddingHorizontal={7}
              paddingVertical={1}
              borderRadius="$full"
              backgroundColor="$background"
              aria-label={`Registrado por ${userName}`}>
              <AppIcon name="person-outline" size={11} color={palette.muted} />
              <Text
                display="none"
                $gtXs={{ display: 'flex' }}
                fontSize={11}
                color="$tabIconDefault"
                numberOfLines={1}>
                {userName}
              </Text>
              <Text
                $gtXs={{ display: 'none' }}
                fontSize={11}
                fontWeight="600"
                color="$tabIconDefault">
                {getUserInitials(userName)}
              </Text>
            </XStack>
            {msiPurchase ? (
              <XStack
                alignItems="center"
                gap={4}
                paddingHorizontal={7}
                paddingVertical={1}
                borderRadius="$full"
                backgroundColor={palette.muted + '14'}
                flexShrink={0}>
                <Text fontSize={10} fontWeight="800" letterSpacing={0.1} color="$tabIconDefault">
                  Compra a {msiPurchase.count} MSI
                </Text>
                <Text fontSize={10} color="$tabIconDefault">
                  No cuenta · 1er pago{' '}
                  {msiPurchase.installments[0]
                    ? formatDateLabel(toISODate(msiPurchase.installments[0].dueDate))
                    : '—'}
                </Text>
              </XStack>
            ) : installment ? (
              <XStack
                alignItems="center"
                gap={4}
                paddingHorizontal={6}
                paddingVertical={1}
                borderRadius="$full"
                backgroundColor="$primaryLight"
                flexShrink={0}>
                <Text fontSize={10} fontWeight="800" letterSpacing={0.1} color="$primary">
                  MSI {installment.number}/{transaction.installments_count}
                </Text>
                <Text fontSize={10} color="$tabIconDefault">
                  Pago {formatDateLabel(toISODate(installment.dueDate))}
                  {installment.paid ? ' · pagada' : ''}
                </Text>
              </XStack>
            ) : isMSI ? (
              <XStack
                alignItems="center"
                gap={4}
                paddingHorizontal={6}
                paddingVertical={1}
                borderRadius="$full"
                backgroundColor="$primaryLight"
                flexShrink={0}>
                <Text fontSize={10} fontWeight="800" letterSpacing={0.1} color="$primary">
                  MSI 1/{transaction.installments_count}
                </Text>
                <Text fontSize={10} color="$tabIconDefault">
                  de {formatCurrency(transaction.amount)}
                </Text>
              </XStack>
            ) : null}
            {showPendingAction && showConcept ? (
              <Text
                display="none"
                $gtXs={{ display: 'flex' }}
                fontSize={10}
                fontWeight="800"
                textTransform="uppercase"
                letterSpacing={0.4}
                color="$warning">
                Pendiente
              </Text>
            ) : null}
            {showPendingAction ? (
              <XStack
                display="none"
                $gtXs={{ display: 'flex' }}
                alignItems="center"
                gap={3}
                height={20}
                paddingHorizontal={7}
                borderRadius="$full"
                backgroundColor="$warning12"
                cursor="pointer"
                style={{ transition: CSS_TRANSITION }}
                hoverStyle={{ opacity: 0.85 }}
                pressStyle={{ opacity: 0.7 }}
                onPress={(event) => {
                  stopLinkActivation(event)
                  onBreakdown()
                }}
                role="button"
                aria-label="Desglosar ticket">
                <AppIcon name="create-outline" size={11} color={palette.warning} />
                <Text fontSize={10} fontWeight="800" color="$warning">
                  Desglosar
                </Text>
              </XStack>
            ) : null}
            {hasMultipleDetails ? (
              <XStack
                alignItems="center"
                gap={3}
                cursor="pointer"
                style={{ transition: CSS_TRANSITION }}
                hoverStyle={{ opacity: 0.8 }}
                pressStyle={{ opacity: 0.6 }}
                onPress={(event) => {
                  stopLinkActivation(event)
                  setExpanded((value) => !value)
                }}
                role="button"
                aria-expanded={expanded}
                aria-label={expanded ? 'Ocultar desglose' : (transaction.operation?.transactions.length ?? 0) > 1 ? `Ver ticket compartido (${details.length})` : `Ver desglose (${details.length})`}>
                <AppIcon
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={12}
                  color={palette.muted}
                />
                <Text fontSize={11} fontWeight="600" color="$tabIconDefault">
                  {expanded ? 'Ocultar desglose' : (transaction.operation?.transactions.length ?? 0) > 1 ? `Ver ticket compartido (${details.length})` : `Ver desglose (${details.length})`}
                </Text>
              </XStack>
            ) : null}
          </XStack>
        </YStack>

        <YStack alignItems="flex-end" gap={1} flexShrink={0}>
          <Text
            fontSize={14}
            fontWeight="800"
            letterSpacing={-0.1}
            color={muted ? '$tabIconDefault' : isIncome ? '$income' : '$expense'}
            opacity={muted ? 0.65 : 1}
            style={{ fontVariantNumeric: 'tabular-nums' }}>
            {isIncome ? '+' : '-'}
            {formatCurrency(rowAmount)}
          </Text>
          {paymentMethod ? (
            <Text fontSize={10} color="$tabIconDefault" numberOfLines={1} maxWidth={130}>
              {showAllPayments ? `${operation!.transactions.length} medios de pago` : paymentMethod.name}
            </Text>
          ) : null}
        </YStack>

        {/* Columna fija móvil: lápiz de desglose o espacio para alinear importes */}
        <YStack
          display="flex"
          $gtXs={{ display: 'none' }}
          width={22}
          height={22}
          alignItems="center"
          justifyContent="center"
          flexShrink={0}>
          {showPendingAction ? (
            <XStack
              width={22}
              height={22}
              alignItems="center"
              justifyContent="center"
              borderRadius="$sm"
              cursor="pointer"
              hoverStyle={{ backgroundColor: '$background' }}
              pressStyle={{ opacity: 0.6 }}
              onPress={(event) => {
                stopLinkActivation(event)
                onBreakdown()
              }}
              role="button"
              aria-label="Desglosar ticket">
              <AppIcon name="create-outline" size={13} color={palette.warning} />
            </XStack>
          ) : null}
        </YStack>
      </XStack>
      </TransactionLink>

      {/* Desglose expandible con transición de altura */}
      {hasMultipleDetails ? (
        <YStack
          aria-hidden={!expanded}
          style={{
            display: 'grid',
            gridTemplateRows: expanded ? '1fr' : '0fr',
            transition: 'grid-template-rows 200ms ease',
          }}>
          <YStack style={{ overflow: 'hidden', minHeight: 0 }}>
            <YStack paddingHorizontal="$md" paddingTop="$sm" paddingBottom="$sm">
              {transaction.operation ? (
                <XStack alignItems="center" justifyContent="space-between" gap="$sm" flexWrap="wrap" paddingBottom="$sm">
                  <Text fontSize={12} color="$textSecondary">
                    Total de la operación {formatCurrency(transaction.operation.amount)}{!showAllPayments ? ` · Este cargo ${formatCurrency(rowAmount)}` : ''}
                  </Text>
                  <Text fontSize={12} fontWeight="700" color="$primary" cursor="pointer"
                    role="button" aria-label="Editar ticket compartido" tabIndex={0}
                    onPress={onBreakdown} onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onBreakdown()
                      }
                    }}>
                    Editar ticket
                  </Text>
                </XStack>
              ) : null}
              {showAllPayments ? (
                <YStack gap="$xs" paddingBottom="$sm">
                  {operation!.transactions.map((payment) => (
                    <XStack key={payment.id} justifyContent="space-between" gap="$sm">
                      <Text fontSize={12} color="$textSecondary">{payment.payment_method?.name ?? 'Medio de pago'}</Text>
                      <Text fontSize={12} fontWeight="700" color="$text">{formatCurrency(payment.amount)}</Text>
                    </XStack>
                  ))}
                </YStack>
              ) : null}
              <YStack
                gap={1}
                paddingHorizontal="$sm"
                paddingVertical={6}
                borderRadius="$md"
                borderWidth={1}
                borderColor="$border"
                backgroundColor="$background">
                {details.map((detail, index) => (
                  <XStack
                    key={detail.id}
                    alignItems="center"
                    gap="$sm"
                    paddingVertical={5}
                    borderTopWidth={index === 0 ? 0 : 1}
                    borderTopColor="$border">
                    <CategoryIcon
                      icon={detail.category?.icon ?? 'pricetag'}
                      color={detail.category?.color ?? '#8A8A8A'}
                      size={24}
                    />
                    <YStack flex={1} minWidth={0} gap={1}>
                      <Text fontSize={13} fontWeight="600" color="$text" numberOfLines={1}>
                        {detail.description || detail.category?.name || 'Ítem'}
                      </Text>
                      {detail.description &&
                        detail.category?.name &&
                        detail.description !== detail.category.name ? (
                        <Text fontSize={11} color="$tabIconDefault" numberOfLines={1}>
                          {detail.category.name}
                        </Text>
                      ) : null}
                    </YStack>
                    <Text
                      fontSize={13}
                      fontWeight="700"
                      color="$text"
                      style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatCurrency(detail.quantity * detail.unit_price)}
                    </Text>
                  </XStack>
                ))}
              </YStack>
            </YStack>
          </YStack>
        </YStack>
      ) : null}
    </YStack>
  )
}

function ProjectedCharges({
  installmentLines,
  recurringLines,
  total,
}: {
  installmentLines: CardPeriodGroup['installmentLines']
  recurringLines: CardPeriodGroup['recurringLines']
  total: number
}) {
  if (installmentLines.length === 0 && recurringLines.length === 0) return null

  return (
    <YStack
      gap="$sm"
      padding="$md"
      borderTopWidth={1}
      borderTopColor={palette.primary + '2E'}
      backgroundColor={palette.primary + '08'}>
      <XStack alignItems="center" justifyContent="space-between" gap="$md">
        <XStack alignItems="center" gap="$xs">
          <AppIcon name="time" size={14} color={palette.primary} />
          <Text fontSize={11} fontWeight="800" textTransform="uppercase" letterSpacing={0.5} color="$primary">
            Cargos proyectados
          </Text>
        </XStack>
        <Text fontSize={12} fontWeight="800" color="$primary">
          {formatCurrency(total)}
        </Text>
      </XStack>

      {installmentLines.map((line) => {
        const detail = line.transaction.details?.[0]
        return (
          <TransactionLink
            key={line.id}
            transactionId={line.transaction.id}
            ariaLabel={`Abrir compra a MSI ${line.label}`}>
            <XStack
              alignItems="center"
              gap="$sm"
              paddingVertical="$xs"
              cursor="pointer"
              hoverStyle={{ opacity: 0.82 }}
              pressStyle={{ opacity: 0.7 }}>
              <CategoryIcon
                icon={detail?.category?.icon ?? 'card'}
                color={detail?.category?.color ?? palette.primary}
                size={28}
              />
              <YStack flex={1} minWidth={0} gap={1}>
                <Text fontSize={13} fontWeight="600" color="$text" numberOfLines={1}>
                  {line.label}
                </Text>
                <Text fontSize={11} color="$tabIconDefault" numberOfLines={1}>
                  MSI {line.installment.number}/{line.transaction.installments_count}
                  {line.installment.paid ? ' · cubierta' : ''} · Pago{' '}
                  {formatDateLabel(toISODate(line.installment.dueDate))}
                </Text>
              </YStack>
              <Text fontSize={13} fontWeight="700" color={line.installment.paid ? '$tabIconDefault' : '$text'}>
                {formatCurrency(line.amount)}
              </Text>
            </XStack>
          </TransactionLink>
        )
      })}

      {recurringLines.map((line) => (
        <XStack key={line.id} alignItems="center" gap="$sm" paddingVertical="$xs">
          <CategoryIcon
            icon={line.charge.category?.icon ?? 'repeat'}
            color={line.charge.category?.color ?? palette.warning}
            size={28}
          />
          <YStack flex={1} minWidth={0} gap={1}>
            <XStack alignItems="center" gap="$xs">
              <Text fontSize={13} fontWeight="600" color="$text" numberOfLines={1}>
                {line.label}
              </Text>
              {line.occurrence.estimated ? (
                <Text fontSize={9} fontWeight="800" textTransform="uppercase" color="$warning">
                  Est.
                </Text>
              ) : null}
            </XStack>
            <Text fontSize={11} color="$tabIconDefault" numberOfLines={1}>
              Recurrente · día {line.charge.charge_day} · Pago{' '}
              {formatDateLabel(toISODate(line.occurrence.dueDate))}
            </Text>
          </YStack>
          <Text fontSize={13} fontWeight="700" color="$text">
            {formatCurrency(line.amount)}
          </Text>
        </XStack>
      ))}

      <Text fontSize={10} color="$tabIconDefault">
        Proyección informativa. El pago real se registra como movimiento.
      </Text>
    </YStack>
  )
}

function CategoryTag({ color, label }: { color: string; label: string }) {
  return (
    <XStack
      alignItems="center"
      paddingHorizontal={7}
      paddingVertical={1}
      borderRadius="$full"
      backgroundColor={color + '1A'}>
      <Text fontSize={11} fontWeight="600" color="$textSecondary" numberOfLines={1}>
        {label}
      </Text>
    </XStack>
  )
}
