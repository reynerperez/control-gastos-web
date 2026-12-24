/** La ruta de detalle identifica el pago, incluso cuando la operación tiene varios. */
export function movementPath(paymentId: string, edit = false) {
  return '/movimientos/' + encodeURIComponent(paymentId) + (edit ? '?editar=1' : '')
}

/** Solo conserva destinos internos de movimientos al pasar por el inicio de sesión. */
export function movementDestination(path: unknown) {
  return typeof path === 'string' && /^\/movimientos\/[a-zA-Z0-9_-]+(?:\?editar=1)?$/.test(path)
    ? path
    : undefined
}

export function isProposalId(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
}

export function proposalPath(id: string) {
  return isProposalId(id) ? '/propuestas/' + id : undefined
}

export function loginDestination(path: unknown) {
  if (typeof path === 'string' && path.startsWith('/propuestas/')) {
    return proposalPath(path.slice('/propuestas/'.length))
  }
  return movementDestination(path)
}
