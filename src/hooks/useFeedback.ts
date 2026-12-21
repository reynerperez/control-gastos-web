import { createContext, useContext } from 'react'

export const FeedbackContext = createContext<((message: string) => void) | null>(null)

export function useFeedback() {
  const notify = useContext(FeedbackContext)
  if (!notify) throw new Error('Falta el proveedor de confirmaciones.')
  return notify
}
