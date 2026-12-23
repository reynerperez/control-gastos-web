import { createPortal } from 'react-dom'
import { BreakdownCount, MovementCategoryBadge } from '@/components/transaction/MovementSummary'
import { DuplicateReview, Trash } from '@/components/DuplicateReview'
import { Modal } from '@/components/ui/Modal'
import { buttonKeys } from '@/utils/buttonKeys'
import { palette, getPaymentMethodColor, translucent } from '@/constants/webTheme'
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Text, XStack, YStack, useMedia } from 'tamagui'

import { getPaymentMethodIcon, isFinancedPaymentMethod } from '@/utils/paymentMethod'
import { ActiveFilterChips, PaymentMethodFilterChips, RemovableFilterChip } from '@/components/filters/ActiveFilterChips'
import { BulkMovementModal } from '@/components/modals/BulkMovementModal'
import { useMovementLongPress } from '@/hooks/useMovementLongPress'
import { useMobileSheet } from '@/hooks/useMobileSheet'
import { MovementExportModal } from '@/components/modals/MovementExportModal'
import { FilterButton } from '@/components/filters/FilterControls'
import { indexMovementSelection, selectionSummary, toggleSelection } from '@/utils/movementSelection'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { ActionsMenu } from '@/components/ui/ActionsMenu'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { TextInput } from '@/components/ui/Field'
import { AppIcon } from '@/components/ui/Icon'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { MonthSelector } from '@/components/ui/MonthSelector'
import { TransactionLink } from '@/components/ui/TransactionLink'
import { CONTROL_HEIGHT, focusRing, CSS_TRANSITION, TYPO } from '@/constants/ui'
import { useAuth } from '@/contexts/AuthContext'
import { useFilters } from '@/contexts/FiltersContext'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useModals } from '@/contexts/ModalsContext'
import { isWithinPeriod, usePeriod } from '@/contexts/PeriodContext'
import { getMovementPresentation } from '@/utils/movementPresentation'
import { getTransactionBreakdown } from '@/utils/transactionBreakdown'
import { useData } from '@/hooks/useData'
import { useMovementLedger } from '@/hooks/useMovementLedger'
import { RecurringCharge, Transaction } from '@/types'
import { parseISODate } from '@/utils/bankingDates'
import { formatCurrency, formatDateLabel, formatMonthLabel, formatNumber, toISODate } from '@/utils/format'
import {
  getTransactionDisplayAmount,
  isInstallmentTransaction,
  type Installment,
  type InstallmentPlan,
} from '@/utils/installments'
import {
  groupOperationEntries,
  getEntrySignedAmount,
  type MovementEntry,
} from '@/utils/movementLedger'
import {
  buildCardPeriodGroups,
  RECURRING_PROJECTION_MONTHS,
  type CardPeriodGroup,
} from '@/utils/paymentPeriods'
import { getCardStatementTotals } from '@/utils/cardStatementAmounts'
import { formatCreditPaymentSchedule } from '@/utils/paymentSchedule'
import { stopLinkActivation } from '@/utils/linkClicks'
import { capitalizeLabel } from '@/utils/text'
import { getTransactionAuthorName } from '@/utils/transactionAuthor'

/** Fecha corta para rangos de ciclo: "16 oct" */
const formatShortDate = (date: Date) =>
  date.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })

const MSI_ROW_BORDER = translucent(palette.credit, 14)

const sortOptions = [
  { value: 'date-desc', title: 'Fecha · Más recientes primero', icon: 'arrow-down' },
  { value: 'date-asc', title: 'Fecha · Más antiguos primero', icon: 'arrow-up' },
  { value: 'amount-desc', title: 'Monto · De mayor a menor', icon: 'arrow-down' },
  { value: 'amount-asc', title: 'Monto · De menor a mayor', icon: 'arrow-up' },
] as const
type MovementSort = typeof sortOptions[number]['value']

type DatedMovement = { date: string; installment?: Installment; displayAmount: number }

function sortMovements<T extends DatedMovement>(items: T[], sort: MovementSort) {
  return [...items].sort((a, b) => {
    const dateDesc = b.date.localeCompare(a.date)
    if (sort === 'date-asc') return -dateDesc
    if (sort === 'amount-asc') return a.displayAmount - b.displayAmount || dateDesc
    if (sort === 'amount-desc') return b.displayAmount - a.displayAmount || dateDesc
    return dateDesc
  })
}

type PeriodMovement = DatedMovement & {
  id: string
  transaction: Transaction
}

/**
 * Movimientos — equivale a `app/(tabs)/transactions.tsx`:
 * búsqueda, filtros (tipo / categorías / método de pago / pendientes),
 * totales del filtro y filas con desglose expandible.
 */
