import { describe, expect, it } from 'vitest'
import { loginDestination, movementDestination, movementPath, proposalPath } from './movementLinks'

describe('enlaces directos a movimientos', () => {
  it('admite únicamente el detalle y su edición tras iniciar sesión', () => {
    for (const edit of [false, true]) {
      const path = movementPath('pago-123', edit)
      expect(movementDestination(path)).toBe(path)
    }
  })
  it('descarta redirecciones externas, parámetros adicionales y rutas manipuladas', () => {
    for (const invalid of [null, '//otro.test', '/movimientos/..', '/movimientos/a?editar=1&amount=1',
      '/movimientos/a#token', '/movimientos/%2fetc', 'https://otro.test/movimientos/x']) {
      expect(movementDestination(invalid)).toBeUndefined()
    }
  })
})

describe('enlaces de revisión', () => {
  it('mantiene solo el identificador opaco al iniciar sesión', () => {
    const id = 'cfa89a83-91ac-4899-8f8f-d3d95b17576e'
    const path = '/propuestas/' + id
    expect(proposalPath(id)).toBe(path)
    expect(loginDestination(path)).toBe(path)
    expect(loginDestination('/movimientos/abc?editar=1')).toBe('/movimientos/abc?editar=1')
    for (const invalid of [path + '?aprobar=1', path + '#importe', path + '/otra', '//ejemplo.com' + path,
      '/propuestas/..', '/propuestas/falso', null]) expect(loginDestination(invalid)).toBeUndefined()
  })
})
