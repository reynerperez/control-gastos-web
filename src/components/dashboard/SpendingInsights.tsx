import { useState } from 'react'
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

function ComparisonCard({ comparison }: { comparison: NonNullable<Comparison> }) {
  const { current, previous, start, through, previousStart, previousEnd } = comparison
  const delta = Math.round((current - previous) * 100) / 100
  const peak = Math.max(current, previous, 1)
  return <Card className="spend-widget" gap="$sm">
    <Text {...TYPO.cardTitle} color="$text">Cambio en gastos</Text>
    <Text {...TYPO.amount} color={delta > 0 ? '$expense' : delta < 0 ? '$income' : '$text'}>
      {delta === 0 ? 'Sin cambio' : formatCurrency(Math.abs(delta)) + (delta > 0 ? ' más' : ' menos')}
    </Text>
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
  </Card>
}

export function SpendingInsights({ summary, comparison }: { summary: Summary; comparison: Comparison }) {
  const { weekdays, spendingDays, expense, installments, income } = summary
  const [day, setDay] = useState<number | null>(null)
  const max = Math.max(...weekdays)
  const active = day ?? weekdays.indexOf(max)
  const hasMsi = installments > 0
  return <XStack gap="$lg" flexWrap="wrap">
    {comparison?.previous ? <ComparisonCard comparison={comparison} /> : (
      <Card className="spend-widget" gap="$sm">
        <Text {...TYPO.cardTitle} color="$text">Promedio por día con gastos</Text>
        <Text {...TYPO.amount} color="$text">{formatCurrency(expense / spendingDays)}</Text>
        <Text {...TYPO.caption} color="$textSecondary">
          {spendingDays === 1 ? 'Un día con gastos' : spendingDays + ' días con gastos'} en el periodo
        </Text>
        {comparison && <Text {...TYPO.caption} color="$textSecondary">
          Sin gastos registrados del {shortDate(comparison.previousStart)} al {shortDate(comparison.previousEnd)} para comparar.
        </Text>}
      </Card>
    )}
    <Card className="spend-widget" gap="$sm">
      <Text {...TYPO.cardTitle} color="$text">Gasto por día de la semana</Text>
      <XStack alignItems="baseline" flexWrap="wrap" gap="$sm" aria-live="polite">
        <Text key={active} className="ui-reveal" {...TYPO.amount} color="$text">{formatCurrency(weekdays[active])}</Text>
        <Text {...TYPO.caption} color="$textSecondary">{days[active]} · {percent(weekdays[active] / expense)}</Text>
      </XStack>
      <div className="spend-week" role="group" aria-label="Gasto acumulado por día de la semana">
        {weekdays.map((value, i) => <button key={days[i]} type="button" aria-pressed={active === i}
          aria-label={days[i] + ' · ' + formatCurrency(value)} onClick={() => setDay(i)}>
          <span><i style={{ height: value / max * 100 + '%', animationDelay: i * 25 + 'ms' }} /></span>{days[i].slice(0, 3)}
        </button>)}
      </div>
    </Card>
    <Card className="spend-widget" gap="$sm">
      <Text {...TYPO.cardTitle} color="$text">{hasMsi ? 'Peso de los MSI' : income ? 'Ingresos destinados a gastos' : 'Mayor gasto en un día'}</Text>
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
    {active && <CategoryItems key={active.id} group={active} />}
  </YStack>
}

function CategoryItems({ group }: { group: CategorySpend }) {
  const [limit, setLimit] = useState(5)
  return <YStack className="ui-reveal" borderTopColor="$border" borderTopWidth={1} paddingTop="$md" gap="$sm">
    <Text {...TYPO.bodyStrong} color="$text">{group.label} · {group.items.length === 1 ? '1 cargo' : group.items.length + ' cargos'}</Text>
    {group.items.slice(0, limit).map(({ entry, amount }) => (
      <TransactionLink key={entry.id} transactionId={entry.transaction.id}>
        <XStack gap="$sm" alignItems="center" padding="$sm" borderRadius="$md" hoverStyle={{ backgroundColor: '$surfaceHover' }}>
          <YStack flex={1} minWidth={0}>
            <Text {...TYPO.body} color="$text" numberOfLines={1}>{getMovementPresentation(entry.transaction).title}</Text>
            <Text {...TYPO.caption} color="$textSecondary">{formatDateLabel(entry.date)}
              {entry.kind === 'msi-installment' && ' · MSI ' + entry.installment.number + '/' + entry.transaction.installments_count}</Text>
          </YStack>
          <Text {...TYPO.bodyStrong} color="$text">{formatCurrency(amount)}</Text>
          <AppIcon name="chevron-forward" size={14} color={palette.muted} />
        </XStack>
      </TransactionLink>
    ))}
    {limit < group.items.length && <Button title="Ver más movimientos" size="sm" variant="secondary" onPress={() => setLimit(limit + 5)} />}
  </YStack>
}
