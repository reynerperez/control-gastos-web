import { movementPath } from '@/utils/movementLinks'

export const PRODUCTION_ORIGIN = 'https://bills.reyneerperez.workers.dev'

export function movementLinks(origin: string, paymentId: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(paymentId)) return {}
  return {
    detail_url: origin + movementPath(paymentId),
    edit_url: origin + movementPath(paymentId, true),
  }
}
