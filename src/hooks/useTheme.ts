import { createContext, useContext, useLayoutEffect, useState } from 'react'
import { palettes } from '@/constants/webTheme'

type Scheme = keyof typeof palettes
const key = 'cg:appearance'
export const AppearanceContext = createContext<{
  scheme: Scheme
  setScheme: (scheme: Scheme) => void
} | null>(null)

export function useAppearanceSettings() {
  const [scheme, setScheme] = useState<Scheme>(() => {
    try { return localStorage.getItem(key) === 'light' ? 'light' : 'dark' }
    catch { return 'dark' }
  })

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.appearance = scheme
    root.style.colorScheme = scheme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palettes[scheme].background)
    try { localStorage.setItem(key, scheme) }
    catch { /* En navegación privada se conserva durante la sesión. */ }
  }, [scheme])

  return { scheme, setScheme }
}

export function useTheme() {
  const value = useContext(AppearanceContext)
  if (!value) throw new Error('Falta el proveedor de apariencia.')
  return value
}
