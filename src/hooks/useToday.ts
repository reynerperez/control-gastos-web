import { useEffect, useState } from 'react'
import { startOfDay } from '@/utils/bankingDates'

/** Mantiene los vencimientos al día aunque la pestaña pase la noche abierta. */
export function useToday() {
  const [today, setToday] = useState(() => startOfDay(new Date()))

  useEffect(() => {
    const tomorrow = new Date(today)
    tomorrow.setDate(tomorrow.getDate() + 1)
    const timer = window.setTimeout(() => setToday(startOfDay(new Date())), tomorrow.getTime() - Date.now())
    return () => window.clearTimeout(timer)
  }, [today])

  return today
}
