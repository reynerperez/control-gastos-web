import type { TamaguiElement } from 'tamagui'
import { useLayoutEffect, useRef } from 'react'

/** El fondo viaja entre opciones. Los textos, el foco y las áreas táctiles quedan fijos. */
export function useSelectionMotion(value: string) {
  const group = useRef<TamaguiElement>(null)
  const previous = useRef<HTMLElement[]>([])

  useLayoutEffect(() => {
    const root = group.current
    if (!(root instanceof HTMLElement)) return
    // En la barra móvil «Más» representa también las rutas secundarias de escritorio.
    const selected = [...root.querySelectorAll<HTMLElement>(
      ':scope > :is([aria-current="page"], [aria-pressed="true"])'
    )]
    const last = previous.current
    previous.current = selected
    if (!last.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const from = last.find(item => item.parentElement === root && item.offsetWidth)
    const to = selected.find(item => item.offsetWidth)
    if (!from || !to || from === to) return

    // Las coordenadas locales ignoran la escala de pulsación y el desplazamiento del panel.
    to.style.setProperty('--selection-x', (from.offsetLeft - to.offsetLeft) + 'px')
    to.style.setProperty('--selection-y', (from.offsetTop - to.offsetTop) + 'px')
    to.style.setProperty('--selection-scale', String(from.offsetWidth / to.offsetWidth))
    to.dataset.sliding = ''
    return () => { delete to.dataset.sliding }
  }, [value])

  return group
}
