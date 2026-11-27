import { useSyncExternalStore } from 'react'

const touch = window.matchMedia('(pointer: coarse)')
const subscribe = (notify: () => void) => {
  touch.addEventListener('change', notify)
  return () => touch.removeEventListener('change', notify)
}

export function useTouchInput() {
  return useSyncExternalStore(subscribe, () => touch.matches)
}
