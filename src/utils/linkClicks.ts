/**
 * Detiene un clic dentro de una fila-enlace: evita que navegue al detalle
 * cuando en realidad se pulsó un chip interno (desglose, expandir…).
 */
export function stopLinkActivation(event: unknown) {
  const target = event as {
    stopPropagation?: () => void
    preventDefault?: () => void
  }
  target.stopPropagation?.()
  target.preventDefault?.()
}
