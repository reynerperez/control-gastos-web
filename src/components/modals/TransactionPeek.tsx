import { useEffect, useState } from 'react'

import { TransactionDetailContent } from '@/components/transaction/TransactionDetailContent'
import { useData } from '@/hooks/useData'

/** Mantiene el último detalle montado mientras se anima el cierre del panel. */
export function TransactionPeek({ id, onClose }: { id?: string; onClose: () => void }) {
  const { transactions, loading } = useData()
  const [displayedId, setDisplayedId] = useState<string | undefined>()

  if (id && id !== displayedId) setDisplayedId(id)

  const transactionId = id ?? displayedId
  const exists = Boolean(id) && transactions.some((item) => item.id === id)

  // Si el movimiento se elimina, volvemos a la pantalla anterior.
  useEffect(() => {
    if (id && !loading && !exists) onClose()
  }, [id, loading, exists, onClose])

  if (!transactionId) return null

  return (
    <TransactionDetailContent
      transactionId={transactionId}
      variant="peek"
      open={Boolean(id)}
      onClose={onClose}
    />
  )
}
