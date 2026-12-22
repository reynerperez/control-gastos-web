import type { Category, PaymentMethod } from '@/types'

export type Catalog = {
  user: string
  household: string
  categories: Pick<Category, 'id' | 'name' | 'type' | 'requires_breakdown'>[]
  methods: Pick<PaymentMethod, 'id' | 'name'>[]
}
export const catalogKey = 'gastos.captura'
type Entry = {
  user: string
  id: string
  household: string
  amount: number
  type: string
  date: string
  method: string
  category: string | null
  description: string | null
  breakdown: boolean
}

function transaction<T>(action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('gastos-captura', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('datos')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('datos', 'readwrite')
      tx.onabort = () => reject(tx.error)
      const request = action(tx.objectStore('datos'))
      tx.oncomplete = () => resolve(request.result)
      db.close()
    }
  })
}

export const enqueue = (entry: Entry) => transaction(store => store.add(entry, entry.id))
export async function pending(user: string, household: string): Promise<Entry[]> {
  const rows = await transaction(store => store.getAll(IDBKeyRange.lowerBound('0')))
  return rows.filter(row => row.user === user && row.household === household)
}

// El worker solo recibe el token de acceso temporal, nunca el de renovación.
type Access = { user: string; token: string }
export const setAccess = (access: Access | null) =>
  transaction(store => store.put(access, '!access'))

export async function flush(user?: string, household?: string) {
  const access: Access | null = await transaction(store => store.get('!access'))
  if (!access || (user && access.user !== user)) return 0
  const rows: Entry[] = await transaction(store => store.getAll(IDBKeyRange.lowerBound('0')))
  let sent = 0
  for (const row of rows) {
    if (row.user !== access.user || (household && row.household !== household)) continue
    const current: Access | null = await transaction(store => store.get('!access'))
    if (current?.token !== access.token) break
    const response = await fetch(import.meta.env.VITE_SUPABASE_URL + '/rest/v1/rpc/save_operation', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        'Content-Type': 'application/json', Authorization: 'Bearer ' + access.token,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify({
        p_id: row.id, p_household: row.household, p_expected_version: null,
        p_data: {
          amount: row.amount, type: row.type, date: row.date,
          breakdown_status: row.breakdown ? 'pending' : 'not_required',
          details: [{ category_id: row.category, description: row.description, quantity: 1, unit_price: row.amount }],
        },
        p_payments: [{ payment_method_id: row.method, amount: row.amount, purchase_type: 'one_time' }],
      }),
    })
    if (response.status >= 500 || response.status === 429) throw new Error('Servidor no disponible')
    if (response.ok && await response.json() === row.id) {
      await transaction(store => store.delete(row.id))
      sent++
    }
  }
  return sent
}
