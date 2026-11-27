/** Muestra el elemento desplazando únicamente el contenedor indicado. */
export function revealInScrollArea(container: HTMLElement, target: Element) {
  if (container.scrollHeight <= container.clientHeight) return

  const area = container.getBoundingClientRect()
  const field = target.getBoundingClientRect()
  const style = getComputedStyle(container)
  const top = area.top + container.clientTop + (parseFloat(style.scrollPaddingTop) || 0)
  const bottom = area.top + container.clientTop + container.clientHeight -
    (parseFloat(style.scrollPaddingBottom) || 0)

  if (field.top < top) {
    container.scrollTop += field.top - top
  } else if (field.bottom > bottom) {
    container.scrollTop += Math.min(field.bottom - bottom, field.top - top)
  }
}
