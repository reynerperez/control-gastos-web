import { useState } from 'react'
import { useTheme } from '@/hooks/useTheme'
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, Rectangle, ReferenceLine, type BarShapeProps,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { Text, XStack } from 'tamagui'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { curves, palettes, translucent } from '@/constants/webTheme'
import { radius, spacing } from '@/constants/theme'
import { shadow, TYPO } from '@/constants/ui'
import { formatCompactCurrency, formatCurrency } from '@/utils/format'
import type { ChartSeries } from '@/utils/chartSeries'
import './chart.css'

// Solo el contorno exterior de la pila forma una cápsula.
function paymentBar({ x, y, width, height, fill, payload }: BarShapeProps, monthly: boolean) {
  if (!height) return null
  const top = !monthly || !payload.recurring ? width / 2 : 0
  const bottom = monthly || !payload.monthly ? width / 2 : 0
  return <Rectangle x={x} y={y} width={width} height={height} fill={fill}
    radius={[top, top, bottom, bottom]} />
}

const money = (value: number) => Math.abs(value) >= 10000 ? formatCompactCurrency(value) : '$' + value.toLocaleString('es-MX')
const signed = (value: number) => (value > 0 ? '+' : '') + money(value)
type Props = {
  scheme: keyof typeof palettes
  series: ChartSeries
  expanded: boolean
  toggle: () => void
}

export default function FinancialChart({ scheme, series }: Pick<Props, 'scheme' | 'series'>) {
  const { view, legend, points } = series
  const c = palettes[scheme]
  const colors = view === 'pace' ? [c.primary, c.textSecondary]
    : view === 'drivers' ? [c.expense, c.income] : [c.credit, c.primary]
  const axis = { tick: { fill: c.textSecondary, fontSize: TYPO.caption.fontSize }, axisLine: false, tickLine: false }
  const tooltip = <Tooltip isAnimationActive={false}
    cursor={view === 'plans' ? false : view === 'pace' ? { stroke: c.borderStrong, strokeDasharray: '4 4' }
      : { fill: c.surfaceHover, stroke: 'none', radius: radius.lg }}
    contentStyle={{
      ...TYPO.caption, fontVariantNumeric: 'tabular-nums', color: c.text, background: c.card,
      padding: spacing.md, borderColor: c.border, borderRadius: curves.compact.px,
      boxShadow: `0 ${shadow.soft.shadowOffset.height}px ${shadow.soft.shadowRadius}px ${translucent(shadow.soft.shadowColor, shadow.soft.shadowOpacity * 100)}`,
    }}
    labelStyle={{ ...TYPO.bodyStrong, marginBottom: spacing.xs }} separator=" · "
    itemStyle={{ color: c.textSecondary, paddingBlock: spacing.xs }}
    formatter={value => formatCurrency(view === 'drivers' ? Math.abs(Number(value)) : Number(value))}
    labelFormatter={label => {
      if (view === 'pace') return 'Día ' + label + ' del periodo'
      if (view !== 'plans') return label
      const point = series.view === 'plans' && series.points.find(item => item.label === label)
      return point ? label + ' · ' + formatCurrency(point.monthly + point.recurring) : label
    }} />
  if (!points.length) return null
  return <>
    <XStack gap="$md" flexWrap="wrap">
      {legend.map((label, i) => <XStack key={label} gap="$xs" alignItems="center">
        {view === 'pace'
          ? <svg aria-hidden width={spacing.xl} height={spacing.sm}>
              <line x1={2} x2={spacing.xl - 2} y1="50%" y2="50%" stroke={colors[i]} strokeLinecap="round"
                strokeWidth={i ? 2 : 3} strokeDasharray={i ? '5 5' : undefined} />
            </svg>
          : <span aria-hidden style={{ width: spacing.md, height: spacing.md, borderRadius: radius.xs, background: colors[i] }} />}
        <Text {...TYPO.caption} color="$textSecondary">{label}</Text>
      </XStack>)}
    </XStack>
    <ResponsiveContainer key={view} className="ui-fade" width="100%" height={view === 'drivers' ? Math.max(160, points.length * 42) : 220} minWidth={0}>
      {view === 'pace' ? <LineChart data={points} title="Gasto acumulado por día">
        <CartesianGrid vertical={false} stroke={c.border} />
        <XAxis {...axis} dataKey="label" interval="preserveStartEnd" minTickGap={spacing.md} padding={{ right: spacing.md }} />
        <YAxis {...axis} width={58} tickFormatter={money} />
        {tooltip}
        <Line type="monotoneX" strokeLinecap="round" strokeLinejoin="round"
          dataKey="previous" name={legend[1]} stroke={colors[1]} strokeDasharray="5 5" strokeWidth={2} dot={points.length === 1} isAnimationActive={false} />
        <Line type="monotoneX" strokeLinecap="round" strokeLinejoin="round"
          dataKey="current" name={legend[0]} stroke={colors[0]} strokeWidth={3} dot={points.length === 1} isAnimationActive={false} />
      </LineChart> : view === 'drivers' ? <BarChart layout="vertical" data={points} stackOffset="sign" title="Cambio de gasto por categoría">
        <XAxis {...axis} type="number" tickFormatter={signed} />
        <YAxis {...axis} type="category" dataKey="label" width={88} interval={0}
          tickFormatter={(label: string) => label.length > 16 ? label.slice(0, 15) + '…' : label} />
        <ReferenceLine x={0} stroke={c.textSecondary} />
        {tooltip}
        <Bar name="Aumento" dataKey="up" stackId="delta" fill={colors[0]} barSize={20}
          radius={[0, radius.md, radius.md, 0]} isAnimationActive={false} />
        <Bar name="Reducción" dataKey="down" stackId="delta" fill={colors[1]} barSize={20}
          radius={[0, radius.md, radius.md, 0]} isAnimationActive={false} />
      </BarChart> : <BarChart data={points} title="Pagos mensuales estimados" maxBarSize={28} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke={c.border} />
        <XAxis {...axis} dataKey="label" />
        <YAxis {...axis} width={58} tickFormatter={money} />
        {tooltip}
        <Bar dataKey="monthly" name="MSI" stackId="payments" fill={colors[0]}
          background={{ fill: translucent(c.balanceText, 10), radius: radius.full }}
          shape={props => paymentBar(props, true)} isAnimationActive={false} />
        <Bar dataKey="recurring" name="Recurrentes" stackId="payments" fill={colors[1]}
          shape={props => paymentBar(props, false)} isAnimationActive={false} />
      </BarChart>}
    </ResponsiveContainer>
  </>
}

export function Values({ series: data, expanded, toggle }: Omit<Props, 'scheme'>) {
  return <CollapsibleGroup title="Ver importes" countLabel={String(data.rows.length)} expanded={expanded} onToggle={toggle}>
    <table className="chart-values" aria-label={data.title}>
      <thead><tr>{data.columns.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{data.rows.map(([label, ...values]) => <tr key={label}>
        <th scope="row">{label}</th>{values.map((v, i) => <td key={i}>{v}</td>)}
      </tr>)}</tbody>
    </table>
  </CollapsibleGroup>
}

export function InteractiveChart({ series }: { series: ChartSeries }) {
  const { scheme } = useTheme()
  const [expanded, setExpanded] = useState(false)
  return <>
    <FinancialChart scheme={scheme} series={series} />
    <Values series={series} expanded={expanded} toggle={() => setExpanded(!expanded)} />
  </>
}
