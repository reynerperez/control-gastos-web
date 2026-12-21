import { FeedbackContext } from '@/hooks/useFeedback'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AppIcon } from './Icon'

type Notice = { id: number; message: string }

/** Una única región de anuncios. Un segundo guardado sustituye al anterior y renueva el plazo. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null)
  const notify = useCallback((message: string) => {
    setNotice(previous => ({ id: (previous?.id ?? 0) + 1, message }))
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  return (
    <FeedbackContext.Provider value={notify}>
      {children}
      <div className="ui-notice" role="status" aria-atomic="true">
        {notice && <div key={notice.id}>
          <AppIcon name="checkmark-circle" size={22} color="currentColor" />
          {notice.message}
        </div>}
      </div>
    </FeedbackContext.Provider>
  )
}
