import { AppIcon } from './Icon'

type Tone = 'info' | 'success' | 'warning' | 'danger'

/** El texto siempre identifica el estado, incluso sin color ni movimiento. */
export function StatusBadge({ label, tone = 'info' }: { label: string; tone?: Tone }) {
  return (
    <span className="status-badge" data-tone={tone}>
      {tone === 'success' && <AppIcon name="checkmark-circle" size={15} color="currentColor" />}
      {label}
    </span>
  )
}
