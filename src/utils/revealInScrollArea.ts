type RevealOptions = {
  /** Campos vecinos en orden de prioridad, si caben junto al enfocado. */
  neighbors?: HTMLElement[]
  /** Desplazamiento animado (útil cuando el teclado ya está abierto). */
  smooth?: boolean
}

/**
 * Muestra el elemento desplazando únicamente el contenedor indicado.
 * Devuelve `true` si cambió la posición del scroll.
 */
export function revealInScrollArea(
  container: HTMLElement,
  target: Element,
  { neighbors = [], smooth = false }: RevealOptions = {}
) {
  if (container.scrollHeight <= container.clientHeight) return false

  const area = container.getBoundingClientRect()
  const field = target.getBoundingClientRect()
  const style = getComputedStyle(container)
  const top = area.top + container.clientTop + (parseFloat(style.scrollPaddingTop) || 0)
  const bottom = area.top + container.clientTop + container.clientHeight -
    (parseFloat(style.scrollPaddingBottom) || 0)

  let firstTop = field.top
  let lastBottom = field.bottom
  for (const neighbor of neighbors) {
    const bounds = neighbor.getBoundingClientRect()
    const center = bounds.top + bounds.height / 2
    const start = Math.min(firstTop, bounds.top)
    const end = Math.max(lastBottom, bounds.bottom)
    if (end - start <= bottom - top) {
      firstTop = start
      lastBottom = end
    } else {
      // Si no cabe entero, WebKit detecta el vecino al poder tocar su centro.
      const centerStart = Math.min(firstTop, center - 1)
      const centerEnd = Math.max(lastBottom, center + 1)
      if (centerEnd - centerStart <= bottom - top) {
        firstTop = centerStart
        lastBottom = centerEnd
      }
    }
  }

  const delta = firstTop < top ? firstTop - top : Math.max(0, lastBottom - bottom)
  if (!delta) return false
  const next = container.scrollTop + delta
  if (smooth) container.scrollTo({ top: next, behavior: 'smooth' })
  else container.scrollTop = next
  return true
}
