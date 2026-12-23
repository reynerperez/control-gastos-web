import { ExpenseChart } from '@/components/charts/ChartPanel'
import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { InfoTooltip } from '@/components/ui/Tooltip'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { Metric } from '@/components/ui/Metric'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { Modal } from '@/components/ui/Modal'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { explainExpenses, monthDayIndex, weekdayIndex, type currentWeekExpenses } from '@/utils/dashboardInsights'
import { Text, XStack, YStack } from 'tamagui'
import { Card } from '@/components/ui/Card'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { TransactionLink } from '@/components/ui/TransactionLink'
import { Button } from '@/components/ui/Button'
import { DonutChart } from '@/components/ui/DonutChart'
import { AppIcon } from '@/components/ui/Icon'
import { palette } from '@/constants/webTheme'
import { TYPO } from '@/constants/ui'
import { formatCurrency, formatDateLabel } from '@/utils/format'
import { getMovementPresentation } from '@/utils/movementPresentation'
import type { CategorySpend, compareExpenses, summarizePeriod } from '@/utils/dashboardInsights'
import './spending.css'

type Summary = ReturnType<typeof summarizePeriod>
type Comparison = ReturnType<typeof compareExpenses>
const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const percent = (share: number) => share > 0 && share < 0.01 ? '<1%' : Math.round(share * 100) + '%'
const shortDate = (date: string) => new Date(date).toLocaleDateString('es-MX', {
  day: 'numeric', month: 'short', timeZone: 'UTC',
})

function InsightTitle({ title, description }: { title: string; description: string }) {
  return <XStack alignItems="center" justifyContent="space-between" gap="$xs">
    <Text {...TYPO.cardTitle} flexShrink={1} color="$text">{title}</Text>
    <InfoTooltip label={title} description={description} />
  </XStack>
}

function Details({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const host = open && document.getElementById('sheet-root')
  return <>
    <div className="spend-details">
      <button ref={trigger} type="button" aria-expanded={open} aria-haspopup="dialog" aria-label={`Ver detalle de ${title}`} onClick={() => setOpen(true)}>
        Ver detalle <AppIcon name="chevron-forward" size={14} color="currentColor" />
      </button>
    </div>
    {host && createPortal(
      <Modal open title={title} className="spend-dialog" onClose={() => {
        setOpen(false)
        trigger.current?.focus({ preventScroll: true })
      }}>
        <div onClick={event => {
          if ((event.target as Element).closest('a.transaction-link') && !event.metaKey && !event.ctrlKey) setOpen(false)
        }}>
          <YStack gap="$lg">{children}</YStack>
        </div>
      </Modal>, host)}
  </>
}

function Headline({ label, value, note, tone = 'text' }: {
  label: string
  value: string
  note?: string
  tone?: 'income' | 'expense' | 'text'
}) {
  return <YStack gap="$xs" aria-live="polite">
    <Text {...TYPO.cardTitle} color="$text" style={{ overflowWrap: 'anywhere' }}>{label}</Text>
    <Text key={value} className="ui-fade" style={{ overflowWrap: 'anywhere' }} {...TYPO.screenTitle} color={`$${tone}`}>{value}</Text>
    {note && <Text {...TYPO.body} color="$textSecondary">{note}</Text>}
  </YStack>
}

const asItems = (entries: Summary['expenses']) => entries.map(entry => ({ entry, amount: entry.displayAmount }))

function MovementGroup({ label, items }: Pick<CategorySpend, 'label' | 'items'>) {
  const [expanded, setExpanded] = useState(true)
  if (!items.length) return <Text {...TYPO.body} color="$textSecondary">{label} · Sin movimientos</Text>
  return <CollapsibleGroup title={label} countLabel={String(items.length)} expanded={expanded}
    onToggle={() => setExpanded(!expanded)}>
    <MovementRows items={items} />
  </CollapsibleGroup>
}

function Charges({ entries, filter, label = 'Movimientos' }: {
  label?: string
  entries: Summary['expenses']
  filter?: (entry: Summary['expenses'][number]) => boolean
}) {
  return <MovementGroup label={label} items={asItems(filter ? entries.filter(filter) : entries)} />
}

function interval(from: string, to: string) {
  if (from === to) return formatDateLabel(from)
  const start = from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8))
    : from.slice(0, 4) === to.slice(0, 4) ? shortDate(from) : formatDateLabel(from)
  return `${start} – ${formatDateLabel(to)}`
}

