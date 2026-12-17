import type { Ref } from 'react'
import { AppIcon } from './Icon'

type Props = {
  ref?: Ref<HTMLButtonElement>
  icon: string
  title: string
  onPress: () => void
  disabled?: boolean
  expanded?: boolean
  className?: string
}

export function AssistedAction({ ref, icon, title, onPress, disabled, expanded, className }: Props) {
  return (
    <button ref={ref} type="button" className={`assisted-action ${className ?? ''}`}
      aria-label={title} aria-haspopup={expanded === undefined ? undefined : 'dialog'}
      aria-expanded={expanded} disabled={disabled} onClick={onPress}>
      <AppIcon name={icon} size={16} color="currentColor" />
      {title}
    </button>
  )
}
