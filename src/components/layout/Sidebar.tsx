import { useSelectionMotion } from '@/hooks/useSelectionMotion'
import { palette } from '@/constants/webTheme'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Text, XStack, YStack } from 'tamagui'
import { AppIcon } from '@/components/ui/Icon'
import { AppVersion } from '@/components/ui/AppVersion'
import { CSS_TRANSITION } from '@/constants/ui'

const NAV_ITEMS = [
  { to: '/', label: 'Resumen', icon: 'pie-chart-outline' },
  { to: '/movimientos', label: 'Movimientos', icon: 'swap-horiz' },
  { to: '/calendario', label: 'Calendario', icon: 'calendar-outline' },
]

const secondaryItems = [
  { to: '/compromisos', label: 'Compromisos', icon: 'repeat' },
  { to: '/presupuestos', label: 'Presupuestos', icon: 'wallet' },
]

const settingsItem = { to: '/ajustes', label: 'Ajustes', icon: 'settings-outline' }
const mobileMoreItems = [...secondaryItems, settingsItem]

const moreItem = { to: '/mas', label: 'Más', icon: 'ellipsis-horizontal' }

export function MoreScreen() {
  return <YStack gap="$sm">{mobileMoreItems.map(item => (
    <Link className="transaction-link" key={item.to} to={item.to} aria-label={item.label} style={{ textDecoration: 'none' }}>
      <XStack padding="$lg" gap="$md" alignItems="center" backgroundColor="$card" borderRadius="$lg" borderColor="$border" borderWidth={1}>
        <AppIcon name={item.icon} size={20} color={palette.primary} />
        <Text color="$text" flex={1} fontWeight="600">{item.label}</Text>
        <span className="ui-advance"><AppIcon name="chevron-forward" size={18} color={palette.muted} /></span>
      </XStack>
    </Link>
  ))}</YStack>
}

type SidebarProps = {
  collapsed: boolean
  onToggle: () => void
  name: string
  email?: string
}

export function Sidebar({ collapsed, onToggle, name, email }: SidebarProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const currentPath = location.pathname.replace(/\/$/, '') || '/'
  const navigation = useSelectionMotion(currentPath)
  const toggleLabel = collapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'

  function navigateTo(path: string) {
    if (path === currentPath) return
    navigate(path, path === moreItem.to ? { state: { openedFromNavigation: true } } : undefined)
  }

  return (
    <YStack
      className="app-sidebar"
      data-collapsed={collapsed}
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
      <XStack className="app-brand" alignItems="center" gap="$sm" paddingHorizontal="$md" height={88}>
        <img src="/icon-96.png?v=f1d91ff9" className="sidebar-detail" width={32} height={32} alt="" />
        <YStack className="sidebar-detail" flex={1} minWidth={0}>
          <Text fontSize={15} fontWeight="800" color="$text">
            Control de Gastos
          </Text>
          <AppVersion />
        </YStack>
        <button type="button" className="sidebar-toggle" aria-expanded={!collapsed}
          aria-label={toggleLabel} title={toggleLabel} onClick={onToggle}>
          <AppIcon name={collapsed ? 'sidebar-open' : 'sidebar-close'} size={20} color="currentColor" />
        </button>
      </XStack>

      {/* Navegación */}
      <XStack ref={navigation} className="primary-nav" gap="$xs" paddingHorizontal="$md" paddingBottom="$md" $gtSm={{ flexDirection: 'column', paddingBottom: 0 }}>
        {[...NAV_ITEMS, ...secondaryItems, moreItem].map((item) => {
          const active =
            item === moreItem ? location.pathname === '/mas' || mobileMoreItems.some(i => location.pathname.startsWith(i.to)) : item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)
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
              aria-label={item.label}
              {...(collapsed ? { title: item.label } : {})}>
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

      {/* Usuario y ajustes (solo desktop) */}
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
            className="sidebar-detail"
            width={34}
            height={34}
            borderRadius="$full"
            alignItems="center"
            justifyContent="center"
            backgroundColor="$primaryLight">
            <AppIcon name="person" size={17} color={palette.primary} />
          </YStack>
          <YStack className="sidebar-detail" flex={1} minWidth={0}>
            <Text fontSize={13} fontWeight="700" color="$text" numberOfLines={1}>
              {name}
            </Text>
            <Text fontSize={11} color="$tabIconDefault" numberOfLines={1}>
              {email}
            </Text>
          </YStack>
          <Link className="user-settings" to={settingsItem.to}
            aria-label={settingsItem.label} title={settingsItem.label}
            aria-current={location.pathname.startsWith(settingsItem.to) ? 'page' : undefined}>
            <AppIcon name={settingsItem.icon} size={18} color="currentColor" />
          </Link>
        </XStack>
      </YStack>
    </YStack>
  )
}
