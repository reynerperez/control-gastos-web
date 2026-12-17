import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { AppIcon } from '@/components/ui/Icon'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { formatCurrency } from '@/utils/format'
import { methodPreview, type Scheme } from './catalog'
import { palettes } from '@/constants/webTheme'

const week = [
  { day: 'Lun', income: 3200, expense: 950 },
  { day: 'Mar', income: 1800, expense: 1120 },
  { day: 'Mié', income: 4300, expense: 1600 },
  { day: 'Jue', income: 2500, expense: 890 },
  { day: 'Vie', income: 6100, expense: 1750 },
  { day: 'Sáb', income: 2000, expense: 1260 },
  { day: 'Dom', income: 1400, expense: 780 },
]
const totals = week.reduce((sum, item) => ({
  income: sum.income + item.income, expense: sum.expense + item.expense,
}), { income: 0, expense: 0 })
const peak = Math.max(...week.map(item => item.income - item.expense))

type Props = {
  scheme: Scheme
  paid: boolean
  onPay: () => void
  day: number | null
  onDay: (index: number | null) => void
}

export function Overview({ scheme, paid, onPay, day, onDay }: Props) {
  const credit = methodPreview('credit', scheme)
  const current = day === null ? totals : week[day]
  return <div className="lab-overview">
    <section className="lab-balance">
      <div className="lab-between">
        <span>Balance</span>
        <button onClick={() => onDay(null)} aria-pressed={day === null}>Semana</button>
      </div>
      <strong aria-live="polite">{formatCurrency(current.income - current.expense)}</strong>
      <div className="lab-week" role="group" aria-label="Balance por día">
        {week.map((item, index) => {
          const balance = item.income - item.expense
          return <button key={item.day} aria-pressed={day === index}
            aria-label={item.day + ' · ' + formatCurrency(balance)}
            onClick={() => onDay(index === day ? null : index)}>
            <span><i style={{ height: (balance / peak * 100) + '%' }} /></span>
            {item.day}
          </button>
        })}
      </div>
    </section>
    <div className="lab-metrics">
      {(['income', 'expense'] as const).map(key => (
        <section key={key} data-metric={key}>
          <div><i><AppIcon name={key === 'income' ? 'arrow-down' : 'arrow-up'} color="currentColor" size={17} /></i>
            {key === 'income' ? 'Ingresos' : 'Gastos'}</div>
          <strong>{formatCurrency(current[key])}</strong>
        </section>
      ))}
    </div>
    <h3>Mi tarjeta</h3>
    <Card className="lab-card lab-credit" gap="$lg">
      <div className="lab-credit-line">
        <CategoryIcon icon={credit.icon} color={credit.color} size={42} />
        <div>Crédito<small>•••• 4521</small></div>
        <div>{formatCurrency(paid ? 0 : 3500)}<small>{paid ? 'Pagada' : 'Pendiente'}</small></div>
      </div>
      <ProgressBar progress={paid ? 1 : 4500 / 8000} color={palettes[scheme].primary} />
      <Button title={paid ? 'Deshacer pago' : 'Simular pago'} variant={paid ? 'secondary' : 'primary'} onPress={onPay} />
    </Card>
  </div>
}
