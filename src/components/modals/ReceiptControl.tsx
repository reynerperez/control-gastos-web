import { palette } from '@/constants/webTheme'
import type { CSSProperties, ReactNode } from 'react'

import { AppIcon } from '@/components/ui/Icon'

export function ReceiptControl({ children, suggested, field, selector = false }: {
  children: ReactNode
  suggested?: boolean
  field?: string
  selector?: boolean
}) {
  return (
    <div className="receipt-control" data-field={field}
      data-suggested={suggested || undefined} data-selector={selector || undefined}
      style={{ '--receipt-accent': palette.primary } as CSSProperties}>
      {children}
      {suggested ? (
        <span className="receipt-ai-icon" role="img" aria-label="Rellenado por IA" title="Rellenado por IA">
          <AppIcon name="sparkles" size={12} />
        </span>
      ) : null}
    </div>
  )
}
