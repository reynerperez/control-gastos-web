import { StatusBadge } from '@/components/ui/StatusBadge'

type Props = {
  open: boolean
  confirmed: boolean
  overdue: boolean
  minimumRemaining: number | null
  settled?: boolean
  paid?: number
}

function paymentState({ open, confirmed, overdue, minimumRemaining, settled, paid }: Props) {
  if (settled) return paid ? 'Pagado' : 'Sin saldo'
  if (open) return 'En curso'
  if (!confirmed) return 'Por revisar'
  if (minimumRemaining === 0) return overdue ? 'Saldo financiado' : 'Mínimo cubierto'
  return overdue ? 'Vencido' : 'Por pagar'
}

const states = {
  'Pagado': ['success', 'Los pagos registrados cubren el total de este corte.'],
  'Sin saldo': ['success', 'No hay saldo pendiente en este corte.'],
  'En curso': ['info', 'El periodo sigue abierto. El consumo puede cambiar hasta el corte.'],
  'Por revisar': ['info', 'El importe y la fecha límite son estimaciones. Falta confirmar el corte.'],
  'Saldo financiado': ['warning', 'Pasó la fecha límite y cubriste el mínimo, pero aún queda saldo por pagar.'],
  'Mínimo cubierto': ['info', 'Ya cubriste el pago mínimo. El importe mostrado es el saldo restante.'],
  'Vencido': ['danger', 'Pasó la fecha límite y aún hay un pago pendiente en este corte.'],
  'Por pagar': ['warning', 'El corte está confirmado y queda saldo por pagar antes de la fecha límite.'],
} as const

export function PaymentStatus(props: Props) {
  const label = paymentState(props)
  const [tone, description] = states[label]
  return <StatusBadge label={label} tone={tone} description={description} />
}
