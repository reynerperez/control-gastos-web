import { Tooltip } from './Tooltip'
import { AppIcon } from './Icon'

type Tone = 'info' | 'success' | 'warning' | 'danger'

/** El texto siempre identifica el estado, incluso sin color ni movimiento. */
export function StatusBadge({ label, description, tone = 'info' }: { label: string; description: string; tone?: Tone }) {
  return (
    <Tooltip label={`Estado: ${label}`} description={description}>
      <span className="status-badge" data-tone={tone}>
        {tone === 'success' && <AppIcon name="checkmark-circle" size={15} color="currentColor" />}
        {label}
      </span>
    </Tooltip>
  )
}
