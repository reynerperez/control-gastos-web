import { useId, type ReactNode } from 'react'
import { AppIcon } from '@/components/ui/Icon'

type Props = {
  title: string
  toggleLabel?: string
  countLabel: string
  summary?: ReactNode
  expanded: boolean
  onToggle: () => void
  variant?: 'card' | 'section' | 'inset'
  children: ReactNode
}

/** El título permanece estable. El indicador y aria-expanded comunican el estado. */
export function CollapsibleGroup({
  title, toggleLabel = title, countLabel, summary, expanded, onToggle, variant = 'card', children,
}: Props) {
  const contentId = useId()
  const countId = `${contentId}-count`
  const summaryId = `${contentId}-summary`

  return (
    <div className="accordion" data-variant={variant}>
      <button
        type="button"
        role="button"
        className="accordion-toggle"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={contentId}
        aria-describedby={summary ? `${countId} ${summaryId}` : countId}
        aria-label={`${expanded ? 'Contraer' : 'Expandir'} ${toggleLabel}`}>
        <span className="accordion-title">{title}</span>
        <span className="accordion-count" id={countId}>{countLabel}</span>
        {summary && <span id={summaryId} className="accordion-total">{summary}</span>}
        <span className="accordion-arrow" aria-hidden="true">
          <AppIcon name="chevron-down" size={16} color="currentColor" />
        </span>
      </button>
      <div className="accordion-body" id={contentId} hidden={!expanded}>
        {expanded ? children : null}
      </div>
    </div>
  )
}
