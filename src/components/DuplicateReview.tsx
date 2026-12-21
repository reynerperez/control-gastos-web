import { useMemo, useState, type ReactNode } from 'react'
import { Text, XStack, YStack } from 'tamagui'
import { Card } from '@/components/ui/Card'
import { PairHeader, ReviewScope } from '@/components/ui/DuplicateControls'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/contexts/AuthContext'
import { useData } from '@/hooks/useData'
import type { Operation } from '@/types'
import { findDuplicatePairs, type DuplicatePair } from '@/utils/duplicateDetection'
import { formatCurrency, formatDateLabel, formatNumber } from '@/utils/format'
import type { MovementEntry } from '@/utils/movementLedger'
import { formatPaymentMethodName } from '@/utils/paymentMethod'
import type { CardPeriodGroup } from '@/utils/paymentPeriods'
import { getTransactionAuthorName } from '@/utils/transactionAuthor'

export type ReviewProps = {
  entries: MovementEntry[]
  periods: CardPeriodGroup[] | null
  detailLink: (id: string, label: string) => ReactNode
}

const pageSize = 12
const breakdown = { completed: 'Completo', pending: 'Pendiente', not_required: 'No requerido' }
const title = (op: Operation) => op.merchant || op.details[0]?.description || 'Sin comercio'

function MovementSummary({ op, letter, open }: { op: Operation; letter: string; open: boolean }) {
  const method = op.transactions.length > 1 ? 'Pago dividido' : op.transactions[0]?.payment_method?.name
  const income = op.type === 'income'
  return (
    <XStack alignItems="center" gap="$sm" paddingVertical="$sm" borderTopWidth={1} borderColor="$border">
      <YStack width={28} height={28} borderRadius="$full" backgroundColor="$primaryLight" alignItems="center" justifyContent="center">
        <Text color="$tint" fontSize={12} fontWeight="700">{letter}</Text>
      </YStack>
      <YStack flex={1} minWidth={0} gap="$xs">
        <Text fontSize={14} fontWeight="600" numberOfLines={open ? undefined : 1} color="$text">{title(op)}</Text>
        <Text fontSize={12} numberOfLines={1} color="$textSecondary">{formatDateLabel(op.date)}</Text>
      </YStack>
      <YStack alignItems="flex-end" maxWidth="48%" gap="$xs">
        <Text fontSize={14} fontWeight="800" color={income ? '$income' : '$expense'}>
          {income ? '+' : '−'}{formatCurrency(op.amount)}
        </Text>
        {method && <Text fontSize={12} numberOfLines={1} color="$textSecondary">{method}</Text>}
      </YStack>
    </XStack>
  )
}

function Comparison({ pair, detailLink }: Pick<ReviewProps, 'detailLink'> & { pair: DuplicatePair }) {
  const { user } = useAuth()
  const { householdMembers, paymentMethods } = useData()
  const columns = [pair.first, pair.second]
  const summaryFields: [string, (op: Operation) => string][] = [
    [pair.first.type === 'income' ? 'Origen' : 'Comercio', op => op.merchant || ''],
    ['Importe', op => formatCurrency(op.amount)],
    ['Fecha', op => formatDateLabel(op.date)],
  ]
  const fields: [string, (op: Operation) => string][] = [
    ['Pagos', op => op.transactions.map(payment => {
      const method = payment.payment_method ?? paymentMethods.find(item => item.id === payment.payment_method_id)
      const plan = payment.purchase_type === 'installments' ? ' · ' + payment.installments_count + ' MSI' : ''
      const portion = op.transactions.length > 1 ? ' · ' + formatCurrency(payment.amount) : ''
      return (method ? formatPaymentMethodName(method) : 'Sin método') + portion + plan
    }).sort().join('\n')],
    ['Registrado por', op => getTransactionAuthorName(op.user_id, user, householdMembers)],
    ['Fecha de registro', op => op.created_at ? new Date(op.created_at).toLocaleString('es-MX', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }) : ''],
    ['Desglose', op => breakdown[op.breakdown_status]],
    ['Conceptos y categorías', op => op.details.map(item => [
      item.description, item.category?.name || 'Sin categoría',
      formatNumber(item.quantity) + ' × ' + formatCurrency(item.unit_price),
    ].filter(Boolean).join(' · ')).sort().join('\n')],
    ['Nota', op => op.note || ''],
  ]
  const values = ([label, get]: [string, (op: Operation) => string]) => ({ label, a: get(pair.first), b: get(pair.second) })
  const rows = fields.map(values)
  const differences = [...summaryFields.map(values), ...rows].filter(row => row.a !== row.b)
  const common = rows.filter(row => row.a && row.a === row.b)

  return (
    <YStack gap="$md" borderTopWidth={1} borderColor="$border" paddingTop="$md">
      <YStack gap="$sm">
        <Text fontSize={14} fontWeight="700" color="$text">
          {differences.length ? 'Diferencias' : 'Todos los campos coinciden'}
        </Text>
        {differences.map(({ label, a, b }) => (
          <YStack key={label} gap="$sm" backgroundColor="$primaryLight" borderRadius="$lg" padding="$md">
            <Text color="$tint" fontSize={12} fontWeight="700">{label}</Text>
            <XStack gap="$sm">
              {[a, b].map((value, index) => (
                <YStack key={index} flex={1} minWidth={0} gap="$xs">
                  <Text fontSize={12} color="$textSecondary" fontWeight="700">{index ? 'B' : 'A'}</Text>
                  <Text fontSize={13} lineHeight={18} color="$text">{value || '—'}</Text>
                </YStack>
              ))}
            </XStack>
          </YStack>
        ))}
        <XStack gap="$sm">
          {columns.map((op, index) => (
            <YStack key={op.id} flex={1} minWidth={0}>
              {detailLink(op.transactions[0].id, index ? 'Abrir B' : 'Abrir A')}
            </YStack>
          ))}
        </XStack>
      </YStack>
      {common.length > 0 && (
        <YStack gap="$sm">
          {differences.length > 0 && <Text fontWeight="700" color="$text" fontSize={14}>En común</Text>}
          {common.map(({ label, a }) => (
            <XStack key={label} alignItems="flex-start" gap="$md">
              <Text flex={2} color="$textSecondary" fontSize={13} lineHeight={18}>{label}</Text>
              <Text flex={3} minWidth={0} color="$text" fontSize={13} lineHeight={18}>{a}</Text>
            </XStack>
          ))}
        </YStack>
      )}
    </YStack>
  )
}

