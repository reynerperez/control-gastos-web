import { AppIcon } from './Icon'
import { SegmentedControl } from './SegmentedControl'
import { StatusBadge } from './StatusBadge'
import type { DuplicatePair } from '@/utils/duplicateDetection'

export function ReviewScope({ current, change }: { current: boolean; change: (current: boolean) => void }) {
  return (
    <SegmentedControl label="Alcance de la revisión" size="md"
      options={[{ key: 'all', label: 'Todo el historial' }, { key: 'current', label: 'Vista actual' }] as const}
      value={current ? 'current' : 'all'} onChange={value => change(value === 'current')} />
  )
}

export function PairHeader({ pair, open, toggle, label }: {
  pair: DuplicatePair; open: boolean; toggle: () => void; label: string
}) {
  return (
    <div className="pair-controls">
      <StatusBadge label={label} tone={pair.level === 'confirm' ? 'warning' : 'info'}
        description={`La puntuación indica cuánto se parecen los movimientos. ${pair.reasons.join(' · ')}`} />
      <button type="button" className="pair-header ui-press" aria-expanded={open}
        aria-description={[label, ...pair.reasons].join(', ')}
        aria-label={open ? 'Cerrar comparación' : 'Comparar'} onClick={toggle}>
        <span>{open ? 'Contraer' : 'Comparar'}<AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={16} color="currentColor" /></span>
      </button>
    </div>
  )
}