function ComparisonDetail({ comparison, insight }: {
  comparison: NonNullable<Comparison>
  insight: ReturnType<typeof explainExpenses>
}) {
  const [scope, setScope] = useState<'focus' | 'all'>('focus')
  const focus = scope === 'focus' ? insight : null
  const { start, through, previousStart, previousEnd } = comparison
  const now = focus?.now.total ?? comparison.current
  const before = focus?.before.total ?? comparison.previous
  const delta = Math.round((now - before) * 100) / 100
  const difference = formatCurrency(Math.abs(delta)) + (delta > 0 ? ' más' : ' menos')
  const change = delta === 0 ? 'Sin cambio' : difference + (before ? ' · ' + percent(Math.abs(delta) / before) : '')
  const rest = (Math.round((comparison.current - comparison.previous) * 100) - Math.round(delta * 100)) / 100
  const note = !before ? 'Sin gastos registrados en el periodo anterior.'
    : focus && rest ? `El resto de tus gastos ${rest > 0 ? 'subió' : 'bajó'} ${formatCurrency(Math.abs(rest))}.`
    : focus?.kind === 'category' ? 'Solo se suma la parte de cada compra que corresponde a esta categoría.'
    : undefined
  const periods = [
    { key: 'now', label: interval(start, through), amount: now, entries: comparison.currentEntries },
    { key: 'before', label: interval(previousStart, previousEnd), amount: before, entries: comparison.previousEntries },
  ] as const
  return <>
    {insight && <SegmentedControl label="Gastos a comparar" size="md" value={scope} onChange={setScope}
      options={[{ key: 'focus', label: insight.kind === 'merchant' ? 'Este comercio' : 'Esta categoría' },
        { key: 'all', label: 'Todos los gastos' }]} />}
    <Headline label={focus?.label ?? 'Frente al periodo anterior'} value={change} note={note}
      tone={delta > 0 ? 'expense' : delta < 0 ? 'income' : 'text'} />
    <div className="balance-summary metric-pair">
      {periods.map(({ key, label, amount }) => {
        const part = focus?.kind === 'merchant' ? focus[key] : null
        const hint = part?.average != null
          ? (part.purchases === 1 ? '1 compra' : part.purchases + ' compras') + '\nPromedio ' + formatCurrency(part.average)
          : undefined
        return <Metric key={key} label={label} amount={amount} hint={hint} />
      })}
    </div>
    {!focus && <ExpenseChart comparison={comparison} />}
    {periods.map(({ key, label, entries }) => <MovementGroup key={scope + key} label={label}
      items={focus ? focus[key].items : asItems(entries)} />)}
  </>
}

function ComparisonCard({ comparison }: { comparison: NonNullable<Comparison> }) {
  const { current, previous, start, through, previousStart, previousEnd } = comparison
  const delta = Math.round((current - previous) * 100) / 100
  const insight = useMemo(() => explainExpenses(comparison), [comparison])
  const peak = Math.max(current, previous, 1)
  return <Card className="spend-widget" gap="$sm">
    <InsightTitle title="Cambio en gastos"
      description="Restamos el gasto del intervalo anterior al del intervalo seleccionado. Si el periodo sigue en curso, comparamos solo los días transcurridos que tienen equivalente en ambos intervalos. Se excluyen fechas futuras. Destacamos el mayor cambio en la misma dirección por categoría o comercio. Otros gastos pueden compensarlo." />
    <Text {...TYPO.amount} color={delta > 0 ? '$expense' : delta < 0 ? '$income' : '$text'}>
      {delta === 0 ? 'Sin cambio' : formatCurrency(Math.abs(delta)) + (delta > 0 ? ' más' : ' menos')}
    </Text>
    {insight ? <Text {...TYPO.body} color="$text" style={{ overflowWrap: 'anywhere' }}>
      En {insight.label} gastaste {formatCurrency(Math.abs(insight.delta))} {delta > 0 ? 'más' : 'menos'}.
    </Text> : delta !== 0 && <Text {...TYPO.caption} color="$textSecondary">
      {percent(Math.abs(delta) / previous)} {delta > 0 ? 'más' : 'menos'} que en el periodo anterior
    </Text>}
    {[[start, through], [previousStart, previousEnd]].map(([from, to], index) => {
      const value = index === 0 ? current : previous
      return <YStack key={from} gap="$xs">
        <XStack justifyContent="space-between" flexWrap="wrap" gap="$xs">
          <Text {...TYPO.caption} color="$textSecondary">{shortDate(from)} – {shortDate(to)}</Text>
          <Text {...TYPO.caption} color="$text">{formatCurrency(value)}</Text>
        </XStack>
        <ProgressBar height={6} progress={value / peak} color={index === 0 ? palette.brand : palette.muted} />
      </YStack>
    })}
    <Details title="Cambio en gastos">
      <ComparisonDetail comparison={comparison} insight={insight} />
    </Details>
  </Card>
}

