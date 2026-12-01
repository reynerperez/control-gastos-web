import { useMemo } from 'react'

import type { PaymentMethod, Transaction } from '@/types'
import type { HolidaySet } from '@/utils/bankingDates'
import { buildMovementEntries, type MovementEntry } from '@/utils/movementLedger'

// Resumen y Movimientos comparten el cálculo mientras sigan usando los mismos datos.
const ledgers = new WeakMap<Transaction[], {
  paymentMethods: PaymentMethod[]
  holidays: HolidaySet
  entries: MovementEntry[]
}>()

export function useMovementLedger(transactions: Transaction[], paymentMethods: PaymentMethod[], holidays: HolidaySet) {
  return useMemo(() => {
    const cached = ledgers.get(transactions)
    if (cached?.paymentMethods === paymentMethods && cached.holidays === holidays) return cached.entries

    const entries = buildMovementEntries({ transactions, paymentMethods, holidays, includeMsiPurchaseInfo: true })
    ledgers.set(transactions, { paymentMethods, holidays, entries })
    return entries
  }, [transactions, paymentMethods, holidays])
}
