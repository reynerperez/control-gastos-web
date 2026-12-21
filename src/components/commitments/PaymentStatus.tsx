import { StatusBadge } from '@/components/ui/StatusBadge'

type Props = {
  open: boolean
  confirmed: boolean
  overdue: boolean
  minimumRemaining: number | null
  settled?: boolean
  paid?: number
}

export function PaymentStatus({ open, confirmed, overdue, minimumRemaining, settled, paid }: Props) {
  if (settled) return <StatusBadge label={paid ? 'Pagado' : 'Sin saldo'} tone="success" />
  if (open) return <StatusBadge label="En curso" />
  if (!confirmed) return <StatusBadge label="Por revisar" />
  if (minimumRemaining === 0 && overdue) return <StatusBadge label="Saldo financiado" tone="warning" />
  if (minimumRemaining === 0) return <StatusBadge label="Mínimo cubierto" />
  if (overdue) return <StatusBadge label="Vencido" tone="danger" />
  return <StatusBadge label="Por pagar" tone="warning" />
}
