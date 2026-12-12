import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Text, XStack, YStack, ScrollView } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { AppIcon } from '@/components/ui/Icon'
import { AppVersion } from '@/components/ui/AppVersion'
import { palette } from '@/constants/theme'
import { CSS_TRANSITION } from '@/constants/ui'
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

const NAV_ITEMS = [
  { to: '/', label: 'Resumen', icon: 'pie-chart-outline' },
  { to: '/movimientos', label: 'Movimientos', icon: 'swap-horiz' },
  { to: '/calendario', label: 'Calendario', icon: 'calendar-outline' },
]

const secondaryItems = [
  { to: '/compromisos', label: 'Compromisos', icon: 'repeat' },
  { to: '/presupuestos', label: 'Presupuestos', icon: 'wallet' },
  { to: '/ajustes', label: 'Ajustes', icon: 'settings-outline' },
]

const moreItem = { to: '/mas', label: 'Más', icon: 'ellipsis-horizontal' }

export function MoreScreen() {
  return <YStack gap="$sm">{secondaryItems.map(item => (
    <Link key={item.to} to={item.to} aria-label={item.label} style={{ textDecoration: 'none' }}>
      <XStack padding="$lg" gap="$md" alignItems="center" backgroundColor="$card" borderRadius="$lg" borderColor="$border" borderWidth={1}>
        <AppIcon name={item.icon} size={20} color={palette.primary} />
        <Text color="$text" flex={1} fontWeight="600">{item.label}</Text>
        <AppIcon name="chevron-forward" size={18} color={palette.muted} />
      </XStack>
    </Link>
  ))}</YStack>
}

const PAGE_TITLES: { match: (path: string) => boolean; title: string; subtitle?: string }[] = [
  { match: p => p === '/calendario', title: 'Calendario', subtitle: 'Pagos de tarjetas, ingresos y gastos por día' },
  { match: p => p === '/mas', title: 'Más' },
  { match: (p) => p === '/', title: 'Resumen', subtitle: 'Balance, gastos por categoría y presupuestos' },
  {
    match: (p) => p === '/movimientos',
    title: 'Movimientos',
    subtitle: 'Historial de ingresos y gastos',
  },
  {
    match: (p) => p.startsWith('/movimientos/'),
    title: 'Detalle del movimiento',
  },
  {
    match: (p) => p === '/compromisos',
    title: 'Compromisos',
    subtitle: 'MSI activos, servicios y suscripciones proyectadas',
  },
  { match: (p) => p === '/presupuestos', title: 'Presupuestos', subtitle: 'Límites mensuales por categoría' },
  { match: (p) => p === '/ajustes/categorias', title: 'Categorías', subtitle: 'Organiza tus categorías de gastos e ingresos' },
  { match: (p) => p === '/ajustes/metodos-de-pago', title: 'Métodos de pago', subtitle: 'Efectivo, tarjetas y sus fechas de corte' },
  { match: (p) => p === '/ajustes/espacio', title: 'Espacio compartido', subtitle: 'Invita a otra persona y compartan todos sus datos' },
  { match: (p) => p === '/ajustes/devtools', title: 'DevTools', subtitle: 'Playground de notificaciones web push' },
  { match: (p) => p === '/ajustes', title: 'Ajustes', subtitle: 'Cuenta y configuración' },
]

