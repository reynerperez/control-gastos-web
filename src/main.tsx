// Tipografía Inter (misma familia que usa el tema de Tamagui, igual que el móvil)
import '@fontsource-variable/inter'
import { FeedbackProvider } from '@/components/ui/Feedback'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { TamaguiProvider, Theme } from 'tamagui'

import App from './App'
import { themeStyles } from './constants/webTheme'
import { AppearanceContext, useAppearanceSettings } from './hooks/useTheme'
// Design system compartido con la app móvil (archivo copiado del proyecto Expo)
import tamaguiConfig from './tamagui.config'
import './index.css'

export function Root() {
  const appearance = useAppearanceSettings()
  return (
    <AppearanceContext.Provider value={appearance}>
      <style>{themeStyles}</style>
      <TamaguiProvider config={tamaguiConfig} defaultTheme={appearance.scheme}>
        <Theme name={appearance.scheme}>
          <FeedbackProvider><App /></FeedbackProvider>
          <div id="sheet-root" />
        </Theme>
      </TamaguiProvider>
    </AppearanceContext.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      console.warn('El modo sin conexión no está disponible.')
    })
  })
}
