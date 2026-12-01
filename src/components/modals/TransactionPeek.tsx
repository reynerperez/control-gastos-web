import { useEffect, useState } from 'react'
import { useNavigationType } from 'react-router-dom'

import { TransactionDetailContent } from '@/components/transaction/TransactionDetailContent'
import { useData } from '@/hooks/useData'
import { useMobileSheet } from '@/hooks/useMobileSheet'

/** Mantiene el último detalle montado mientras se anima el cierre del panel. */
export function TransactionPeek({ id, onClose }: { id?: string; onClose: () => void }) {
  const { transactions, loading } = useData()
  const navigationType = useNavigationType()
  const mobile = useMobileSheet()
  const [previousId, setPreviousId] = useState(id)
  const [displayedId, setDisplayedId] = useState(id)
  const [requestedClose, setRequestedClose] = useState(false)

  if (id !== previousId) {
    setPreviousId(id)
    if (id) {
      setDisplayedId(id)
      setRequestedClose(false)
    } else if (mobile && navigationType === 'POP' && !requestedClose) {
      // El gesto de Atrás ya anima la salida en Safari.
      setDisplayedId(undefined)
    }
  }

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
      onClose={() => {
        setRequestedClose(true)
        onClose()
      }}
    />
  )
}
