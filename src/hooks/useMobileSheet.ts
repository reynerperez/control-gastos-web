import { useSyncExternalStore } from 'react'

const mobileSheet = window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 500px)')
const subscribe = (notify: () => void) => {
  mobileSheet.addEventListener('change', notify)
  return () => mobileSheet.removeEventListener('change', notify)
}

export const isMobileSheet = () => mobileSheet.matches

export function useMobileSheet() {
  return useSyncExternalStore(subscribe, isMobileSheet)
}
