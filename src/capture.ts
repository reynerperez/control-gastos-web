import { catalogKey, enqueue, pending, type Catalog } from './hooks/captureQueue'
import { syncCapture, watchCaptureSession } from './hooks/captureSession'

const status = document.querySelector('output')!
const form = document.querySelector('form')!
const list = document.querySelector('section')!
const input = (id: string) => document.querySelector<HTMLInputElement>('#' + id)!
const kind = document.querySelector<HTMLSelectElement>('#kind')!
const method = document.querySelector<HTMLSelectElement>('#method')!
const category = document.querySelector<HTMLSelectElement>('#category')!
const amount = input('amount')
const concept = input('concept')
const date = input('date')
const authKey = 'sb-' + new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split('.')[0] + '-auth-token'

function readCatalog(): Catalog | null {
  const catalog = JSON.parse(localStorage.getItem(catalogKey) ?? 'null')
  const session = JSON.parse(localStorage.getItem(authKey) ?? 'null')
  return catalog && catalog.user === session?.user?.id ? catalog : null
}

function start(catalog: Catalog) {
  const { user, household, categories, methods } = catalog
  function checkAccount() {
    const current = readCatalog()
    if (current?.user === user && current.household === household) return true
    location.reload()
    return false
  }
  window.addEventListener('storage', checkAccount)
  window.addEventListener('pageshow', checkAccount)
  const now = new Date()
  date.value = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  method.replaceChildren(new Option('Selecciona un medio', ''), ...methods.map(m => new Option(m.name, m.id)))
  function options() {
    category.replaceChildren(new Option('Sin categoría', ''),
      ...categories.filter(c => c.type === kind.value).map(c => new Option(c.name, c.id)))
  }
  options()
  kind.onchange = options
  // El worker conserva la URL original al servir la pantalla sin conexión.
  const fallback = location.pathname !== '/captura.html'
  const fab = document.querySelector<HTMLButtonElement>('#fab')!
  const cancel = document.querySelector<HTMLButtonElement>('#cancel')!
  const hint = document.querySelector<HTMLElement>('#hint')!
  const title = document.querySelector('h1')!
  function showForm(open: boolean) {
    form.hidden = !open
    fab.hidden = hint.hidden = open
    cancel.hidden = !fallback
    title.textContent = open ? 'Captura rápida' : navigator.onLine ? 'Control de Gastos' : 'Sin conexión'
  }
  showForm(!fallback)
  status.value = fallback ? 'Captura disponible sin conexión.' : 'Puedes guardar sin conexión.'
  fab.onclick = () => {
    showForm(true)
    amount.focus()
  }
  cancel.onclick = () => {
    form.reset()
    options()
    showForm(false)
    fab.focus()
  }
  date.defaultValue = date.value
  function updateConnection() {
    if (form.hidden) showForm(false)
    hint.textContent = navigator.onLine
      ? 'Pulsa + para registrar un movimiento o vuelve a abrir la aplicación.'
      : 'Pulsa + para registrar un movimiento. Se enviará cuando recuperes la conexión.'
  }
  updateConnection()
  window.addEventListener('online', updateConnection)
  window.addEventListener('offline', updateConnection)
  let syncing = false
  let requested = false
  async function update() {
    if (syncing) {
      requested = true
      return
    }
    if (!checkAccount()) return
    syncing = true
    try {
      const rows = await pending(user, household)
      if (!rows.length) {
        if (list.childElementCount) status.value = 'Movimientos sincronizados.'
        list.replaceChildren()
        return
      }
      await syncCapture(user, household).catch(() => 0)
      const remaining = await pending(user, household)
      list.replaceChildren()
      if (!remaining.length) status.value = 'Movimientos sincronizados.'
      else {
        status.value = navigator.onLine ? 'Hay movimientos pendientes. Revisa tu sesión o reintenta.' : 'Sin conexión. Guardado en este dispositivo.'
        for (const row of remaining) {
          const line = document.createElement('p')
          line.textContent = [row.date, row.type === 'expense' ? 'Gasto' : 'Ingreso', '$' + row.amount.toFixed(2), row.description].filter(Boolean).join(' · ')
          list.append(line)
        }
        const retry = document.createElement('button')
        retry.textContent = 'Reintentar envío'
        retry.onclick = update
        list.append(retry)
      }
    } catch {
      status.value = 'No se pudieron consultar los pendientes del dispositivo.'
    } finally {
      syncing = false
      if (requested) {
        requested = false
        void update()
      }
    }
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const value = Number(amount.value.replace(',', '.'))
    if (!(value > 0)) {
      status.value = 'Escribe un monto mayor que cero.'
      return
    }
    if (!checkAccount()) return
    const button = form.querySelector('button')!
    button.disabled = true
    try {
      await enqueue({
        user, household, id: crypto.randomUUID(), amount: value, type: kind.value, date: date.value,
        method: method.value, category: category.value || null, description: concept.value.trim() || null,
        breakdown: !!categories.find(c => c.id === category.value)?.requires_breakdown,
      })
      amount.value = concept.value = ''
      if (fallback) {
        showForm(false)
        fab.focus()
      }
      status.value = 'Guardado en este dispositivo. Pendiente de envío.'
      if ('serviceWorker' in navigator) {
        void navigator.serviceWorker.ready.then(reg => {
          const worker = reg as ServiceWorkerRegistration & { sync?: { register(name: string): Promise<void> } }
          return worker.sync?.register('capturas')
        }).catch(() => {})
      }
      void update()
    } catch {
      status.value = 'No se guardó. Revisa el almacenamiento del dispositivo.'
    } finally {
      button.disabled = false
    }
  }
  window.addEventListener('online', update)
  window.addEventListener('focus', update)
  setInterval(update, 30000)
  void update()
}

try {
  watchCaptureSession()
  const catalog = readCatalog()
  if (catalog) start(catalog)
  else status.value = 'Abre la app con internet e inicia sesión para preparar tus medios de pago.'
} catch {
  status.value = 'No se pudo abrir el almacenamiento local.'
}