const views = [
  { key: 'week', label: 'Esta semana' },
  { key: 'weekday', label: '% por día' },
  { key: 'month', label: 'Día del mes' },
] as const
type DayView = typeof views[number]['key']
type DayProps = { summary: Summary; week: ReturnType<typeof currentWeekExpenses>; monthDays: number[] }

const help = {
  week: 'Gastos de esta semana, de lunes a domingo, incluso si cambia el mes. Incluye los cargos programados y es independiente del periodo elegido. Toca un día para ver su gasto y vuelve a tocarlo para ver el total.',
  weekday: 'Cada barra suma los gastos de ese día de la semana en todo el periodo. El porcentaje indica su parte del gasto total. Selecciona una barra para consultar otro día.',
  month: 'Cuanto más intenso el color, mayor es el gasto. Selecciona un número para ver su porcentaje del total. Si el periodo abarca varios meses, se suman los gastos del mismo número de día.',
}

function DailySpending({ summary, week, monthDays }: DayProps) {
  const [view, setView] = useState<DayView>('weekday')
  const [day, setDay] = useState<number | null>(null)
  const weekly = view === 'week'
  const monthly = view === 'month'
  const values = weekly ? week.values : monthly ? monthDays : summary.weekdays
  const max = Math.max(...values)
  const active = day ?? (weekly ? null : values.indexOf(max))
  const total = weekly ? values.reduce((sum, value) => sum + value, 0) : summary.expense
  const amount = active === null ? total : values[active]
  const labelFor = (i: number) => weekly ? days[i] + ' ' + shortDate(week.dates[i]) : monthly ? 'Día ' + (i + 1) : days[i]
  const label = active === null ? shortDate(week.dates[0]) + ' – ' + shortDate(week.dates[6]) : labelFor(active)
  const title = weekly ? 'Gastos de esta semana' : monthly ? 'Gasto por día del mes' : 'Gasto por día de la semana'
  return <Card className="spend-widget" gap="$sm">
    <InsightTitle title={title} description={help[view]} />
    <SegmentedControl label="Vista de gastos diarios" options={views} value={view}
      onChange={next => { setView(next); setDay(null) }} />
    <XStack alignItems="baseline" flexWrap="wrap" gap="$sm" aria-live="polite">
      <Text key={view + active} className="ui-reveal" {...TYPO.amount} color="$text">{formatCurrency(amount)}</Text>
      <Text {...TYPO.caption} color="$textSecondary">{label}{active !== null && total > 0 && ' · ' + percent(amount / total)}</Text>
    </XStack>
    <div className={monthly ? 'spend-month' : 'spend-week'} role="group" aria-label={title}>
      {values.map((value, i) => {
        const ratio = max ? value / max : 0
        return <button key={i} type="button" aria-pressed={active === i}
          aria-label={labelFor(i) + ' · ' + formatCurrency(value)}
          onClick={() => setDay(weekly && active === i ? null : i)}>
          {monthly ? <>
            <i aria-hidden="true" style={{ opacity: ratio ? 0.12 + ratio * 0.35 : 0 }} />
            {i + 1}
          </> : <>
            <span><i style={{ height: ratio * 100 + '%', animationDelay: i * 25 + 'ms' }} /></span>
            {days[i].slice(0, 3)}
          </>}
        </button>
      })}
    </div>
    {amount > 0 ? <Details title={`Gastos · ${label}`}>
      <Headline label={weekly && active === null ? 'Gasto de la semana' : 'Gasto acumulado'} value={formatCurrency(amount)}
        note={active !== null ? percent(amount / total) + (weekly ? ' del gasto de esta semana.' : ' del gasto del periodo seleccionado.') : undefined} />
      <Charges entries={weekly ? week.expenses : summary.expenses}
        filter={entry => active === null || (monthly ? monthDayIndex(entry.date) : weekdayIndex(entry.date)) === active} />
    </Details> : <Text {...TYPO.caption} color="$textSecondary">
      {active === null ? 'Sin gastos esta semana.' : 'Sin gastos para este día.'}
    </Text>}
  </Card>
}

