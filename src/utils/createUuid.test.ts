import { expect, it, vi } from 'vitest'

import { createUuid } from './createUuid'

it('genera un UUID v4 en HTTP local cuando solo está disponible getRandomValues', () => {
  vi.stubGlobal('crypto', {
    getRandomValues: (bytes: Uint8Array) => bytes.fill(0xff),
  })
  try {
    expect(createUuid()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
  } finally {
    vi.unstubAllGlobals()
  }
})