export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [isMoreLeaving, setIsMoreLeaving] = useState(false)
  const { user } = useAuth()
  const { openTransactionForm } = useModals()
  const { signOutThisDevice } = useData()

  // Refresco al volver a la pestaña: el espacio compartido no usa realtime.
  useAutoRefresh()

  const page = PAGE_TITLES.find((item) => item.match(location.pathname)) ?? PAGE_TITLES[0]
  const currentPath = location.pathname.replace(/\/$/, '') || '/'
  const isMore = currentPath === moreItem.to

  function navigateTo(path: string) {
    if (path === currentPath) return
    navigate(path, path === moreItem.to ? { state: { openedFromNavigation: true } } : undefined)
  }

  function goBackFromMore() {
    setIsMoreLeaving(false)
    if (location.state?.openedFromNavigation === true) navigate(-1)
    else navigate('/', { replace: true })
  }

  return (
    <YStack className="app-shell" data-more-screen={isMore ? (isMoreLeaving ? 'leaving' : 'active') : undefined} height="100vh" backgroundColor="$background" flexDirection="column" $gtSm={{ flexDirection: 'row' }}>
      {/* ═══════ Sidebar / barra superior en mobile ═══════ */}
      <YStack
        className="app-sidebar"
        width="100%"
        flexShrink={0}
        backgroundColor="$card"
        borderBottomWidth={1}
        borderBottomColor="$border"
        $gtSm={{
          width: 248,
          height: '100%',
          borderBottomWidth: 0,
          borderRightWidth: 1,
          borderRightColor: '$border',
        }}>
        {/* Marca */}
        <XStack className="app-brand" alignItems="center" gap="$md" padding="$lg">
          <YStack
            width={38}
            height={38}
            borderRadius="$md"
            alignItems="center"
            justifyContent="center"
            backgroundColor={palette.primaryLight}>
            <AppIcon name="wallet" size={20} color={palette.primary} />
          </YStack>
          <YStack flex={1}>
            <Text fontSize={15} fontWeight="800" color="$text">
              Control de Gastos
            </Text>
            <AppVersion />
          </YStack>
        </XStack>

        {/* Navegación */}
        <XStack className="primary-nav" gap="$xs" paddingHorizontal="$md" paddingBottom="$md" $gtSm={{ flexDirection: 'column', paddingBottom: 0 }}>
          {[...NAV_ITEMS, ...secondaryItems, moreItem].map((item) => {
            const active =
              item === moreItem ? location.pathname === '/mas' || secondaryItems.some(i => location.pathname.startsWith(i.to)) : item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)
            return (
              <XStack
                key={item.to}
                className={item === moreItem ? 'nav-more' : secondaryItems.includes(item) ? 'nav-secondary' : undefined}
                tabIndex={0}
                onKeyDown={event => { if ((event as unknown as KeyboardEvent).key === 'Enter') navigateTo(item.to) }}
                alignItems="center"
                justifyContent="center"
                gap="$sm"
                height={42}
                // En mobile los ítems reparten el ancho; en desktop cada uno
                // ocupa su contenido (usar `flex` con basis 0 los colapsaba)
                flexGrow={1}
                flexBasis="auto"
                $gtSm={{ flexGrow: 0, justifyContent: 'flex-start' }}
                paddingHorizontal="$md"
                borderRadius="$md"
                cursor="pointer"
                style={{ transition: CSS_TRANSITION }}
                backgroundColor={active ? '$primaryLight' : 'transparent'}
                hoverStyle={{ backgroundColor: active ? '$primaryLight' : '$surfaceHover' }}
                pressStyle={{ opacity: 0.7 }}
                onPress={() => navigateTo(item.to)}
                role="link"
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}>
                <AppIcon name={item.icon} size={18} color={active ? palette.primary : palette.muted} />
                {/* En pantallas chicas la barra superior muestra solo iconos
                    (el aria-label mantiene la accesibilidad) */}
                <Text
                  display="none"
                  $gtSm={{ display: 'flex' }}
                  fontSize={14}
                  fontWeight={active ? '700' : '500'}
                  color={active ? '$primary' : '$textSecondary'}>
                  {item.label}
                </Text>
              </XStack>
            )
          })}
        </XStack>

        {/* Usuario + salir (solo desktop) */}
        <YStack flex={1} />

        <YStack
          className="app-user"
          display="none"
          $gtSm={{ display: 'flex' }}
          gap="$sm"
          padding="$md"
          borderTopWidth={1}
          borderTopColor="$border">
          <XStack alignItems="center" gap="$sm">
            <YStack
              width={34}
              height={34}
              borderRadius="$full"
              alignItems="center"
              justifyContent="center"
              backgroundColor="$primaryLight">
              <AppIcon name="person" size={17} color={palette.primary} />
            </YStack>
            <YStack flex={1} minWidth={0}>
              <Text fontSize={13} fontWeight="700" color="$text" numberOfLines={1}>
                {getUserDisplayName(user)}
              </Text>
              <Text fontSize={11} color="$tabIconDefault" numberOfLines={1}>
                {user?.email}
              </Text>
            </YStack>
            <XStack
              width={34}
              height={34}
              alignItems="center"
              justifyContent="center"
              borderRadius="$md"
              cursor="pointer"
              style={{ transition: CSS_TRANSITION }}
              hoverStyle={{ backgroundColor: '$surfaceHover' }}
              pressStyle={{ opacity: 0.6 }}
              onPress={() => {
                if (window.confirm('¿Seguro que quieres cerrar sesión?')) {
                  void signOutThisDevice()
                }
              }}
              role="button"
              aria-label="Cerrar sesión">
              <AppIcon name="log-out-outline" size={18} color={palette.expense} />
            </XStack>
          </XStack>
        </YStack>
      </YStack>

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
          borderBottomWidth={1}
          borderBottomColor="$border"
          backgroundColor="$background">
          <YStack flex={1} minWidth={0}>
            <Text fontSize={20} fontWeight="800" color="$text" numberOfLines={1}>
              {page.title}
            </Text>
            {page.subtitle ? (
              <Text
                display="none"
                $gtSm={{ display: 'flex' }}
                fontSize={13}
                color="$tabIconDefault"
                numberOfLines={1}>
                {page.subtitle}
              </Text>
            ) : null}
          </YStack>

          <div className="movement-launcher">
          <Button
            title="+ Nuevo movimiento"
            onPress={() => openTransactionForm()}
          />
          <span aria-hidden="true"><AppIcon name="add" size={26} color={palette.white} /></span>
          </div>
        </XStack>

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