export function SpendingInsights({ summary, comparison, week, monthDays }: DayProps & { comparison: Comparison }) {
  const { spendingDays, expense, installments, income } = summary
  const hasMsi = installments > 0
  const thirdTitle = hasMsi ? 'Peso de los MSI' : income ? 'Ingresos destinados a gastos' : 'Mayor gasto en un día'
  return <XStack gap="$lg" flexWrap="wrap">
    {comparison?.previous ? <ComparisonCard comparison={comparison} /> : (
      <Card className="spend-widget" gap="$sm">
        <InsightTitle title="Promedio por día con gastos"
          description="Dividimos el gasto total entre las fechas con gastos. Si haces varias compras el mismo día, ese día cuenta una sola vez." />
        <Text {...TYPO.amount} color="$text">{formatCurrency(expense / spendingDays)}</Text>
        <Text {...TYPO.caption} color="$textSecondary">
          {formatCurrency(expense)} en {spendingDays === 1 ? '1 día con gastos' : spendingDays + ' días con gastos'}
        </Text>
        {comparison && <Text {...TYPO.caption} color="$textSecondary">
          Sin gastos registrados del {shortDate(comparison.previousStart)} al {shortDate(comparison.previousEnd)} para comparar.
        </Text>}
        <Details title="Promedio por día con gastos">
          <Headline label="Promedio diario" value={formatCurrency(expense / spendingDays)}
            note={formatCurrency(expense) + ' entre ' + (spendingDays === 1 ? '1 día con gastos.' : spendingDays + ' días con gastos.')} />
          <Charges label="Gastos del periodo" entries={summary.expenses} />
        </Details>
      </Card>
    )}
    <DailySpending summary={summary} week={week} monthDays={monthDays} />
    <Card className="spend-widget" gap="$sm">
      <InsightTitle title={thirdTitle} description={hasMsi
        ? 'Es la parte del gasto total que corresponde a meses sin intereses (MSI). Solo sumamos las mensualidades con fecha de pago en el periodo, sin duplicar el importe de la compra.'
        : income
          ? 'Dividimos los gastos entre los ingresos del periodo. Si el resultado supera el 100 %, gastaste más de lo que ingresó.'
          : 'Sumamos los gastos de cada fecha y mostramos el día con el total más alto. El porcentaje indica cuánto representa del gasto del periodo.'} />
      {hasMsi ? <>
        <Text {...TYPO.amount} color={palette.creditText}>{formatCurrency(installments)} · {percent(installments / expense)}</Text>
        <ProgressBar progress={installments / expense} color={palette.credit} />
        <Text {...TYPO.caption} color="$textSecondary">Sin las mensualidades, tus gastos suman {formatCurrency(expense - installments)}.</Text>
      </> : income ? <>
        <Text {...TYPO.amount} color="$text">{percent(expense / income)}</Text>
        <ProgressBar progress={expense / income} />
        <Text {...TYPO.caption} color="$textSecondary">{expense > income ? 'Exceso sobre tus ingresos · ' : 'Balance del periodo · '}
          {formatCurrency(Math.abs(income - expense))}</Text>
      </> : <PeakDay summary={summary} />}
      <Details title={thirdTitle}>
        {hasMsi ? <>
          <Headline label="Mensualidades del periodo" value={formatCurrency(installments)}
            note={percent(installments / expense) + ' de ' + formatCurrency(expense) + ' en gastos. Solo se cuentan las mensualidades del periodo.'} />
          <ProgressBar progress={installments / expense} color={palette.credit} />
          <Charges label="Mensualidades" entries={summary.expenses} filter={entry => entry.kind === 'msi-installment'} />
        </> : income ? <>
          <Headline label={expense > income ? 'Gastos por encima de tus ingresos' : 'Saldo después de gastos'}
            value={formatCurrency(Math.abs(income - expense))} tone={expense > income ? 'expense' : 'text'}
            note={'Tus gastos equivalen al ' + percent(expense / income) + ' de tus ingresos.'} />
          <div className="balance-summary metric-pair">
            <Metric label="Gastos" amount={expense} tone="expense" icon="arrow-up" />
            <Metric label="Ingresos" amount={income} tone="income" icon="arrow-down" />
          </div>
          <Charges label="Gastos" entries={summary.expenses} />
          <Charges label="Ingresos" entries={summary.incomes} />
        </> : <>
          <Headline label={formatDateLabel(summary.peakDay.date)} value={formatCurrency(summary.peakDay.amount)}
            note={percent(summary.peakDay.amount / expense) + ' del gasto del periodo seleccionado.'} />
          <Charges entries={summary.expenses} filter={entry => entry.date === summary.peakDay.date} />
        </>}
      </Details>
    </Card>
  </XStack>
}

