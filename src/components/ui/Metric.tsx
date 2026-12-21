import { formatCurrency } from '@/utils/format'
import { AppIcon } from './Icon'

type Props = {
  label: string
  amount: number
  tone?: 'income' | 'expense' | 'budget'
  icon?: string
}

/** Mantiene la etiqueta fija al cambiar la cifra o el periodo. */
export function Metric({ label, amount, tone, icon }: Props) {
  const value = formatCurrency(amount)
  return (
    <section data-metric={tone}>
      <span>{icon && <i><AppIcon name={icon} size={17} color="currentColor" /></i>}{label}</span>
      <strong key={value} className="ui-fade">{value}</strong>
    </section>
  )
}
