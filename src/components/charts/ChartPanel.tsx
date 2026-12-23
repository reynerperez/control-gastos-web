import { lazy, Suspense, useMemo, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { TYPO } from '@/constants/ui'
import { categoryChanges, spendingPace, type ChartSeries } from '@/utils/chartSeries'
import type { compareExpenses } from '@/utils/dashboardInsights'
import { formatCurrency } from '@/utils/format'

const Plot = lazy(() => import('./FinancialChart').then(module => ({ default: module.InteractiveChart })))

function ChartPanel({ series }: { series: ChartSeries }) {
  return <Suspense fallback={<Text color="$textSecondary">Cargando gráfica…</Text>}>
    <Plot key={series.view} series={series} />
  </Suspense>
}

const options = [{ key: 'pace', label: 'Ritmo de gasto' }, { key: 'drivers', label: 'Por categoría' }] as const

export function ExpenseChart({ comparison }: { comparison: NonNullable<ReturnType<typeof compareExpenses>> }) {
  const [view, setView] = useState<'pace' | 'drivers'>('pace')
  const series = useMemo(() => view === 'pace' ? spendingPace(comparison) : categoryChanges(comparison), [view, comparison])
  return <YStack gap="$md">
    <SegmentedControl label="Comparar gastos" size="md" options={options} value={view} onChange={setView} />
    <Text {...TYPO.caption} color="$textSecondary">
      {view === 'pace' ? 'Gasto acumulado desde el primer día de cada periodo.'
        : series.points.length ? 'Mayores cambios en pesos. La tabla incluye todas las categorías.' : 'Sin cambios por categoría.'}
    </Text>
    <ChartPanel series={series} />
  </YStack>
}

export function CommitmentChart({ series }: { series: ChartSeries }) {
  const [open, setOpen] = useState(false)
  if (series.view !== 'plans') return null
  const totals = series.points.map(point => Math.round(point.monthly * 100) + Math.round(point.recurring * 100))
  const total = totals.reduce((sum, amount) => sum + amount, 0)
  if (!total) return null
  const changes = totals.slice(1).map((value, index) => value - totals[index])
  const largest = changes.reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0)
  const month = series.points[changes.indexOf(largest) + 1].label.toLowerCase()
  return <CollapsibleGroup title="MSI y recurrentes" countLabel="6 meses" expanded={open} onToggle={() => setOpen(!open)}>
    <YStack gap="$md" padding="$md">
      <Text {...TYPO.caption} color="$textSecondary">Estimación · {series.title}</Text>
      <Text {...TYPO.screenTitle} color="$text">{largest === 0 ? 'Mismo importe cada mes'
        : formatCurrency(Math.abs(largest) / 100) + (largest > 0 ? ' más' : ' menos') + ' en ' + month + '.'}</Text>
      <Text {...TYPO.caption} color="$textSecondary">
        {largest !== 0 && 'Cambio frente al mes anterior. '}Incluye pagos ya cubiertos y cargos anuales en su mes de pago.
      </Text>
      <XStack justifyContent="space-between" gap="$sm" flexWrap="wrap">
        <Text {...TYPO.body} color="$textSecondary">Total programado</Text>
        <Text {...TYPO.bodyStrong} color="$text">{formatCurrency(total / 100)}</Text>
      </XStack>
      <ChartPanel series={series} />
    </YStack>
  </CollapsibleGroup>
}
