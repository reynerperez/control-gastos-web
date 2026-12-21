import type { ReactNode } from 'react'
import { AppIcon } from '@/components/ui/Icon'
import { formatCurrency } from '@/utils/format'

export function HistoryEntry({ dates, amount, status, tone, estimated, children }: {
  dates: string
  estimated?: boolean
  amount: number
  status: string
  tone: 'late' | 'paid' | 'pending'
  children: ReactNode
}) {
  return (
    <details className="payment-period history-entry" data-tone={tone}>
      <summary aria-label={`${estimated ? 'Fechas estimadas, ' : ''}${dates}, ${status}, ${formatCurrency(amount)}`}>
        <span className="history-dates" title={estimated ? 'Fechas estimadas' : undefined}>{dates}</span>
        <span className="card-payment-amount">{formatCurrency(amount)}</span>
        <span className="history-state">{status}</span>
        <AppIcon name="chevron-down" size={16} color="currentColor" />
      </summary>
      <div className="history-content">{children}</div>
    </details>
  )
}
