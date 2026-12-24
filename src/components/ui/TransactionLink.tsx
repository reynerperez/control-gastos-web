import { movementPath } from '@/utils/movementLinks'
import type { CSSProperties, ReactNode } from 'react'
import { Link, useLocation, type Location } from 'react-router-dom'

const linkStyle: CSSProperties = {
  display: 'block',
  color: 'inherit',
  textDecoration: 'none',
}

type Props = {
  transactionId: string
  children: ReactNode
  ariaLabel?: string
  /** Ajustes de presentación (p. ej. inline-flex para un enlace dentro de una fila) */
  style?: CSSProperties
}

export type TransactionLinkState = { transactionOrigin: Location }

/** En esta pestaña la ruta conserva la pantalla desde la que se abrió el detalle. */
export function TransactionLink({ transactionId, children, ariaLabel, style }: Props) {
  const location = useLocation()
  const state: TransactionLinkState = { transactionOrigin: location }

  return (
    <Link
      className="transaction-link"
      to={movementPath(transactionId)}
      state={state}
      aria-label={ariaLabel}
      style={{ ...linkStyle, ...style }}>
      {children}
    </Link>
  )
}