function PeakDay({ summary }: { summary: Summary }) {
  const { peakDay, expense } = summary
  return <>
    <Text {...TYPO.amount} color="$text">{formatCurrency(peakDay.amount)}</Text>
    <ProgressBar progress={peakDay.amount / expense} />
    <Text {...TYPO.caption} color="$textSecondary">{formatDateLabel(peakDay.date)} · {percent(peakDay.amount / expense)} del gasto</Text>
  </>
}

export function CategoryChart({ categories, expense }: Pick<Summary, 'categories' | 'expense'>) {
  const [selected, setSelected] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const index = categories.findIndex(group => group.id === selected)
  const active = categories[index]
  const visible = all || index >= 5 ? categories : categories.slice(0, 5)
  const toggle = (i: number) => setSelected(i === index ? null : categories[i].id)
  return <YStack gap="$md">
    <XStack gap="$lg" alignItems="center" justifyContent="center" flexWrap="wrap">
      <DonutChart size={174} strokeWidth={18}
        data={categories.map(group => ({ ...group, color: group.color ?? palette.muted }))}
        activeIndex={index} onSelect={toggle}
        centerLabel={active?.label ?? 'Total de gastos'} centerValue={formatCurrency(active?.value ?? expense)} />
      <YStack flex={1} flexBasis={230} minWidth={0} gap="$xs">
        {visible.map((group, i) => <button type="button" key={group.id} className="spend-category"
          aria-expanded={i === index} onClick={() => toggle(i)}>
          <i style={{ background: group.color ?? palette.muted }} />
          <span title={group.label}>{group.label}</span>
          <strong>{formatCurrency(group.value)}</strong>
          <small>{percent(group.value / expense)}</small>
          <AppIcon name="chevron-down" size={14} color="currentColor" />
        </button>)}
        {categories.length > 5 && <Button size="sm" variant="ghost"
          title={visible.length < categories.length ? 'Ver las ' + categories.length + ' categorías' : 'Ver menos'}
          onPress={() => { setAll(visible.length < categories.length); setSelected(null) }} />}
      </YStack>
    </XStack>
    {active && <MovementItems key={active.id} label={active.label} items={active.items} />}
  </YStack>
}

function MovementItems({ label, items }: Pick<CategorySpend, 'label' | 'items'>) {
  return <YStack className="ui-reveal" borderTopColor="$border" borderTopWidth={1} paddingTop="$md" gap="$sm">
    <Text {...TYPO.bodyStrong} color="$text">{label} · {items.length === 1 ? '1 movimiento' : items.length + ' movimientos'}</Text>
    <MovementRows items={items} />
  </YStack>
}

function MovementRows({ items }: Pick<CategorySpend, 'items'>) {
  const [limit, setLimit] = useState(5)
  return <YStack gap="$xs">
    {items.slice(0, limit).map(({ entry, amount }) => {
      const { title, category, breakdown } = getMovementPresentation(entry.transaction)
      return (
        <TransactionLink key={entry.id} transactionId={entry.transaction.id}>
          <XStack gap="$sm" alignItems="center" padding="$sm" borderRadius="$md" hoverStyle={{ backgroundColor: '$surfaceHover' }}>
            <CategoryIcon icon={category.icon} color={category.color} categories={breakdown?.categories} size={32} />
            <YStack flex={1} minWidth={0}>
              <Text {...TYPO.body} color="$text" numberOfLines={1}>{title}</Text>
              <Text {...TYPO.caption} color="$textSecondary">{formatDateLabel(entry.date)}
                {entry.kind === 'msi-installment' && ' · MSI ' + entry.installment.number + '/' + entry.transaction.installments_count}</Text>
            </YStack>
            <Text {...TYPO.bodyStrong} color="$text">{formatCurrency(amount)}</Text>
            <AppIcon name="chevron-forward" size={14} color={palette.muted} />
          </XStack>
        </TransactionLink>
      )
    })}
    {limit < items.length && <Button title="Ver más movimientos" size="sm" variant="secondary" onPress={() => setLimit(limit + 5)} />}
  </YStack>
}
