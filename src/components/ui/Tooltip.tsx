import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AppIcon } from './Icon'

/** Ayuda para contenido sin acciones propias. El botón gestiona el foco y los toques. */
export function Tooltip({ label, description, children }: { label: string; description: string; children: React.ReactNode }) {
  const id = useId()
  const tooltip = useRef<HTMLSpanElement>(null)
  const [state, setState] = useState<'hidden' | 'waiting' | 'visible'>('hidden')

  useEffect(() => {
    if (state !== 'waiting') return
    const timeout = window.setTimeout(() => setState('visible'), 300)
    return () => window.clearTimeout(timeout)
  }, [state])

  // La capa superior evita que las tarjetas y los paneles recorten la ayuda.
  useLayoutEffect(() => {
    const tip = tooltip.current
    if (!tip || state !== 'visible') return
    tip.showPopover()
    const anchor = tip.parentElement!.getBoundingClientRect()
    const above = anchor.bottom + tip.offsetHeight > window.innerHeight && anchor.top >= tip.offsetHeight
    tip.style.top = `${above ? anchor.top - tip.offsetHeight : anchor.bottom}px`
    tip.style.left = `${Math.max(0, Math.min(anchor.right - tip.offsetWidth, document.documentElement.clientWidth - tip.offsetWidth))}px`
    tip.style.transformOrigin = above ? 'bottom right' : 'top right'
    return () => tip.hidePopover()
  }, [state, description])

  useEffect(() => {
    if (state === 'hidden') return
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (state === 'visible') event.stopImmediatePropagation()
      close()
    }
    function close() { setState('hidden') }
    window.addEventListener('keydown', dismiss, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', dismiss, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [state])

  return (
    <span className="ui-tooltip"
      onPointerEnter={event => { if (event.pointerType === 'mouse' && state === 'hidden') setState('waiting') }}
      onPointerLeave={event => { if (event.pointerType === 'mouse') setState('hidden') }}>
      <button type="button" aria-label={label} aria-describedby={id}
        onFocus={event => { if (event.currentTarget.matches(':focus-visible')) setState('visible') }}
        onBlur={() => setState('hidden')}
        onClick={event => {
          event.currentTarget.focus()
          setState(state === 'visible' && (event.nativeEvent as PointerEvent).pointerType === 'touch' ? 'hidden' : 'visible')
        }}>
        {children}
      </button>
      <span ref={tooltip} popover="manual" id={id} role="tooltip" aria-hidden={state !== 'visible'}>
        <span className="ui-tooltip-surface">
          <AppIcon name="information-circle" size={18} color="var(--tint)" />
          {description}
        </span>
      </span>
    </span>
  )
}

export function InfoTooltip({ label, description }: { label: string; description: string }) {
  return (
    <Tooltip label={`Cómo se calcula: ${label}`} description={description}>
      <span className="info-icon"><AppIcon name="information-circle" size={17} color="currentColor" /></span>
    </Tooltip>
  )
}