export default function TransactionsScreen() {
  const { transactions, categories, paymentMethods, recurringCharges, cardStatements, householdMembers, loading, historyError } = useData()
  const { user } = useAuth()
  const { holidays } = useHolidays()
  const { period, bounds, setAll } = usePeriod()
  const { openFilters, openPeriodPicker } = useModals()
  const {
    typeFilter,
    setTypeFilter,
    selectedCategories,
    toggleCategory,
    selectedPaymentMethods,
    togglePaymentMethod,
    clearFilters,
    hideMsi,
    setHideMsi,
    onlyPending,
    setOnlyPending,
  } = useFilters()
  const { sm } = useMedia()
  // Las marcas solo sirven para cotejar el estado de cuenta en esta pestaña.
  const [selecting, setSelecting] = useState(false)
  const reviewKey = `movimientos:revisados:${user?.id}`
  const [reviewed, setReviewed] = useState<Set<string>>(() => {
    try {
      const ids = JSON.parse(sessionStorage.getItem(reviewKey) ?? '[]')
      if (Array.isArray(ids)) return new Set(ids)
    } catch {
      // El navegador puede bloquear el almacenamiento de sesión.
    }
    return new Set()
  })
  useEffect(() => {
    try {
      if (reviewed.size) sessionStorage.setItem(reviewKey, JSON.stringify([...reviewed]))
      else sessionStorage.removeItem(reviewKey)
    } catch {
      // Se puede seguir revisando en memoria.
    }
  }, [reviewKey, reviewed])

  const [sort, setSort] = useState<MovementSort>('date-desc')
  const byAmount = sort === 'amount-desc' || sort === 'amount-asc'
  const [search, setSearch] = useState('')
  const [action, setAction] = useState<'bulk' | 'export' | 'review' | 'trash' | null>(null)
  const mobile = useMobileSheet()
  const actionHost = action && action !== 'export' ? document.getElementById('sheet-root') : null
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
    (hideMsi ? 1 : 0) +
    (onlyPending ? 1 : 0) +
    (query ? 1 : 0)

  /**
   * Filtros que NO dependen de la fecha. Se reutilizan en la agrupación por
   * periodos para incluir el ciclo completo sin perder categoría/búsqueda.
   */
  const matchesNonDateFilters = useCallback(
    (transaction: Transaction) => {
      if (hideMsi && isInstallmentTransaction(transaction)) return false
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
    [typeFilter, hideMsi, onlyPending, selectedCategories, selectedPaymentMethods, query]
  )

  /**
   * Filas efectivas por mes: una compra a MSI genera una fila informativa en
   * su mes y una fila por parcialidad en cada mes de pago.
   */
  const ledgerEntries = useMovementLedger(transactions, paymentMethods, holidays)

  const selectionItems = useMemo(() => indexMovementSelection(ledgerEntries), [ledgerEntries])
  const selectionAnchor = useRef<string | null>(null)
  const startSelection = useCallback((id: string) => {
    selectionAnchor.current = id
    setReviewed(previous => previous.has(id) ? previous : toggleSelection(previous, id, selectionItems))
    setSelecting(true)
  }, [selectionItems])
  const movementList = useMovementLongPress(mobile, startSelection)

  const clearSelection = () => {
    selectionAnchor.current = null
    setReviewed(new Set())
  }
  const finishSelection = () => {
    selectionAnchor.current = null
    setSelecting(false)
  }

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
    const months = [...map.values()]
    return sort === 'date-asc' ? months.reverse() : months
  }, [visibleMonthlyEntries, sort])

  // Agrupación por periodo de facturación: solo aplica cuando el filtro tiene
  // exactamente una tarjeta de crédito (los ciclos dependen de su día de corte).
  const activeCreditCard = useMemo(() => {
    if (selectedPaymentMethods.length !== 1) return null
    const method = paymentMethods.find((entry) => entry.id === selectedPaymentMethods[0])
    return method && isFinancedPaymentMethod(method.type) && method.closing_day != null ? method : null
  }, [selectedPaymentMethods, paymentMethods])

  const cardId = activeCreditCard?.id
  const [groupingCardId, setGroupingCardId] = useState(cardId)
  if (groupingCardId !== cardId) {
    // Solo volvemos al modo automático al cambiar de tarjeta.
    setGroupingCardId(cardId)
    setGroupingMode('auto')
  }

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
   * En modo periodos, el rango selecciona por fecha de corte y cada grupo
   * incluye su ciclo completo. Las proyecciones recurrentes se
   * limitan a 12 meses desde el mes actual.
   */
  const periodGroups = useMemo(() => {
    if (!usePeriodGroups || !activeCreditCard) return null
    const cycles = buildCardPeriodGroups({
      card: activeCreditCard,
      transactions,
      recurringCharges,
      paymentMethods,
      mode: period.mode,
      bounds,
      filterBy: 'closing',
      includeTransaction: matchesNonDateFilters,
      includeRecurring: matchesRecurringFilters,
      holidays,
      projectionMonths: RECURRING_PROJECTION_MONTHS,
    }).map((group) => {
      const movements: PeriodMovement[] = [
        ...group.transactions.map((transaction) => {
          // En el periodo de compra la fila de MSI muestra la primera parcialidad.
          const first = `msi:${transaction.id}:1`
          const id = selectionItems.has(first) ? first : `tx:${transaction.id}`
          return { id, date: transaction.date, displayAmount: getTransactionDisplayAmount(transaction), transaction }
        }),
        ...group.installmentLines.map(({ id, transaction, installment }) => ({
          id: `msi:${id}`,
          date: toISODate(installment.closingDate),
          transaction,
          displayAmount: installment.amount,
          installment,
        })),
      ]
      return { ...group, movements }
    })
    return sort === 'date-asc' ? cycles.reverse() : cycles
  }, [
    sort,
    usePeriodGroups,
    selectionItems,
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
        installments: summary.installments + group.installmentLines.length,
        recurring: summary.recurring + group.recurringLines.length,
        total: summary.total + group.total,
      }),
      { transactions: 0, installments: 0, recurring: 0, total: 0 }
    )
  }, [periodGroups])

  const monthlyTransactionCount = visibleMonthlyEntries.filter(
    (entry) => entry.kind !== 'msi-installment'
  ).length
  const monthlyInstallmentCount = visibleMonthlyEntries.length - monthlyTransactionCount
  const displayCountLabel = periodSummary
    ? formatPeriodSummary(periodSummary.transactions, periodSummary.installments, periodSummary.recurring)
    : formatMovementSummary(monthlyTransactionCount, monthlyInstallmentCount)
  const displayTotal = periodSummary?.total ?? total
  const groupCount = periodGroups?.length ?? groups.length

  const visibleIds = useMemo(() => new Set(periodGroups
    ? periodGroups.flatMap(group => group.movements.map(row => row.id))
    : visibleMonthlyEntries.map(row => row.id)), [periodGroups, visibleMonthlyEntries])
  const selection = selectionSummary(reviewed, selectionItems, visibleIds)

  const toggleReviewed = useCallback((id: string, shift: boolean) => {
    const anchor = selectionAnchor.current
    if (shift && anchor && anchor !== id) {
      // Usa el mismo orden que las filas, incluso si la carga progresiva aún no las montó.
      const lists: PeriodMovement[][] = periodGroups
        ? periodGroups.filter(group => !collapsedGroups.has(group.key)).map(group => group.movements)
        : byAmount ? [visibleMonthlyEntries]
        : groups.filter(group => !collapsedGroups.has(group.key)).map(group => group.entries)
      const order = lists.flatMap(rows => sortMovements(rows, sort).map(row => row.id))
      if (order.includes(anchor)) {
        setReviewed(previous => toggleSelection(previous, id, selectionItems, { anchor, order }))
        return
      }
    }
    selectionAnchor.current = id
    setReviewed(previous => toggleSelection(previous, id, selectionItems))
  }, [selectionItems, periodGroups, byAmount, visibleMonthlyEntries, groups, collapsedGroups, sort])

  const renderPeriodMovement = useCallback(({ id, transaction, installment }: PeriodMovement, index: number, accentDivider: boolean) => (
    <TransactionRow
      key={id}
      reviewId={id}
      reviewed={reviewed.has(id)}
      onReview={selecting ? toggleReviewed : undefined}
      transaction={transaction}
      showDivider={index > 0}
      accentDivider={accentDivider}
      userName={getTransactionAuthorName(transaction.user_id, user, householdMembers)}
      displayAmount={installment?.amount}
      installment={installment}
    />
  ), [user, householdMembers, reviewed, selecting, toggleReviewed])

  const renderLedgerEntry = useCallback((entry: MovementEntry, index: number, accentDivider: boolean) => (
    <TransactionRow
      key={entry.id}
      reviewId={entry.id}
      reviewed={reviewed.has(entry.id)}
      onReview={selecting ? toggleReviewed : undefined}
      transaction={entry.transaction}
      showDivider={index > 0}
      accentDivider={accentDivider}
      userName={getTransactionAuthorName(entry.transaction.user_id, user, householdMembers)}
      displayAmount={entry.displayAmount}
      muted={entry.muted}
      installment={entry.kind === 'msi-installment' ? entry.installment : undefined}
      msiPurchase={entry.kind === 'msi-purchase' ? entry.plan : undefined}
    />
  ), [user, householdMembers, reviewed, selecting, toggleReviewed])

  return (
    <YStack gap="$lg" ref={node => { movementList.current = node instanceof HTMLElement ? node : null }}>
      {/* Periodo */}
      <MonthSelector onOpenPicker={openPeriodPicker} />

      {/* Búsqueda + filtros */}
      <XStack gap="$sm" alignItems="center">
        <XStack
          flex={1}
          alignItems="center"
          gap="$sm"
          className="field-control"
          height={CONTROL_HEIGHT}
          paddingHorizontal="$md"
          borderRadius="$md"
          borderWidth={1}
          borderColor="$border"
          backgroundColor="$card"
          style={{ transition: CSS_TRANSITION }}
          hoverStyle={{ borderColor: '$borderStrong' }}
          focusWithinStyle={focusRing}>
          <AppIcon name="search" size={17} color={palette.muted} />
          <YStack flex={1}>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={sm ? 'Buscar…' : 'Buscar por comercio, concepto o nota…'}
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
              {...buttonKeys(() => setSearch(''))}
              onPress={() => setSearch('')}
              aria-label="Limpiar búsqueda"
              role="button">
              <AppIcon name="close-circle" size={16} color={palette.muted} />
            </XStack>
          ) : null}
        </XStack>

        <FilterButton icon="funnel" count={activeFilterCount} onPress={openFilters} />
        <ActionsMenu label="Ordenar movimientos" icon="sort" active={sort !== 'date-desc'}
          actions={sortOptions.map(({ value, title, icon }) => ({
            title,
            icon: sort === value ? 'checkmark' : icon,
            ariaLabel: sort === value ? title + ', seleccionado' : title,
            onPress: () => setSort(value),
          }))} />
        {!loading && !historyError && (
          <ActionsMenu label="Acciones de movimientos" actions={[
            {
              title: selecting ? 'Salir de selección' : 'Seleccionar',
              icon: 'checkbox',
              ariaLabel: selecting ? 'Salir de selección' : 'Seleccionar movimientos',
              subtitle: selection.count
                ? `${formatNumber(selection.count)} ${selection.count === 1 ? 'seleccionado' : 'seleccionados'}`
                : selecting ? 'Volver a los detalles' : 'Ver cantidad y total',
              disabled: !selecting && !groupCount && !selection.count,
              onPress: selecting ? finishSelection : () => setSelecting(true),
            },
            {
              title: 'Exportar', icon: 'download-outline', ariaLabel: 'Exportar movimientos',
              subtitle: groupCount ? 'Excel o CSV' : 'Sin movimientos para exportar',
              disabled: !groupCount, onPress: () => setAction('export'),
            },
            {
              title: 'Duplicados', icon: 'copy-outline', ariaLabel: 'Revisar duplicados',
              subtitle: 'Comparar coincidencias', onPress: () => setAction('review'),
            },
            {
              title: 'Papelera', icon: 'trash-outline', ariaLabel: 'Abrir papelera',
              subtitle: 'Recuperar movimientos', onPress: () => setAction('trash'),
            },
            ...mobile ? [] : [{
              title: 'Agregar en lote', icon: 'list', ariaLabel: 'Agregar en lote',
              subtitle: 'Registrar varios gastos', onPress: () => setAction('bulk'),
            }],
          ]} />
        )}
        {actionHost && createPortal(
          action === 'bulk' ? <BulkMovementModal onClose={() => setAction(null)} /> :
          <Modal open title={action === 'trash' ? 'Papelera' : 'Posibles duplicados'} className="duplicate-review" width={600} onClose={() => setAction(null)}>
            {action === 'trash' ? <Trash /> : <DuplicateReview entries={monthlyEntries} periods={periodGroups} detailLink={(id, label) => (
              <a href={`/movimientos/${id}`} className="transaction-link review-link" target="_blank" rel="noopener noreferrer"
                aria-label={label + ' en otra pestaña'}>
                {label} <AppIcon name="open-outline" color="currentColor" size={15} />
              </a>
            )} />}
          </Modal>, actionHost
        )}
        {!loading && !historyError && groupCount > 0 && (
          <MovementExportModal
            open={action === 'export'}
            onClose={() => setAction(null)}
            entries={monthlyEntries}
            periods={periodGroups}
            methods={paymentMethods}
            author={id => getTransactionAuthorName(id, user, householdMembers)}
            total={displayTotal}
            summary={displayCountLabel}
            filters={[
              ...(typeFilter === 'all' ? [] : [typeFilter === 'expense' ? 'Gastos' : 'Ingresos']),
              ...(hideMsi ? ['Sin MSI'] : []),
              ...(onlyPending ? ['Pendientes'] : []),
              ...categories.filter(item => selectedCategories.includes(item.id)).map(item => item.name),
              ...paymentMethods.filter(item => selectedPaymentMethods.includes(item.id)).map(item => item.name),
              ...(query ? ['«' + search.trim() + '»'] : []),
            ]}
          />
        )}
      </XStack>

      {selecting && (
        <XStack
          className="ui-reveal movement-toolbar"
          style={{ position: 'sticky', top: 0, zIndex: 2 }}
          backgroundColor="$primaryLight" borderRadius="$md"
          alignItems="center" justifyContent="space-between" flexWrap="wrap"
          gap="$sm" paddingHorizontal="$sm" paddingVertical="$sm">
          <YStack role="status" aria-live="polite" gap="$xs" paddingLeft="$xs" flex={1} minWidth={104}>
            {selection.count ? (
              <>
                <Text {...TYPO.caption} color="$textSecondary">
                  {formatNumber(selection.count)} {selection.count === 1 ? 'seleccionado' : 'seleccionados'}
                  {selection.hidden > 0 ? ` · ${formatNumber(selection.hidden)} fuera del filtro` : ''}
                </Text>
                <MovementTotal amount={selection.total} />
              </>
            ) : (
              <Text {...TYPO.body} color="$text">
                {sm ? 'Toca una fila para seleccionarla' : 'Selecciona una fila o usa Mayús + clic para marcar un rango'}
              </Text>
            )}
          </YStack>
          {selection.count > 0 && (
            <Text {...TYPO.caption} color="$primary" fontWeight="700" cursor="pointer"
              className="clear-selection" role="button" aria-label="Deseleccionar todo" paddingVertical="$xs"
              {...buttonKeys(clearSelection)} onPress={clearSelection}>
              Deseleccionar todo
            </Text>
          )}
          <Button title="Listo" ariaLabel="Finalizar selección" size="sm" onPress={finishSelection} />
        </XStack>
      )}

      {/* Chips de filtros activos */}
      {activeFilterCount > 0 ? (
        <ActiveFilterChips onClear={() => {
          clearFilters()
          setSearch('')
        }}>
          {typeFilter !== 'all' ? (
            <RemovableFilterChip
              label={typeFilter === 'expense' ? 'Gastos' : 'Ingresos'}
              icon="filter"
              color={palette.primary}
              onRemove={() => setTypeFilter('all')}
            />
          ) : null}
          {hideMsi && (
            <RemovableFilterChip label="Sin MSI" icon="funnel" color={palette.primary} onRemove={() => setHideMsi(false)} />
          )}
          {onlyPending ? (
            <RemovableFilterChip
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
              <RemovableFilterChip
                key={categoryId}
                label={category.name}
                icon={category.icon}
                color={category.color}
                onRemove={() => toggleCategory(categoryId)}
              />
            )
          })}
          <PaymentMethodFilterChips
            methods={paymentMethods}
            selectedIds={selectedPaymentMethods}
            onRemove={togglePaymentMethod}
          />
        </ActiveFilterChips>
      ) : null}

      {/* Agrupación por periodos de una tarjeta de crédito */}
      {activeCreditCard ? (
        <XStack alignItems="center" justifyContent="space-between" flexWrap="wrap" gap="$sm">
          <XStack alignItems="center" gap="$sm">
            <Text fontSize={11} fontWeight="600" color="$tabIconDefault">
              Agrupar por
            </Text>
            <SegmentedControl
              label="Agrupar por"
              options={[{ key: 'month', label: 'Meses' }, { key: 'period', label: 'Periodos' }] as const}
              value={usePeriodGroups ? 'period' : 'month'}
              onChange={setGroupingMode}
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
          backgroundColor={translucent(palette.primary, 6)}
          borderWidth={1}
          borderColor={translucent(palette.primary, 13)}>
          <AppIcon name="information-circle" size={14} color={palette.primary} />
          <Text flex={1} fontSize={11} color="$tabIconDefault">
            {period.mode === 'all'
              ? `Historial completo. Los compromisos recurrentes se proyectan hasta ${RECURRING_PROJECTION_MONTHS} meses.`
              : `El rango muestra los cortes que caen dentro de esas fechas, con el ciclo completo de cada uno. Los recurrentes se proyectan hasta ${RECURRING_PROJECTION_MONTHS} meses.`}
          </Text>
          {period.mode !== 'all' ? (
            <Text
              fontSize={11}
              fontWeight="700"
              color="$primary"
              cursor="pointer"
              style={{ transition: CSS_TRANSITION }}
              pressStyle={{ opacity: 0.7 }}
              {...buttonKeys(setAll)}
              onPress={setAll}
              role="button"
              aria-label="Ver todo el historial">
              Ver todo el historial
            </Text>
          ) : null}
        </XStack>
      ) : null}

      {(groupCount > 1 || (byAmount && !periodGroups && groupCount > 0)) && !loading ? (
        <XStack
          role="group"
          aria-label="Resumen de movimientos"
          justifyContent="space-between"
          alignItems="center"
          paddingHorizontal="$xs"
          paddingBottom="$lg">
          <Text {...TYPO.caption} color="$textSecondary">
            {displayCountLabel}
          </Text>
          <MovementTotal amount={displayTotal} />
        </XStack>
      ) : null}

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
              No hay movimientos ni cargos proyectados para los cortes de este rango.
            </Text>
            <Text fontSize={12} color="$tabIconDefault" textAlign="center">
              Prueba con otro rango o cambia la agrupación a «Meses».
            </Text>
          </YStack>
        ) : (
          <YStack gap="$xxl">
            {periodGroups.map((group, index) => {
              const statement = cardStatements.find((item) =>
                item.payment_method_id === cardId && item.closing_date === group.key)
              const payment = statement && getCardStatementTotals(statement)
              const closingLabel = formatDateLabel(toISODate(group.period.closingDate))
              const count = formatPeriodSummary(
                group.transactions.length,
                group.installmentLines.length,
                group.recurringLines.length,
              )
              const cycle = `Ciclo ${formatShortDate(group.period.startDate)} – ${formatShortDate(group.period.closingDate)}`
              const due = statement
                ? `Pago ${formatDateLabel(statement.due_date)}`
                : `${group.period.estimated ? 'Pago estimado' : 'Pago'} ${formatShortDate(group.period.dueDate)}`
              return (
                <CollapsibleGroup
                  key={group.key}
                  title={`Corte ${closingLabel}`}
                  toggleLabel={`periodo con corte ${closingLabel}`}
                  countLabel={[`${cycle} · ${count} · ${due}`, payment &&
                    `Abonado ${formatCurrency(payment.paid)} · ${payment.remaining === 0 ? 'Pagado' : `Pendiente ${formatCurrency(payment.remaining)}`}`,
                  ].filter(Boolean).join(' · ')}
                  summary={<MovementTotal amount={group.total} />}
                  variant="section"
                  expanded={!collapsedGroups.has(group.key)}
                  onToggle={() => toggleGroup(group.key)}>
                  <MovementDays sort={sort} items={group.movements} initial={index === 0} renderRow={renderPeriodMovement} />
                  <ProjectedRecurringCharges recurringLines={group.recurringLines} />
                </CollapsibleGroup>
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
      ) : byAmount ? (
        <MovementDays sort={sort} items={visibleMonthlyEntries} initial renderRow={renderLedgerEntry} />
      ) : (
        <YStack gap="$xxl">
          {groups.map((group, index) => (
            <CollapsibleGroup
              key={group.key}
              title={group.label}
              countLabel={formatMovementSummary(group.transactionCount, group.installmentCount)}
              summary={<MovementTotal amount={group.total} />}
              variant="section"
              expanded={!collapsedGroups.has(group.key)}
              onToggle={() => toggleGroup(group.key)}>
              <MovementDays sort={sort} items={group.entries} initial={index === 0} renderRow={renderLedgerEntry} />
            </CollapsibleGroup>
          ))}
        </YStack>
      )}
    </YStack>
  )
}

// ═══════════════════════════════════════════════════════════════
// 🧩 Subcomponentes
// ═══════════════════════════════════════════════════════════════

function MovementTotal({ amount }: { amount: number }) {
  return (
    <Text
      {...TYPO.amount}
      flexShrink={0}
      color={amount >= 0 ? '$income' : '$expense'}
      style={{ fontVariantNumeric: 'tabular-nums' }}>
      {amount >= 0 ? '+' : ''}
      {formatCurrency(amount)}
    </Text>
  )
}

function formatMovementSummary(count: number, extra: number) {
  const movements = `${formatNumber(count)} movimiento${count === 1 ? '' : 's'}`
  if (extra <= 0) return movements
  const extraText = `${formatNumber(extra)} parcialidad${extra === 1 ? '' : 'es'} MSI`
  if (count === 0) return extraText
  return `${movements} + ${extraText}`
}

function formatPeriodSummary(transactions: number, installments: number, recurring: number) {
  const parts: string[] = []
  if (transactions > 0) {
    parts.push(`${formatNumber(transactions)} movimiento${transactions === 1 ? '' : 's'} del ciclo`)
  }
  if (installments > 0) {
    parts.push(`${formatNumber(installments)} parcialidad${installments === 1 ? '' : 'es'} MSI`)
  }
  if (recurring > 0) {
    parts.push(`${formatNumber(recurring)} cargo${recurring === 1 ? '' : 's'} recurrente${recurring === 1 ? '' : 's'}`)
  }
  return parts.join(' + ')
}

const movementDayFormatter = new Intl.DateTimeFormat('es-MX', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

function formatMovementDay(iso: string) {
  const date = parseISODate(iso)
  if (!date) return iso
  const { weekday, day, month, year } = Object.fromEntries(
    movementDayFormatter.formatToParts(date).map(({ type, value }) => [type, value])
  )
  return `${capitalizeLabel(weekday.replace(/\.$/, ''))}, ${day} ${capitalizeLabel(month.replace(/\.$/, ''))} ${year}`
}

const MOVEMENT_BATCH_SIZE = 24

function MovementDaysList<T extends DatedMovement>({
  items,
  sort,
  initial,
  renderRow,
}: {
  items: T[]
  sort: MovementSort
  initial: boolean
  renderRow: (item: T, index: number, accentDivider: boolean) => ReactNode
}) {
  const id = useId()
  const sentinel = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(initial ? MOVEMENT_BATCH_SIZE : 0)
  const visibleCount = Math.min(typeof IntersectionObserver === 'undefined' ? items.length : limit, items.length)

  const days = useMemo(() => {
    const sorted = sortMovements(items, sort)
    // Al ordenar por monto, una misma fecha puede aparecer en varios bloques.
    const sections: T[][] = []
    for (const item of sorted) {
      const last = sections.at(-1)
      if (last?.[0].date === item.date) last.push(item)
      else sections.push([item])
    }
    return sections
  }, [items, sort])

  useEffect(() => {
    const target = sentinel.current
    if (!target || typeof IntersectionObserver === 'undefined') return
    const root = target.closest('.screen-scroll')
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      observer.disconnect()
      setLimit((previous) => Math.max(previous, visibleCount + MOVEMENT_BATCH_SIZE))
    }, { root, rootMargin: '240px 0px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [visibleCount, items.length])

  if (!items.length) return null

  const sections: ReactNode[] = []
  let remaining = visibleCount
  for (const rows of days) {
    if (!remaining) break
    const date = rows[0].date
    const key = date + '-' + sections.length
    sections.push(
      <MovementDay
        key={key}
        id={`${id}-${key}`}
        date={date}
        rows={rows}
        limit={Math.min(remaining, rows.length)}
        renderRow={renderRow}
      />
    )
    remaining -= Math.min(remaining, rows.length)
  }

  return (
    <YStack gap="$lg" position="relative">
      {sections}
      {visibleCount < items.length ? (
        <div ref={sentinel} aria-hidden style={{ position: 'absolute', bottom: 0, left: 0, width: 1, height: 1 }} />
      ) : null}
    </YStack>
  )
}

const MovementDays = memo(MovementDaysList) as typeof MovementDaysList

function MovementDaySection<T extends DatedMovement>({
  id,
  date,
  rows,
  limit,
  renderRow,
}: {
  id: string
  date: string
  rows: T[]
  limit: number
  renderRow: (item: T, index: number, accentDivider: boolean) => ReactNode
}) {
  const visibleRows = rows.slice(0, limit)
  return (
    <YStack gap="$sm">
      <Text id={id} role="heading" aria-level={3} fontSize={13} fontWeight="700" color="$textSecondary" paddingHorizontal="$xs">
        <time dateTime={date}>{formatMovementDay(date)}</time>
      </Text>
      <Card
        noPadding
        overflow="hidden"
        borderTopColor={visibleRows[0]?.installment ? MSI_ROW_BORDER : undefined}
        borderBottomColor={visibleRows.at(-1)?.installment ? MSI_ROW_BORDER : undefined}
        style={{ boxShadow: 'none' }}
        role="group"
        aria-labelledby={id}>
        {visibleRows.map((row, index) => renderRow(row, index, Boolean(row.installment || visibleRows[index - 1]?.installment)))}
      </Card>
    </YStack>
  )
}

const MovementDay = memo(MovementDaySection) as typeof MovementDaySection

const TransactionRow = memo(function TransactionRow({
  reviewId,
  reviewed,
  onReview,
  transaction,
  showDivider,
  accentDivider,
  userName,
  displayAmount,
  muted = false,
  installment,
  msiPurchase,
}: {
  reviewId: string
  reviewed: boolean
  onReview?: (id: string, shift: boolean) => void
  transaction: Transaction
  showDivider: boolean
  accentDivider: boolean
  userName: string
  displayAmount?: number
  muted?: boolean
  installment?: Installment
  msiPurchase?: InstallmentPlan
}) {
  const [expanded, setExpanded] = useState(false)
  const breakdownId = useId()
  const [hasOpenedBreakdown, setHasOpenedBreakdown] = useState(false)

  const isIncome = transaction.type === 'income'
  const isPending = transaction.breakdown_status === 'pending'
  const operation = transaction.operation
  const paymentMethod = transaction.payment_method
  const isMSI = isInstallmentTransaction(transaction)
  const rowAmount = displayAmount ?? getTransactionDisplayAmount(transaction)
  const showAllPayments = !!operation && operation.transactions.length > 1 && Math.abs(rowAmount - operation.amount) < 0.005

  const methodColor = paymentMethod && !showAllPayments ? getPaymentMethodColor(paymentMethod.type) : palette.textSecondary
  const methodLabel = showAllPayments && operation ? `${formatNumber(operation.transactions.length)} medios de pago` : paymentMethod?.name

  const { title, secondary, category, categoryLabel, breakdown } = getMovementPresentation(transaction)

  const showPendingBadge = isPending && !!(secondary || breakdown)
  const wrapMetadata = (isMSI && !installment) || showPendingBadge

  const toggleBreakdown = () => {
    setHasOpenedBreakdown(true)
    setExpanded((value) => !value)
  }

  const row = (
      <XStack
        alignItems="center"
        gap={installment ? "$sm" : "$md"}
        paddingHorizontal="$md"
        paddingVertical={9}
        cursor="pointer"
        style={{ transition: CSS_TRANSITION }}
        hoverStyle={{ backgroundColor: isMSI ? translucent(palette.credit, 9) : '$surfaceHover' }}
        pressStyle={{ opacity: 0.9 }}>
        {onReview && (
          <input
            className="movement-check"
            type="checkbox"
            aria-label={`Seleccionar ${title}${installment ? `, mensualidad ${installment.number}` : ''}, ${formatCurrency(rowAmount)}`}
            checked={reviewed}
            onChange={event => onReview(reviewId, (event.nativeEvent as MouseEvent).shiftKey)}
          />
        )}
        <YStack display="none" $gtXs={{ display: 'flex' }} flexShrink={0}>
          <CategoryIcon icon={category.icon} color={category.color} size={34} categories={breakdown?.categories} />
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
            {isPending && !secondary && !breakdown ? (
              <XStack
                flexShrink={0}
                alignSelf="center"
                alignItems="center"
                height={19}
                paddingHorizontal={7}
                borderRadius="$full"
                backgroundColor={translucent(palette.warning, 12)}
                marginLeft={2}>
                <Text
                  fontSize={10}
                  fontWeight="800"
                  textTransform="uppercase"
                  letterSpacing={0.5}
                  color={palette.warningText}>
                  Pendiente
                </Text>
              </XStack>
            ) : null}
            {breakdown && !onReview ? (
              <XStack
                alignItems="center"
                gap="$xs"
                flexShrink={0}
                cursor="pointer"
                borderRadius="$sm"
                paddingHorizontal="$xs"
                hoverStyle={{ backgroundColor: '$surfaceHover' }}
                pressStyle={{ opacity: 0.6 }}
                {...buttonKeys(toggleBreakdown)}
                onPress={(event) => {
                  stopLinkActivation(event)
                  toggleBreakdown()
                }}
                role="button"
                aria-controls={breakdownId}
                aria-expanded={expanded}
                aria-label={expanded ? 'Ocultar desglose' : (operation?.transactions.length ?? 0) > 1
                  ? `Ver ticket compartido (${formatNumber(breakdown.details.length)})`
                  : `Ver desglose (${formatNumber(breakdown.details.length)})`}>
                <BreakdownCount count={breakdown.details.length} />
                <AppIcon name={expanded ? 'chevron-up' : 'chevron-down'} size={13} color={palette.muted} />
              </XStack>
            ) : null}
          </XStack>

          <XStack alignItems="center" gap={installment ? "$xs" : 8}
            flexWrap={wrapMetadata ? 'wrap' : 'nowrap'}
            minWidth={0}>
            <MovementCategoryBadge color={category.color} label={categoryLabel} />
            <XStack
              alignItems="center"
              gap={4}
              paddingHorizontal={installment ? "$xs" : 7}
              paddingVertical={1}
              borderRadius="$full"
              backgroundColor="$background"
              maxWidth="100%"
              minWidth={0}
              flexShrink={1}
              aria-label={`Registrado por ${userName}`}>
              <YStack display={installment ? 'none' : 'flex'} $gtXs={{ display: 'flex' }}>
                <AppIcon name="person-outline" size={11} color={palette.muted} />
              </YStack>
              <Text
                fontSize={11}
                color="$tabIconDefault"
                minWidth={0}
                flexShrink={1}
                numberOfLines={1}>
                {userName}
              </Text>
            </XStack>
            {msiPurchase ? (
              <XStack
                alignItems="center"
                gap={4}
                paddingHorizontal={7}
                paddingVertical={1}
                borderRadius="$full"
                backgroundColor={palette.creditLight}
                flexShrink={0}>
                <Text fontSize={10} fontWeight="800" letterSpacing={0.1} color={palette.creditText}>
                  Compra a {msiPurchase.count} MSI
                </Text>
                <Text fontSize={10} color={palette.creditText}>
                  1er pago{' '}
                  {msiPurchase.installments[0]
                    ? formatDateLabel(toISODate(msiPurchase.installments[0].dueDate))
                    : '—'}
                </Text>
              </XStack>
            ) : isMSI && !installment ? (
              <XStack
                alignItems="center"
                gap={4}
                paddingHorizontal={6}
                paddingVertical={1}
                borderRadius="$full"
                backgroundColor={palette.creditLight}
                flexShrink={0}>
                <Text fontSize={10} fontWeight="800" letterSpacing={0.1} color={palette.creditText}>
                  MSI 1/{transaction.installments_count} · en este pago
                </Text>
                <Text fontSize={10} color="$tabIconDefault">
                  compra total {formatCurrency(transaction.amount)}
                </Text>
              </XStack>
            ) : null}
            {showPendingBadge ? (
              <Text
                fontSize={10}
                fontWeight="800"
                textTransform="uppercase"
                letterSpacing={0.4}
                color={palette.warningText}>
                Pendiente
              </Text>
            ) : null}
            {installment ? (
              <XStack
                paddingHorizontal="$xs"
                paddingVertical={1}
                borderRadius="$full"
                backgroundColor={palette.creditLight}
                flexShrink={0}>
                <Text fontSize={10} fontWeight="800" letterSpacing={0.1} color={palette.creditText}>
                  MSI {installment.number}/{transaction.installments_count}
                </Text>
              </XStack>
            ) : null}
          </XStack>
        </YStack>

        <YStack alignItems="flex-end" gap="$xs" flexShrink={0}>
          <Text
            fontSize={14}
            fontWeight="800"
            letterSpacing={-0.1}
            color={installment ? '$expense' : muted ? '$tabIconDefault' : isIncome ? '$income' : '$expense'}
            opacity={muted ? 0.65 : 1}
            style={{ fontVariantNumeric: 'tabular-nums' }}>
            {isIncome ? '+' : '-'}
            {formatCurrency(rowAmount)}
          </Text>
          {methodLabel && paymentMethod ? (
            <XStack alignItems="center" gap="$xs" maxWidth={116} $gtXs={{ maxWidth: 160 }} paddingHorizontal="$xs" paddingVertical={2}
              borderRadius="$full" backgroundColor={translucent(methodColor, 11)}
              aria-label={`Método de pago: ${methodLabel}`}>
              <AppIcon name={showAllPayments ? 'wallet-outline' : getPaymentMethodIcon(paymentMethod.type)}
                color={methodColor} size={13} />
              <Text fontSize={10} $gtXs={{ fontSize: 12 }} fontWeight="600" color="$text" numberOfLines={1} minWidth={0} flexShrink={1}>
                {methodLabel}
              </Text>
            </XStack>
          ) : null}
        </YStack>

      </XStack>
  )

  return (
    <YStack
      borderTopWidth={showDivider ? 1 : 0}
      borderTopColor={accentDivider ? MSI_ROW_BORDER : '$border'}
      borderLeftWidth={2}
      borderLeftColor={!installment && isPending ? palette.warning : 'transparent'}
      data-review-id={reviewId}
      className={isMSI ? 'installment-row' : undefined}
      backgroundColor={onReview && reviewed ? '$primaryLight' : isMSI ? palette.installmentSurface : undefined}>
      {onReview ? (
        <label className="movement-review">{row}</label>
      ) : (
        <TransactionLink
          transactionId={transaction.id}
          ariaLabel={installment ? `Abrir compra a MSI ${title}` : `Abrir movimiento ${title}`}>
          {row}
        </TransactionLink>
      )}

      {/* Desglose expandible con transición de altura */}
      {breakdown && !onReview ? (
        <YStack
          id={breakdownId}
          aria-hidden={!expanded}
          style={{
            display: 'grid',
            gridTemplateRows: expanded ? '1fr' : '0fr',
            transition: 'grid-template-rows 200ms ease',
          }}>
          <YStack style={{ overflow: 'hidden', minHeight: 0 }}>
            {hasOpenedBreakdown ? (
              <YStack paddingHorizontal="$md" paddingTop="$sm" paddingBottom="$sm">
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
                  {breakdown.details.map((detail, index) => (
                    <XStack
                      key={detail.id}
                      alignItems="center"
                      gap="$sm"
                      paddingVertical={5}
                      borderTopWidth={index === 0 ? 0 : 1}
                      borderTopColor="$border">
                      <CategoryIcon
                        icon={detail.category?.icon ?? 'pricetag'}
                        color={detail.category?.color ?? palette.muted}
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
            ) : null}
          </YStack>
        </YStack>
      ) : null}
    </YStack>
  )
})

function ProjectedRecurringCharges({
  recurringLines,
}: {
  recurringLines: CardPeriodGroup['recurringLines']
}) {
  if (recurringLines.length === 0) return null
  const total = recurringLines.reduce((sum, line) => sum + line.amount, 0)

  return (
    <YStack
      gap="$sm"
      padding="$md"
      borderRadius="$xl"
      borderWidth={1}
      borderColor={translucent(palette.primary, 18)}
      backgroundColor={translucent(palette.primary, 3)}>
      <XStack alignItems="center" justifyContent="space-between" gap="$md">
        <XStack alignItems="center" gap="$xs">
          <AppIcon name="time" size={14} color={palette.primary} />
          <Text fontSize={11} fontWeight="800" textTransform="uppercase" letterSpacing={0.5} color="$primary">
            Cargos recurrentes proyectados
          </Text>
        </XStack>
        <Text fontSize={12} fontWeight="800" color="$primary">
          {formatCurrency(total)}
        </Text>
      </XStack>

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
                <Text fontSize={9} fontWeight="800" textTransform="uppercase" color={palette.warningText}>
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
        Proyección informativa. Registra el cargo real cuando ocurra.
      </Text>
    </YStack>
  )
}
