import type { ReactNode } from 'react'
import { AppIcon } from './Icon'
import { CategoryIcon } from './CategoryIcon'
import { palette } from '@/constants/webTheme'

type Props = {
  title: string
  subtitle?: ReactNode
  icon?: string
  iconColor?: string
  ariaLabel?: string
  onPress: () => void
  expanded?: boolean
  menuItem?: boolean
  compact?: boolean
  disabled?: boolean
}

/** Una fila, una acción. El botón nativo conserva el foco y la activación por teclado. */
export function ActionRow({
  title, subtitle, icon, iconColor = palette.primary, ariaLabel, onPress, expanded, compact, disabled, menuItem,
}: Props) {
  return (
    <button type="button" className="action-row" data-compact={compact || undefined}
      role={menuItem ? 'menuitem' : undefined} tabIndex={menuItem ? -1 : undefined}
      aria-expanded={expanded} aria-label={ariaLabel ?? title} disabled={disabled} onClick={onPress}>
      {icon && <CategoryIcon icon={icon} color={iconColor} size={compact ? 36 : 40} />}
      <span className="action-row-copy">
        <strong>{title}</strong>
        {subtitle && subtitle !== title && <small>{subtitle}</small>}
      </span>
      <AppIcon name={expanded === undefined ? 'chevron-forward' : expanded ? 'chevron-up' : 'chevron-down'} size={17} color="currentColor" />
    </button>
  )
}
