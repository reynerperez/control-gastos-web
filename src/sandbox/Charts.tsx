import { Text, XStack, YStack } from 'tamagui'
import { Card } from '@/components/ui/Card'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import FinancialChart, { Values } from '@/components/charts/FinancialChart'
import { TYPO } from '@/constants/ui'
import { formatCurrency } from '@/utils/format'
import type { Scheme } from './catalog'
import type { ChartSeries } from '@/utils/chartSeries'

const options = [
  { key: 'pace', label: 'Ritmo' },
  { key: 'drivers', label: 'Categorías' },
  { key: 'plans', label: 'Compromisos' },
] as const
export type ChartView = typeof options[number]['key']

// Ejemplo de dos quincenas. Las dos primeras vistas describen el mismo gasto.
const daily = [
  [150, 100], [0, 200], [200, 0], [100, 150], [350, 100],
  [100, 250], [0, 150], [650, 50], [100, 200], [0, 150],
  [150, 100], [100, 0], [200, 100], [0, 150], [100, 100],
]
let current = 0
let previous = 0
const pace = daily.map(([a, b], index) => ({
  label: String(index + 1), current: current += a, previous: previous += b,
}))
const categories = [
  { label: 'Comida', current: 950, previous: 450 },
  { label: 'Transporte', current: 250, previous: 450 },
  { label: 'Despensa', current: 750, previous: 600 },
  { label: 'Ocio', current: 250, previous: 300 },
].map(row => {
  const delta = row.current - row.previous
  return { ...row, up: delta > 0 ? delta : null, down: delta < 0 ? delta : null }
})
const plans = [
  { label: 'Ene', monthly: 1800, recurring: 950 },
  { label: 'Feb', monthly: 1800, recurring: 950 },
  { label: 'Mar', monthly: 1200, recurring: 950 },
  { label: 'Abr', monthly: 1200, recurring: 950 },
  { label: 'May', monthly: 400, recurring: 950 },
  { label: 'Jun', monthly: 0, recurring: 950 },
]

const totals = plans.map(item => item.monthly + item.recurring)
const semester = totals.reduce((sum, total) => sum + total, 0)

const money = (value: number) => (value < 0 ? '−' : '') + '$' + Math.abs(value).toLocaleString('es-MX')
const signed = (value: number) => (value > 0 ? '+' : '') + money(value)
const content = {
  pace: {
    view: 'pace', points: pace,
    title: '¿Cuándo se aceleró el gasto?',
    value: money(current - previous) + ' más en 15 días',
    note: 'El 8 de diciembre gastaste $650. El mismo día de noviembre gastaste $50.',
    legend: ['Diciembre', 'Noviembre'],
    columns: ['Día', 'Dic.', 'Nov.', 'Diferencia'],
    rows: pace.map(row => [row.label, money(row.current), money(row.previous), signed(row.current - row.previous)]),
  },
  drivers: {
    view: 'drivers', points: categories,
    title: '¿Qué cambió por categoría?',
    value: signed(current - previous) + ' en total',
    note: 'Comida subió $500. Transporte y ocio bajaron $250 en conjunto y compensaron parte del aumento.',
    legend: ['Aumentó', 'Disminuyó'],
    columns: ['Categoría', 'Dic.', 'Nov.', 'Cambio'],
    rows: categories.map(row => [row.label, money(row.current), money(row.previous), signed(row.current - row.previous)]),
  },
  plans: {
    view: 'plans', points: plans,
    title: '¿Cuándo bajarán los pagos?',
    value: '$600 menos en marzo',
    legend: ['MSI', 'Recurrentes'],
    note: 'En febrero termina una mensualidad de $600. La estimación solo incluye MSI y cargos recurrentes sin duplicar pagos de tarjetas.',
    columns: ['Mes', 'MSI', 'Recurrentes', 'Total'],
    rows: plans.map(row => [row.label, money(row.monthly), money(row.recurring), money(row.monthly + row.recurring)]),
  },
} satisfies Record<ChartView, ChartSeries & { value: string; note: string }>

export function Charts({ scheme, view, select, expanded, toggle }: {
  scheme: Scheme
  view: ChartView
  select: (value: ChartView) => void
  expanded: boolean
  toggle: () => void
}) {
  return <>
    <SegmentedControl label="Gráfica de ejemplo" size="md" options={options} value={view} onChange={select} />
    <Card className="lab-card" gap="$md">
      <YStack gap="$xs" aria-live="polite">
        <Text {...TYPO.caption} color="$textSecondary">
          {view === 'plans' ? 'Estimación · Enero a junio de 2027' : 'Del 1 al 15 de diciembre y noviembre de 2026'}
        </Text>
        <Text {...TYPO.cardTitle} color="$text">{content[view].title}</Text>
        <Text {...TYPO.screenTitle} color="$text">{content[view].value}</Text>
      </YStack>
      <FinancialChart scheme={scheme} series={content[view]} />
      <Text {...TYPO.body} color="$text">{content[view].note}</Text>
      {view === 'plans' && <XStack justifyContent="space-between" gap="$sm" flexWrap="wrap">
        <Text {...TYPO.body} color="$textSecondary">Total del semestre</Text>
        <Text {...TYPO.bodyStrong} color="$text">{formatCurrency(semester)}</Text>
      </XStack>}
      <Values series={content[view]} expanded={expanded} toggle={toggle} />
    </Card>
  </>
}
