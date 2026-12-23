import { useEffect, useRef } from 'react'

const HOLD_MS = 500
const MOVE_TOLERANCE = 10

/** Un solo detector para todas las filas de Movimientos, incluidas las de carga progresiva. */
export function useMovementLongPress(enabled: boolean, select: (id: string) => void) {
  const container = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const root = container.current
    if (!enabled || !root) return
    let cancel: (() => void) | undefined

    function start(event: TouchEvent) {
      cancel?.()
      const target = event.target
      if (event.touches.length !== 1 || !(target instanceof Element)) return
      const link = target.closest('a.transaction-link')
      const id = link?.closest<HTMLElement>('[data-review-id]')?.dataset.reviewId
      if (!link || !id || target.closest('[role="button"]')) return

      const { clientX, clientY } = event.touches[0]
      const controller = new AbortController()
      const { signal } = controller
      let selected = false
      const timer = window.setTimeout(() => {
        if (!link.isConnected) return
        selected = true
        select(id)
      }, HOLD_MS)

      const stop = () => {
        window.clearTimeout(timer)
        controller.abort()
        cancel = undefined
      }
      cancel = stop
      target.addEventListener('touchmove', event => {
        const touch = (event as TouchEvent).touches[0]
        if (!selected && Math.hypot(touch.clientX - clientX, touch.clientY - clientY) > MOVE_TOLERANCE) stop()
      }, { passive: true, signal })
      // El enlace desaparece al seleccionar. Escuchar en el objetivo original evita
      // que al soltar se genere otro clic sobre la fila o sobre la barra nueva.
      target.addEventListener('touchend', event => {
        if (selected && event.cancelable) event.preventDefault()
        stop()
      }, { passive: false, signal })
      target.addEventListener('touchcancel', stop, { signal })
      link.addEventListener('contextmenu', event => event.preventDefault(), { signal })
      window.addEventListener('blur', stop, { signal })
    }

    root.addEventListener('touchstart', start, { passive: true })
    return () => {
      cancel?.()
      root.removeEventListener('touchstart', start)
    }
  }, [enabled, select])
  return container
}