/** La revisión es temporal. Cerrar el diálogo restablece todos los pares. */
export function DuplicateReview({ entries, periods, detailLink }: ReviewProps) {
  const { operations, historyError, loading } = useData()
  const [currentOnly, setCurrentOnly] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const [limit, setLimit] = useState(pageSize)
  const pairs = useMemo(() => historyError || loading ? [] : findDuplicatePairs(operations), [operations, historyError, loading])
  const visible = useMemo(() => {
    const ids = new Set(periods
      ? periods.flatMap(group => [...group.transactions, ...group.installmentLines.map(line => line.transaction)])
        .map(tx => tx.operation_id)
      : entries.map(entry => entry.transaction.operation_id))
    return pairs.filter(pair => !hidden.has(pair.key) &&
      (!currentOnly || ids.has(pair.first.id) || ids.has(pair.second.id)))
  }, [entries, periods, pairs, currentOnly, hidden])

  if (historyError || loading) return <Text color="$text">{loading ? 'Cargando historial…' : 'No se pudo revisar el historial completo. Vuelve a cargarlo.'}</Text>
  return (
    <YStack gap="$lg">
      <YStack gap="$sm">
        <ReviewScope current={currentOnly} change={current => {
          setCurrentOnly(current)
          setLimit(pageSize)
          setExpanded(null)
        }} />
        <Text color="$textSecondary" fontSize={13} lineHeight={18}>
          {currentOnly ? 'Se incluye el par si al menos uno de los movimientos coincide con tus filtros.'
            : 'Se comparan todos los movimientos del hogar, sin filtros.'}
        </Text>
      </YStack>
      {(visible.length > 0 || hidden.size > 0) && (
        <XStack gap="$sm" flexWrap="wrap" justifyContent="space-between" alignItems="center">
          {visible.length > 0 && <Text fontSize={16} fontWeight="700" color="$text">
            {visible.length === 1 ? '1 par por revisar' : formatNumber(visible.length) + ' pares por revisar'}
          </Text>}
          {hidden.size > 0 && <Button variant="secondary" title={'Restaurar pares ocultos (' + hidden.size + ')'}
            onPress={() => setHidden(new Set())} />}
        </XStack>
      )}
      {!visible.length && (
        <YStack alignItems="center" paddingVertical="$xl" gap="$sm">
          <Text fontWeight="700" color="$text" textAlign="center">
            {hidden.size ? 'Sin más pares en esta vista' : 'No se encontraron posibles duplicados'}
          </Text>
          <Text color="$textSecondary" textAlign="center" fontSize={13}>
            {hidden.size ? 'Los movimientos se conservan en el historial.' : 'Aquí aparecerán las coincidencias de 70 puntos o más.'}
          </Text>
        </YStack>
      )}
      {visible.slice(0, limit).map(pair => {
        const open = expanded === pair.key
        const level = pair.level === 'confirm' ? 'Muy probable' : pair.level === 'warn' ? 'Posible' : 'Débil'
        return (
          <Card key={pair.key} noBorder paddingHorizontal="$md" paddingTop="$xs" paddingBottom="$md">
            <PairHeader pair={pair} label={level + ' · ' + pair.score + '/100'} open={open}
              toggle={() => setExpanded(open ? null : pair.key)} />
            <MovementSummary op={pair.first} letter="A" open={open} />
            <MovementSummary op={pair.second} letter="B" open={open} />
            {pair.differentMerchants && <Text color="$textSecondary" fontSize={12}>Los comercios son distintos.</Text>}
            {open && (
              <YStack className="ui-reveal" gap="$md">
                <Comparison pair={pair} detailLink={detailLink} />
                <Button title="Son diferentes" variant="secondary" onPress={() => {
                  setHidden(previous => new Set(previous).add(pair.key))
                  setExpanded(null)
                }} />
                <Text color="$textSecondary" fontSize={12} textAlign="center">Solo se oculta el par durante esta revisión.</Text>
              </YStack>
            )}
          </Card>
        )
      })}
      {visible.length > limit && <Button title="Ver más pares" variant="secondary" onPress={() => setLimit(limit + pageSize)} />}
    </YStack>
  )
}
