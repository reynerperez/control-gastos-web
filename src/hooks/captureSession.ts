import { supabase } from '@/utils/supabase'
import { catalogKey, flush, setAccess } from './captureQueue'

export function watchCaptureSession() {
  return supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      try { localStorage.removeItem(catalogKey) } catch { /* Almacenamiento bloqueado */ }
    }
    if (session || event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') {
      void setAccess(session ? { user: session.user.id, token: session.access_token } : null).catch(() => {})
    }
  }).data.subscription
}

export async function syncCapture(user: string, household: string) {
  if (!navigator.onLine) return 0
  const { data: { session } } = await supabase.auth.getSession()
  if (!session || session.user.id !== user) return 0
  await setAccess({ user, token: session.access_token })
  return flush(user, household)
}
