import { flush } from '../src/hooks/captureQueue'

self.addEventListener('sync', (event: any) => {
  if (event.tag === 'capturas') event.waitUntil(flush())
})
