import { Sidebar } from './Sidebar'
import { palette } from '@/constants/webTheme'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Text, XStack, YStack, ScrollView } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { AppIcon } from '@/components/ui/Icon'
import { useAuth } from '@/contexts/AuthContext'
import { useModals } from '@/contexts/ModalsContext'
import { useData } from '@/hooks/useData'
import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import { getUserDisplayName } from '@/utils/user'

// ═══════════════════════════════════════════════════════════════
// 🧭 AppShell — layout web: sidebar de navegación + cabecera + contenido
//    Reemplaza a las NativeTabs de la app móvil.
//    Mobile-first: en pantallas chicas la navegación es una barra superior.
// ═══════════════════════════════════════════════════════════════

const sidebarKey = 'cg:sidebar:collapsed'

export { MoreScreen } from './Sidebar'

const PAGE_TITLES: { match: (path: string) => boolean; title: string }[] = [
  { match: p => p === '/calendario', title: 'Calendario' },
  { match: p => p.startsWith('/propuestas/'), title: 'Revisar propuesta' },
  { match: p => p === '/mas', title: 'Más' },
  { match: (p) => p === '/', title: 'Resumen' },
  {
    match: (p) => p === '/movimientos',
    title: 'Movimientos',
  },
  {
    match: (p) => p.startsWith('/movimientos/'),
    title: 'Detalle del movimiento',
  },
  {
    match: (p) => p === '/compromisos',
    title: 'Compromisos',
  },
  { match: (p) => p === '/presupuestos', title: 'Presupuestos' },
  { match: (p) => p === '/ajustes/categorias', title: 'Categorías' },
  { match: (p) => p === '/ajustes/metodos-de-pago', title: 'Métodos de pago' },
  { match: (p) => p === '/ajustes/espacio', title: 'Espacio compartido' },
  { match: (p) => p === '/ajustes/devtools', title: 'DevTools' },
  { match: (p) => p === '/ajustes', title: 'Ajustes' },
]

export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [isMoreLeaving, setIsMoreLeaving] = useState(false)
  const { user } = useAuth()
  const { historyError, refreshing, refresh } = useData()
  const { openTransactionForm } = useModals()

  // Refresco al volver a la pestaña: el espacio compartido no usa realtime.
  useAutoRefresh()

  const page = PAGE_TITLES.find((item) => item.match(location.pathname)) ?? PAGE_TITLES[0]
  const currentPath = location.pathname.replace(/\/$/, '') || '/'
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(sidebarKey) === 'true' }
    catch { return false }
  })
  const isMore = currentPath === '/mas'

  function toggleSidebar() {
    setCollapsed(!collapsed)
    try {
      localStorage.setItem(sidebarKey, String(!collapsed))
    } catch {
      // La preferencia sigue activa durante esta sesión.
    }
  }

  function goBackFromMore() {
    setIsMoreLeaving(false)
    if (location.state?.openedFromNavigation === true) navigate(-1)
    else navigate('/', { replace: true })
  }

  return (
    <YStack className="app-shell" data-more-screen={isMore ? (isMoreLeaving ? 'leaving' : 'active') : undefined} height="100vh" backgroundColor="$background" flexDirection="column" $gtSm={{ flexDirection: 'row' }}>
      {/* ═══════ Sidebar / barra superior en mobile ═══════ */}
      <Sidebar collapsed={collapsed} onToggle={toggleSidebar}
        name={getUserDisplayName(user)} email={user?.email} />

      {/* ═══════ Contenido ═══════ */}
      <YStack className="screen-frame" flex={1} minWidth={0} minHeight={0}>
        {/* Cabecera */}
        <XStack
          className="app-header"
          alignItems="center"
          justifyContent="space-between"
          gap="$md"
          paddingHorizontal="$lg"
          paddingVertical="$md"
          backgroundColor="$background">
          <YStack flex={1} minWidth={0}>
            <Text key={page.title} className="page-title" fontSize={24} fontWeight="700" color="$text" numberOfLines={1}>
              {page.title}
            </Text>
          </YStack>

          <div className="movement-launcher">
          <Button
            title="+ Nuevo movimiento"
            onPress={() => {
              if (navigator.onLine) openTransactionForm()
              else window.location.assign('/captura.html')
            }}
          />
          <span aria-hidden="true"><AppIcon name="add" size={26} color={palette.onPrimaryButton} /></span>
          </div>
        </XStack>

        {historyError && (
          <XStack role="alert" alignItems="center" gap="$sm" padding="$md" backgroundColor="$card">
            <Text flex={1} color="$text">No se pudo cargar el historial completo. Los totales pueden estar desactualizados.</Text>
            <Button title="Reintentar" size="sm" variant="secondary" loading={refreshing} onPress={() => void refresh()} />
          </XStack>
        )}
        {children}
      </YStack>
      {isMore && <button className="more-back" type="button" aria-label="Volver" disabled={isMoreLeaving}
        onClick={() => setIsMoreLeaving(true)}
        onAnimationEnd={event => {
          if (event.animationName === 'more-slide-out') goBackFromMore()
        }}>
        <AppIcon name="chevron-back" size={24} color="currentColor" />
      </button>}
    </YStack>
  )
}

export function ScreenScroll({ active = true, children }: { active?: boolean; children: React.ReactNode }) {
  return (
    <ScrollView className={active ? 'screen-scroll' : undefined} flex={1} minHeight={0} backgroundColor="$background">
      <YStack className={active ? 'screen-content' : undefined} paddingTop="$lg" paddingBottom="$xxl" width="100%">
        <YStack className={active ? 'screen-content-inner' : undefined} gap="$lg" width="100%" alignSelf="center">
          {children}
        </YStack>
      </YStack>
    </ScrollView>
  )
}
