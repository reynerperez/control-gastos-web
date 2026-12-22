import type { PointerEvent as ReactPointerEvent } from 'react'

// El puntero queda capturado en el tirador. La coordenada horizontal no cambia la columna.
export function startColumnFill(
  event: ReactPointerEvent<HTMLButtonElement>,
  commit: (first: number, last: number) => void,
) {
  if (!event.isPrimary || event.button !== 0) return
  const handle: HTMLButtonElement = event.currentTarget
  const cell = handle.closest('td')!
  const body = cell.closest('tbody')!
  const scroll = body.closest<HTMLElement>('.bulk-scroll')!
  const header = body.closest('table')!.tHead!
  if (body.hasAttribute('data-filling')) return
  const source = cell.closest('tr')!.sectionRowIndex
  const column = cell.cellIndex
  const pointer = event.pointerId
  const startY = event.clientY
  let moved = false
  let y = startY
  let end = source
  let frame = 0

  event.preventDefault()
  handle.setPointerCapture(pointer)
  body.dataset.filling = ''
  cell.dataset.source = ''
  const controller = new AbortController()
  const { signal } = controller

  function preview() {
    // Los límites son los puntos medios de los huecos entre filas.
    const first = body.rows[0].getBoundingClientRect()
    const step = body.rows[1].getBoundingClientRect().top - first.top
    const nearest = Math.round((y - first.top - first.height / 2) / step)
    const next = Math.max(0, Math.min(body.rows.length - 1, nearest))
    if (next === end) return
    for (let i = Math.min(end, next); i <= Math.max(end, next); i++) {
      const selected = i >= Math.min(source, next) && i <= Math.max(source, next)
      body.rows[i].cells[column].toggleAttribute('data-fill', selected && i !== source)
    }
    end = next
  }

  function track() {
    frame = 0
    const top = header.getBoundingClientRect().bottom
    const bottom = scroll.getBoundingClientRect().bottom
    const edge = body.rows[source].offsetHeight / 2
    const distance = y < top + edge ? y - top - edge : Math.max(0, y - bottom + edge)
    const before = scroll.scrollTop
    if (distance) scroll.scrollTop += Math.max(-edge, Math.min(edge, distance / 2))
    preview()
    if (scroll.scrollTop !== before) frame = requestAnimationFrame(track)
  }

  function cancel() {
    if (signal.aborted) return
    controller.abort()
    cancelAnimationFrame(frame)
    delete body.dataset.filling
    delete cell.dataset.source
    body.querySelectorAll('[data-fill]').forEach(node => node.removeAttribute('data-fill'))
    if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer)
  }

  handle.addEventListener('pointermove', e => {
    if (e.pointerId !== pointer || (!moved && Math.abs(e.clientY - startY) < 4)) return
    moved = true
    y = e.clientY
    if (!frame) frame = requestAnimationFrame(track)
  }, { signal })
  handle.addEventListener('pointerup', e => {
    if (e.pointerId !== pointer) return
    // Un clic en la mitad inferior del círculo no debe rellenar la siguiente fila.
    if (!moved && Math.abs(e.clientY - startY) < 4) return cancel()
    y = e.clientY
    preview()
    cancel()
    if (end !== source) commit(Math.min(source, end), Math.max(source, end))
  }, { signal })
  handle.addEventListener('lostpointercapture', cancel, { signal })
  handle.addEventListener('pointercancel', cancel, { signal })
  window.addEventListener('blur', cancel, { signal })
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') e.preventDefault()
    cancel()
  }, { capture: true, signal })
  return cancel
}
