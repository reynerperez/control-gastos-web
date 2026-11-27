type RevealOptions = {
  /**
   * Alto (px) que el teclado u otro elemento tapará por debajo del contenedor.
   * Permite anticipar el desplazamiento antes de que el área visible se reduzca.
   */
  bottomInset?: number
  /**
   * Coloca el campo a esta fracción del alto visible (0 = arriba, 1 = abajo).
   * Sin `anchor` el desplazamiento es el mínimo necesario.
   */
  anchor?: number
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
  { bottomInset = 0, anchor, smooth = false }: RevealOptions = {}
) {
  const visibleHeight = container.clientHeight - bottomInset
  if (visibleHeight <= 0 || container.scrollHeight <= container.clientHeight) return false

  const area = container.getBoundingClientRect()
  const field = target.getBoundingClientRect()
  const style = getComputedStyle(container)
  const top = area.top + container.clientTop + (parseFloat(style.scrollPaddingTop) || 0)
  const bottom = area.top + container.clientTop + visibleHeight -
    (parseFloat(style.scrollPaddingBottom) || 0)

  let next = container.scrollTop
  if (field.top < top) {
    next += field.top - top
  } else if (field.bottom > bottom) {
    // Con `anchor` subimos el campo a la zona alta para que Safari lo considere
    // visible antes de abrir el teclado; sin él, lo justo para que quepa.
    const anchoredTop = anchor === undefined ? null : top + (bottom - top) * anchor
    next += anchoredTop !== null && field.top > anchoredTop
      ? field.top - anchoredTop
      : field.bottom - bottom
  }

  if (next === container.scrollTop) return false
  if (smooth) container.scrollTo({ top: next, behavior: 'smooth' })
  else container.scrollTop = next
  return true
}
