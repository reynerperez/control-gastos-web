import { palette } from '@/constants/webTheme'
import { Activity, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useMatch, useNavigate } from 'react-router-dom'
import { Spinner, YStack } from 'tamagui'

import { AppShell, MoreScreen, ScreenScroll } from '@/components/layout/AppShell'
import { TransactionPeek } from '@/components/modals/TransactionPeek'
import type { TransactionLinkState } from '@/components/ui/TransactionLink'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { FiltersProvider } from '@/contexts/FiltersContext'
import { HolidaysProvider } from '@/contexts/HolidaysContext'
import { ModalsProvider, useModals } from '@/contexts/ModalsContext'
import { PeriodProvider } from '@/contexts/PeriodContext'
import { DataProvider } from '@/hooks/useData'
import CalendarScreen from '@/screens/CalendarScreen'
import BudgetsScreen from '@/screens/BudgetsScreen'
import CategoriesScreen from '@/screens/CategoriesScreen'
import CommitmentsScreen from '@/screens/CommitmentsScreen'
import DashboardScreen from '@/screens/DashboardScreen'
import DevToolsScreen from '@/screens/DevToolsScreen'
import LoginScreen from '@/screens/LoginScreen'
import PaymentMethodsScreen from '@/screens/PaymentMethodsScreen'
import SettingsScreen from '@/screens/SettingsScreen'
import SharedSpaceScreen from '@/screens/SharedSpaceScreen'
import SignupScreen from '@/screens/SignupScreen'
import TransactionDetailScreen from '@/screens/TransactionDetailScreen'
import TransactionsScreen from '@/screens/TransactionsScreen'
import ProposalScreen from '@/screens/ProposalScreen'
import { loginDestination } from '@/utils/movementLinks'
import { filterPreferences } from '@/utils/filterPreferences'

/**
 * App — providers + rutas (equivale a app/_layout.tsx + app/(tabs)/ del móvil).
 *
 * Mismo árbol de providers que la app móvil para poder compartir
 * contextos y la capa de datos sin cambios.
 */
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <HolidaysProvider>
          <DataProvider>
            <AccountProviders />
          </DataProvider>
        </HolidaysProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}

function AccountProviders() {
  const { user } = useAuth()
  const userId = user?.id
  const preferences = useMemo(() => userId ? filterPreferences(userId) : undefined, [userId])

  return (
    <PeriodProvider key={userId} persistence={preferences?.period}>
      <FiltersProvider persistence={preferences?.filters}>
        <ModalsProvider>
          <AppRoutes />
        </ModalsProvider>
      </FiltersProvider>
    </PeriodProvider>
  )
}

function AppRoutes() {
  const location = useLocation()
  const navigate = useNavigate()
  const match = useMatch('/movimientos/:id')
  const { session } = useAuth()
  const { close: closeModals } = useModals()
  const background = session && match
    ? (location.state as TransactionLinkState | null)?.transactionOrigin
    : undefined
  const peekId = background ? match?.params.id : undefined
  const activePeekEntry = useRef<string | undefined>(undefined)

  useLayoutEffect(() => {
    if (!peekId) return
    activePeekEntry.current = location.key
    return () => {
      activePeekEntry.current = undefined
      closeModals()
    }
  }, [peekId, location.key, closeModals])

  const closePeek = useCallback(() => {
    // Ignora cierres duplicados o guardados que resuelven tras volver atrás.
    if (activePeekEntry.current !== location.key) return
    activePeekEntry.current = undefined
    navigate(-1)
  }, [location.key, navigate])

  return (
    <>
      {/* Conserva el montaje, la búsqueda y el scroll de la pantalla de origen. */}
      <Routes location={background ?? location}>
        <Route path="/login" element={<PublicOnly><LoginScreen /></PublicOnly>} />
        <Route path="/registro" element={<PublicOnly><SignupScreen /></PublicOnly>} />
        <Route element={<ProtectedLayout />}>
          <Route index element={null} />
          <Route path="/movimientos" element={null} />
          <Route path="/movimientos/:id" element={<TransactionDetailScreen />} />
          <Route path="/propuestas/:id" element={<ProposalScreen />} />
          <Route path="/calendario" element={<CalendarScreen />} />
          <Route path="/mas" element={<MoreScreen />} />
          <Route path="/compromisos" element={<CommitmentsScreen />} />
          <Route path="/presupuestos" element={<BudgetsScreen />} />
          <Route path="/ajustes" element={<SettingsScreen />} />
          <Route path="/ajustes/categorias" element={<CategoriesScreen />} />
          <Route path="/ajustes/metodos-de-pago" element={<PaymentMethodsScreen />} />
          <Route path="/ajustes/espacio" element={<SharedSpaceScreen />} />
          <Route path="/ajustes/devtools" element={<DevToolsScreen />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <TransactionPeek id={peekId} onClose={closePeek} />
    </>
  )
}

function FullScreenLoader() {
  return (
    <YStack flex={1} height="100vh" alignItems="center" justifyContent="center" backgroundColor="$background">
      <Spinner size="large" color={palette.primary} />
    </YStack>
  )
}

/** Rutas privadas: exige sesión y monta el layout con navegación */
function ProtectedLayout() {
  const { session, loading } = useAuth()
  const { pathname, search } = useLocation()
  const [movementKey, setMovementKey] = useState(0)
  const isDashboard = pathname === '/'
  const isMovements = /^\/movimientos\/?$/i.test(pathname)

  if (loading) return <FullScreenLoader />
  if (!session) return <Navigate to="/login" state={{ movement: loginDestination(pathname + search) }} replace />

  return (
    <AppShell>
      {/* Preparamos las dos vistas principales en segundo plano y conservamos su estado al alternar. */}
      <Activity mode={isDashboard ? 'visible' : 'hidden'}>
        <ScreenScroll active={isDashboard}>
          <DashboardScreen />
        </ScreenScroll>
      </Activity>
      <Activity mode={isMovements ? 'visible' : 'hidden'}>
        <ScreenScroll key={movementKey} active={isMovements}>
          <TransactionsScreen />
        </ScreenScroll>
      </Activity>
      {!isDashboard && !isMovements ? <ScreenScroll>
        <Outlet context={{ resetMovements: () => setMovementKey(key => key + 1) }} />
      </ScreenScroll> : null}
    </AppShell>
  )
}

/** Login/registro: si ya hay sesión, entra directo a la app */
function PublicOnly({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation()
  const destination = loginDestination(state?.movement) ?? '/'

  useEffect(() => {
    if (!loading && session) {
      navigate(destination, { replace: true })
    }
  }, [loading, session, navigate, destination])

  if (loading) return <FullScreenLoader />
  return <>{children}</>
}
