/**
 * scripts/smoke.mjs — prueba de humo de la interfaz en un navegador real.
 *
 * Verifica, contra el dev server (`npm run dev`), que:
 *   • la pantalla de login renderiza y el login fallido muestra el error del servidor
 *   • el shell autenticado (sidebar, cabecera, usuario) se monta
 *   • Resumen, Movimientos, Presupuestos y Ajustes renderizan
 *   • se abren los modales (alta de movimiento, filtros, categoría, método de pago)
 *   • el layout no desborda horizontalmente en viewport de teléfono
 *
 * Para probar las pantallas privadas inyecta una SESIÓN SIMULADA en localStorage
 * (token falso): sirve para verificar render/layout, no los datos — las peticiones
 * a Supabase fallarán a propósito. Un login real (primer bloque) sí va contra
 * Supabase, con credenciales inválidas, para comprobar la red y la traducción de errores.
 *
 * Uso:
 *   npm run dev          # en otra terminal
 *   npm run smoke
 *
 * Requiere Chrome (CHROME_BIN si no está en la ruta por defecto de macOS).
 */
import { smokeProposals } from './smokeProposals.mjs'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const CDP_PORT = Number(process.env.CDP_PORT ?? 9333)
const CHROME_BIN =
  process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// ── helpers ──────────────────────────────────────────────────────
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok) })
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || !detail ? '' : ` → ${detail}`}`)
}

const projectRef = (() => {
  // El smoke test corre contra `npm run dev`, así que usa el env de desarrollo
  // con la misma prioridad de archivos locales que Vite.
  for (const file of ['../.env.development.local', '../.env.local', '../.env.development', '../.env']) {
    try {
      const env = readFileSync(new URL(file, import.meta.url), 'utf8')
      const url = env.match(/^VITE_SUPABASE_URL=(.+)$/m)?.[1]?.trim() ?? ''
      if (url) return new URL(url).hostname.split('.')[0]
    } catch {
      // sigue con el siguiente candidato
    }
  }
  return ''
})()

const b64url = (value) =>
  Buffer.from(JSON.stringify(value)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const now = Math.floor(Date.now() / 1000)
const userId = '11111111-2222-3333-4444-555555555555'
const fakeSession = {
  access_token: [
    b64url({ alg: 'HS256', typ: 'JWT' }),
    b64url({ sub: userId, aud: 'authenticated', role: 'authenticated', email: 'smoke@test.local', iat: now, exp: now + 3600 }),
    'c2lnbmF0dXJl',
  ].join('.'),
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: now + 3600,
  refresh_token: 'fake-refresh-token',
  user: {
    id: userId,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'smoke@test.local',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { full_name: 'Usuario de Prueba' },
    identities: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    is_anonymous: false,
  },
}

// ── arranque de Chrome con CDP ───────────────────────────────────
if (!existsSync(CHROME_BIN)) {
  console.error(`No se encontró Chrome en ${CHROME_BIN}. Define CHROME_BIN.`)
  process.exit(2)
}

try {
  const response = await fetch(`${BASE}/`)
  if (!response.ok) throw new Error(String(response.status))
} catch (error) {
  console.error(`El dev server no responde en ${BASE}. Ejecuta «npm run dev» primero. (${error.message})`)
  process.exit(2)
}

const buildInfo = await (await fetch(`${BASE}/version.json`)).json()
const expectedVersion = `v${buildInfo.version} · ${buildInfo.shortId}`

const profileDir = mkdtempSync(join(tmpdir(), 'cg-smoke-'))
const chrome = spawn(
  CHROME_BIN,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ],
  { stdio: 'ignore' }
)

const cleanup = () => {
  chrome.kill('SIGKILL')
  // Chrome puede seguir escribiendo en el perfil; el borrado es best-effort
  try {
    rmSync(profileDir, { recursive: true, force: true })
  } catch {
    /* ignora ENOTEMPTY / EBUSY al cerrar */
  }
}

const waitForChrome = async () => {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const targets = await (await fetch(`http://localhost:${CDP_PORT}/json/list`)).json()
      const page = targets.find((target) => target.type === 'page')
      if (page) return page
    } catch {
      /* Chrome aún no escucha */
    }
    await sleep(250)
  }
  throw new Error('Chrome no expuso el puerto de depuración')
}

const page = await waitForChrome()
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.onopen = resolve
  ws.onerror = reject
})

let nextId = 1
const pending = new Map()
const consoleMessages = []
const pageErrors = []

ws.onmessage = (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) {
      reject(new Error(JSON.stringify(message.error)))
    } else {
      resolve(message.result)
    }
    return
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleMessages.push(message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '))
  }
  if (message.method === 'Runtime.exceptionThrown') {
    pageErrors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
  }
}

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'eval error')
  return result.result.value
}

const waitFor = async (description, expression, timeoutMs = 20000) => {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      if (await evaluate(expression)) return true
    } catch {
      /* la página puede estar navegando */
    }
    await sleep(250)
  }
  throw new Error(`Timeout esperando: ${description}`)
}

const visibleText = () => evaluate('document.body.innerText')
const hasText = async (...needles) => {
  const body = (await evaluate('document.body.innerText')).toLowerCase()
  return needles.every((needle) => body.includes(needle.toLowerCase()))
}

/** Click real con eventos de ratón (Tamagui escucha eventos de puntero) */
const clickElement = async (finderExpression, modifiers = 0) => {
  const box = await evaluate(`(() => {
    const el = ${finderExpression}
    if (!el) return null
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  if (!box) return false
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1, modifiers })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1, modifiers })
  await sleep(150)
  return true
}

const byAriaLabel = (label) =>
  `[...document.querySelectorAll('[aria-label]')].find((n) => n.getAttribute('aria-label') === ${JSON.stringify(label)} && n.getClientRects().length)`

const escapeKey = () =>
  evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)

try {
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  // ── 1. Login ───────────────────────────────────────────────────
  await send('Page.navigate', { url: `${BASE}/login` })
  await sleep(800)
  await evaluate('localStorage.clear()')
  await send('Page.navigate', { url: `${BASE}/login` })
  await waitFor('pantalla de login', `document.body.innerText.includes('Bienvenido de nuevo')`)

  await waitFor('icono de acceso', `document.querySelector('.auth-layout img')?.naturalWidth === 192`)
  check('Iconos: favicon, Apple e instalación web', await evaluate(`(async () => {
    const links = [...document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]')]
    const manifest = await (await fetch(document.querySelector('link[rel="manifest"]').href)).json()
    const icons = [...links.map(link => ({ src: link.href, sizes: link.sizes.value })), ...manifest.icons]
    const valid = await Promise.all(icons.map(async ({ src, sizes }) => {
      const image = new Image()
      image.src = src
      await image.decode()
      return sizes.split(' ').includes(image.naturalWidth + 'x' + image.naturalHeight)
    }))
    return valid.every(Boolean) && links.some(link => link.rel === 'apple-touch-icon') &&
      links.some(link => link.rel === 'icon') && manifest.icons.some(icon => icon.purpose === 'maskable')
  })()`))
  const loginText = await visibleText()
  check('Login: título y enlaces', loginText.includes('Bienvenido de nuevo') && loginText.includes('Regístrate'))
  check(
    'Login: campos de acceso',
    await evaluate(`!!document.querySelector('input[placeholder="Correo electrónico"]') && !!document.querySelector('input[type="password"]')`)
  )
  check('Login: formulario nativo con submit', await evaluate(`!!document.querySelector('form button[type="submit"]')`))

  // Login real contra Supabase con credenciales inválidas
  await clickElement(`document.querySelector('input[placeholder="Correo electrónico"]')`)
  await send('Input.insertText', { text: 'smoke-test@example.com' })
  await clickElement(`document.querySelector('input[type="password"]')`)
  await send('Input.insertText', { text: 'contrasena-invalida-123' })
  await clickElement(byAriaLabel('Iniciar sesión'))
  const rejected = await waitFor(
    'error de credenciales',
    `document.body.innerText.includes('incorrectos') || document.body.innerText.includes('válido') || document.body.innerText.includes('Error')`
  )
    .then(() => true)
    .catch(() => false)
  check('Login: error del servidor mostrado', rejected)

  // ── 2. Sesión simulada + shell ─────────────────────────────────
  // Rechazar las consultas privadas del token falso sin depender de la latencia de red.
  // Los escenarios con datos instalan sus propias respuestas sobre este manejador.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const fetch = window.fetch.bind(window)
      window.fetch = (input, options) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href)
        if (url.pathname.startsWith('/rest/v1/')) {
          return Promise.resolve(Response.json({ message: '401: sesión simulada' }, { status: 401 }))
        }
        return fetch(input, options)
      }
    })()`,
  })
  await evaluate(
    `localStorage.setItem(${JSON.stringify(`sb-${projectRef}-auth-token`)}, ${JSON.stringify(JSON.stringify(fakeSession))})`
  )
  await smokeProposals({ BASE, send, evaluate, byAriaLabel, clickElement, waitFor, check, userId })
  await send('Page.navigate', { url: `${BASE}/` })
  await waitFor('shell autenticado', `document.body.innerText.includes('Balance del mes')`)

  await waitFor('icono de la barra lateral', `document.querySelector('.app-brand img')?.naturalWidth === 96`)
  const shellText = await visibleText()
  check('Shell: navegación y usuario', ['Resumen', 'Movimientos', 'Presupuestos', 'Usuario de Prueba'].every((t) => shellText.includes(t)))
  check('Shell: Ajustes junto al perfil y sin cierre de sesión en la barra', await evaluate(`
    !!document.querySelector('.app-user a[aria-label="Ajustes"]')?.offsetWidth &&
    !document.querySelector('.primary-nav [aria-label="Ajustes"], .app-sidebar [aria-label="Cerrar sesión"]')
  `))
  check('Resumen: iconos circulares de ingresos y gastos', await evaluate(`(() => {
    const icons = document.querySelectorAll('.balance-summary [data-metric] i')
    return icons.length === 2 && [...icons].every(icon => getComputedStyle(icon).borderRadius === '50%' &&
      icon.offsetWidth === icon.offsetHeight && !!icon.querySelector('svg'))
  })()`))
  check('Shell: versión de la compilación cargada', await evaluate(`document.querySelector('[data-app-version]')?.textContent === ${JSON.stringify(expectedVersion)}`))
  check('Resumen: balance, ingresos y gastos', await hasText('Balance del mes', 'Ingresos', 'Gastos', 'Gastos por categoría'))
  check(
    'Resumen: sidebar de escritorio',
    await evaluate(`(() => {
      const el = [...document.querySelectorAll('div')].find((n) => n.innerText?.trim().startsWith('Control de Gastos'))
      return !!el && el.getBoundingClientRect().width > 180
    })()`)
  )
  await clickElement(byAriaLabel('Contraer barra lateral'))
  await waitFor('barra compacta', `document.querySelector('.app-sidebar').offsetWidth < 100 && getComputedStyle(document.querySelector('.primary-nav .is_Text')).visibility === 'hidden'`)
  check('Barra compacta: selección, etiquetas y ajustes', await evaluate(`(() => {
    const current = document.querySelector('.primary-nav [aria-current="page"]')
    return current.title === 'Resumen' && !current.innerText.trim() && !document.querySelector('.sidebar-toggle').textContent.trim() &&
      !!document.querySelector('.app-user a[aria-label="Ajustes"]').offsetWidth
  })()`))
  await clickElement(byAriaLabel('Expandir barra lateral'))
  await waitFor('barra expandida', `document.querySelector('.app-sidebar').offsetWidth > 180`)
  await waitFor(
    'botón nuevo movimiento listo',
    `[...document.querySelectorAll('[aria-label]')].some((el) => el.getAttribute('aria-label') === '+ Nuevo movimiento' && el.getAttribute('aria-disabled') !== 'true')`
  )

  // ── 3. Movimientos ─────────────────────────────────────────────
  check('Navegación: clic en Movimientos', await clickElement(byAriaLabel('Movimientos')))
  await waitFor('pantalla de movimientos', `!!document.querySelector('input[placeholder^="Buscar por comercio"]')`)
  check(
    'Movimientos: buscador y botón de filtros',
    await evaluate(`!!document.querySelector('input[placeholder^="Buscar por comercio"]') && !!document.querySelector('[aria-label="Filtros"]')`)
  )

  // ── 4. Modal de alta ───────────────────────────────────────────
  check('Modal alta: se abre', await clickElement(byAriaLabel('+ Nuevo movimiento')))
  await waitFor('modal de alta', `document.body.innerText.toLowerCase().includes('método de pago')`)
  check('Modal alta: campos del formulario', await hasText('Gasto', 'Ingreso', 'Categoría', 'Comercio', 'Concepto', 'Fecha', 'Nota (opcional)'))
  check('Modal alta: es un diálogo accesible', await evaluate(`!!document.querySelector('[role="dialog"]')`))
  check(
    'Modal alta: guardar deshabilitado sin datos',
    await evaluate(`[...document.querySelectorAll('[role="button"]')].some((el) => el.getAttribute('aria-label') === 'Agregar movimiento' && el.getAttribute('aria-disabled') === 'true')`)
  )

  check('Modal alta: Gasto e Ingreso siguen la curva del selector', await evaluate(`(() => {
    const group = document.querySelector('[role="radiogroup"][aria-label="Tipo de movimiento"]')
    if (!group) return false
    const outer = getComputedStyle(group)
    const inset = parseFloat(outer.paddingTop) + parseFloat(outer.borderTopWidth)
    const options = group.querySelectorAll('[role="radio"]')
    return options.length === 2 && [...options].every(option =>
      parseFloat(getComputedStyle(option).borderRadius) + inset === parseFloat(outer.borderRadius))
  })()`))
  check('Modal alta: dictar anuncia un diálogo y no es un botón de envío', await evaluate(`!!document.querySelector(
    'button[type="button"][aria-label="Dictar movimiento"][aria-haspopup="dialog"]'
  )`))

  // Combobox de categoría: popover con búsqueda, sin cerrar el modal
  check('Modal alta: abre el combobox de categoría', await clickElement(byAriaLabel('Categoría')))
  await waitFor('combobox abierto', `!!document.querySelector('[role="listbox"]')`)
  check(
    'Modal alta: el combobox no cierra el modal',
    await evaluate(`!!document.querySelector('[role="dialog"]') && !!document.querySelector('input[aria-label^="Buscar"]')`)
  )
  // Escape debe cerrar el combobox (no el modal)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await sleep(400)
  check(
    'Modal alta: Escape cierra el combobox, no el modal',
    await evaluate(`!document.querySelector('[role="listbox"]') && !!document.querySelector('[role="dialog"]')`)
  )

  // Campo de fecha consistente: escribir en DD/MM/AAAA y sincronizar ISO
  await clickElement(`document.querySelector('input[aria-label="Fecha"]')`)
  await evaluate(`document.querySelector('input[aria-label="Fecha"]').select()`)
  await send('Input.insertText', { text: '25/12/2026' })
  await sleep(350)
  check(
    'Modal alta: fecha escrita en DD/MM/AAAA',
    await evaluate(`document.querySelector('input[aria-label="Fecha"]').value === '25/12/2026'`)
  )
  check(
    'Modal alta: fecha sincronizada a ISO',
    await evaluate(`document.querySelector('input[type="date"]').value === '2026-12-25'`)
  )
  check(
    'Modal alta: botón de calendario disponible',
    await evaluate(`!!document.querySelector('[aria-label="Abrir calendario de Fecha"]')`)
  )

  await escapeKey()
  await sleep(400)
  check('Modal alta: cierra con Escape', await evaluate(`!document.querySelector('[role="dialog"]')`))

  // ── 5. Filtros ─────────────────────────────────────────────────
  check('Filtros: se abre el panel', await clickElement(byAriaLabel('Filtros')))
  await waitFor('panel de filtros', `document.body.innerText.includes('Los cambios se aplican al instante')`)
  check('Filtros: opciones de tipo, estado, pago y categorías', await hasText('Tipo', 'Gastos', 'Ingresos', 'Estado', 'Método de pago', 'Categorías'))
  await escapeKey()
  await sleep(400)

  // ── 6. Presupuestos ────────────────────────────────────────────
  await send('Page.navigate', { url: `${BASE}/presupuestos` })
  await waitFor('pantalla de presupuestos', `document.body.innerText.includes('Presupuestado')`)
  check('Presupuestos: totales del mes', await hasText('Presupuestado', 'Gastado'))

  // ── 7. Ajustes ─────────────────────────────────────────────────
  check('Ajustes: abre desde el perfil', await clickElement(byAriaLabel('Ajustes')))
  await waitFor('pantalla de ajustes', `document.body.innerText.includes('Configuración')`)
  check('Ajustes: perfil y accesos a secciones', await hasText('smoke@test.local', 'Cerrar sesión', 'Categorías', 'Métodos de pago', 'Espacio compartido', 'DevTools'))
  check('Ajustes: preferencias de notificaciones', await hasText('Notificaciones', 'En este dispositivo', 'Recordatorios de corte y pago', 'Cambio de tarjeta recomendada'))
  check('Ajustes: preferencias deshabilitadas con notificaciones apagadas', await evaluate(`(() => {
    const control = (label) => document.querySelector('[role="switch"][aria-label="' + label + '"]')
    const master = control('Notificaciones en este dispositivo')
    return master?.getAttribute('aria-checked') === 'false' &&
      ['Recordatorios de corte y pago', 'Cambio de tarjeta recomendada'].every((label) => {
        const preference = control(label)
        return preference?.disabled || preference?.getAttribute('aria-disabled') === 'true'
      })
  })()`))


  check(
    'Versión: etiquetas consistentes en título y Ajustes',
    await evaluate(`(() => { const labels = [...document.querySelectorAll('[data-app-version]')]; return labels.length === 2 && labels.every(label => label.textContent === ${JSON.stringify(expectedVersion)}); })()`)
  )
  check('Versión: detalles de compilación disponibles', await hasText('Acerca de la app', 'Compilación', 'Generada', 'Entorno', 'Commit', buildInfo.shortId))

  // DevTools: playground de notificaciones web push
  check('Ajustes: abre DevTools', await clickElement(byAriaLabel('DevTools')))
  await waitFor(
    'pantalla de DevTools',
    `location.pathname === '/ajustes/devtools' && document.body.innerText.includes('Registro de eventos')`
  )
  check(
    'DevTools: estado, composición y entrega',
    await hasText(
      'Estado del entorno',
      'Contexto seguro',
      'Composición',
      'Presets',
      'Entrega',
      'Suscripción push',
      'Registro de eventos',
      'Enviar prueba a mi espacio'
    )
  )
  check(
    'DevTools: todos los parámetros de NotificationOptions',
    await hasText(
      'Título',
      'Cuerpo',
      'Icono',
      'Badge',
      'Imagen',
      'Dirección',
      'Idioma',
      'Tag',
      'Timestamp',
      'Renotify',
      'Require interaction',
      'Silenciosa',
      'Vibración',
      'Acciones',
      'Datos (data)'
    )
  )
  check(
    'DevTools: vista previa del payload',
    await evaluate(`document.body.innerText.includes('"title"') && document.body.innerText.includes('showNotification(title, options)')`)
  )

  // Espacio compartido (con sesión simulada no hay hogar: muestra el aviso)
  await send('Page.navigate', { url: `${BASE}/ajustes` })
  await waitFor('pantalla de ajustes', `document.body.innerText.includes('Configuración')`)
  check('Ajustes: abre Espacio compartido', await clickElement(byAriaLabel('Espacio compartido')))
  await waitFor('pantalla de espacio compartido', `document.body.innerText.includes('Espacio compartido')`)
  await waitFor('estado del hogar cargado', `document.body.innerText.includes('No encontramos tu espacio compartido')`)
  check(
    'Espacio compartido: explica el estado sin hogar',
    await hasText('No encontramos tu espacio compartido')
  )

  // Métodos de pago (página propia)
  await send('Page.navigate', { url: `${BASE}/ajustes` })
  await waitFor('pantalla de ajustes', `document.body.innerText.includes('Configuración')`)
  check('Ajustes: navega a Métodos de pago', await clickElement(byAriaLabel('Métodos de pago')))
  await waitFor('pantalla de métodos de pago', `document.body.innerText.includes('Agregar')`)
  check('Métodos de pago: abre modal', await clickElement(byAriaLabel('Agregar método de pago')))
  await waitFor('modal de método de pago', `document.body.innerText.toLowerCase().includes('día de corte') || document.body.innerText.toLowerCase().includes('nombre')`)
  check('Modal pago: tipos y nombre', await hasText('Nombre', 'Efectivo', 'Débito', 'Crédito', 'Departamental'))

  const lastFourInput = `document.querySelector('input[aria-label="Últimos cuatro dígitos de la tarjeta"]')`
  check('Modal pago: efectivo no muestra la terminación', await evaluate(`!${lastFourInput}`))
  check('Modal pago: elige Débito', await clickElement(byAriaLabel('Tipo Débito')))
  await waitFor('campo de terminación', `!!${lastFourInput}`)
  await clickElement(`document.querySelector('input[aria-label="Nombre del método de pago"]')`)
  await send('Input.insertText', { text: 'Tarjeta de prueba' })
  await clickElement(lastFourInput)
  await send('Input.insertText', { text: '004' })
  await clickElement(byAriaLabel('Guardar'))
  await waitFor('terminación inválida', `document.body.innerText.includes('debe tener exactamente cuatro dígitos')`)
  check('Modal pago: rechaza una terminación incompleta', await hasText('La terminación de la tarjeta debe tener exactamente cuatro dígitos.'))
  await clickElement(lastFourInput)
  await send('Input.insertText', { text: '2' })
  check('Modal pago: conserva los ceros iniciales', await evaluate(`${lastFourInput}.value === '0042'`))

  // Crédito con día fijo de pago
  check('Modal pago: elige Crédito', await clickElement(byAriaLabel('Tipo Crédito')))
  await waitFor('campos de crédito', `document.body.innerText.toLowerCase().includes('fecha de pago')`)
  check(
    'Modal pago: opciones de fecha de pago',
    await hasText('Día de corte', 'Fecha de pago', 'Días de gracia', 'Día fijo del mes')
  )
  await clickElement(`document.querySelector('input[aria-label="Día de corte"]')`)
  await send('Input.insertText', { text: '9' })
  check('Modal pago: elige día fijo', await clickElement(byAriaLabel('Día fijo del mes')))
  await waitFor('campo de día de pago', `!!document.querySelector('input[aria-label="Día de pago fijo"]')`)
  await clickElement(`document.querySelector('input[aria-label="Día de pago fijo"]')`)
  await send('Input.insertText', { text: '9' })
  await sleep(350)
  check(
    'Modal pago: vista previa de día fijo',
    await hasText('Se paga el día 9 de cada mes', 'fecha exacta')
  )

  check('Modal pago: elige Departamental', await clickElement(byAriaLabel('Tipo Departamental')))
  await sleep(250)
  check(
    'Modal pago: departamental conserva corte y día fijo',
    await evaluate(`document.querySelector('input[aria-label="Día de corte"]').value === '9' && document.querySelector('input[aria-label="Día de pago fijo"]').value === '9'`)
  )
  check('Modal pago: departamental explica su exclusión', await hasText('no participa en las recomendaciones'))
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await sleep(250)
  check(
    'Modal pago: tipos sin desbordamiento en móvil',
    await evaluate(`Array.from(document.querySelectorAll('[aria-label^="Tipo "]')).filter(el => el.getAttribute('aria-label') !== 'Tipo de días').every(el => { const rect = el.getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1 })`)
  )
  await send('Emulation.clearDeviceMetricsOverride')

  await escapeKey()
  await sleep(400)

  // Categorías (página propia)
  await send('Page.navigate', { url: `${BASE}/ajustes/categorias` })
  await waitFor('pantalla de categorías', `!!document.querySelector('[role="group"][aria-label="Otras"]')`)
  check('Categorías: Otras pertenece solo a Gastos y carece de botón Editar', await evaluate(`(() => {
    const other = document.querySelector('[aria-label="Categorías de gastos"] [role="group"][aria-label="Otras"]')
    const income = document.querySelector('[aria-label="Categorías de ingresos"]')
    return !!other?.lastElementChild.querySelector('[aria-label="Añadir categoría de gastos a Otras"]') &&
      !other.querySelector('[aria-label="Editar grupo Otras"]') &&
      !!income?.querySelector('[aria-label="Añadir categoría de ingresos"]') && !income.querySelector('[role="group"]')
  })()`))
  check('Categorías: abre modal', await clickElement(byAriaLabel('Añadir categoría de gastos a Otras')))
  await waitFor('modal de categoría', `document.body.innerText.toLowerCase().includes('ícono')`)
  check('Modal categoría: nombre, color, ícono y desglose', await hasText('Nombre', 'Color', 'Ícono', 'Requiere desglose'))
  await escapeKey()
  await sleep(400)

  await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 480, deviceScaleFactor: 2, mobile: true })
  const addCategory = byAriaLabel('Añadir categoría de gastos a Otras')
  await evaluate(`(${addCategory}).scrollIntoView({ block: 'center' })`)
  await clickElement(addCategory)
  await send('Page.bringToFront')
  const categoryPanel = `document.querySelector('.modal-panel[aria-label="Nueva categoría"]')`
  await waitFor('hoja de categoría abierta', `!!(${categoryPanel})`)
  await evaluate(`Promise.all((${categoryPanel}).getAnimations().map(animation => animation.finished))`)
  check('Categorías: la hoja se abre sin enfocar el panel ni un campo', await evaluate(`
    !(${categoryPanel}).contains(document.activeElement)
  `))
  const categorySheetBounds = await evaluate(`(() => {
    const panel = ${categoryPanel}
    const body = panel.querySelector('.modal-body').getBoundingClientRect()
    return { x: body.left + body.width / 2, y: body.bottom - 30, top: panel.getBoundingClientRect().top,
      footer: panel.querySelector('.modal-footer').getBoundingClientRect().top }
  })()`)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: categorySheetBounds.x, y: categorySheetBounds.y }] })
  for (const distance of [25, 55, 95, 135]) {
    await send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: categorySheetBounds.x, y: categorySheetBounds.y - distance }],
    })
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await waitFor('desplazamiento del cuerpo de la categoría', `(${categoryPanel}).querySelector('.modal-body').scrollTop > 0`)
  check('Categorías en móvil: solo se desplaza el cuerpo y Guardar queda visible', await evaluate(`(() => {
    const panel = ${categoryPanel}
    const footer = panel.querySelector('.modal-footer').getBoundingClientRect()
    return !!panel.closest('#sheet-root') && panel.scrollTop === 0 &&
      panel.getBoundingClientRect().top >= 0 && footer.bottom <= innerHeight + 1 &&
      Math.abs(panel.getBoundingClientRect().top - ${categorySheetBounds.top}) < 1 &&
      Math.abs(footer.top - ${categorySheetBounds.footer}) < 1
  })()`))
  await escapeKey()
  await waitFor('cierre de la hoja de categoría', `!(${categoryPanel})`)
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await send('Emulation.clearDeviceMetricsOverride')

  // ── 8. Compromisos (MSI + recurrentes) ─────────────────────────
  await send('Page.navigate', { url: `${BASE}/compromisos` })
  await waitFor(
    'pantalla de compromisos',
    `document.body.innerText.toLowerCase().includes('deuda msi pendiente')`
  )
  check(
    'Compromisos: resumen y pestañas',
    await hasText(
      'Deuda MSI pendiente',
      'Compromisos al mes',
      'MSI con vencimiento este mes',
      'MSI',
      'Recurrentes'
    )
  )
  check(
    'Compromisos: abre modal de compromiso recurrente',
    await clickElement(byAriaLabel('Agregar compromiso'))
  )
  await waitFor(
    'modal de compromiso',
    `document.body.innerText.toLowerCase().includes('día de cobro')`
  )
  check(
    'Compromisos: campos del compromiso',
    await hasText('Nombre *', 'Monto estimado *', 'Frecuencia', 'Inicio *', 'Compromiso activo')
  )
  await escapeKey()
  check('Compromisos: cierra con Escape', await waitFor(
    'cierre del formulario de compromiso', `!document.querySelector('[role="dialog"]')`, 3000
  ).catch(() => false), await evaluate(`[...document.querySelectorAll('[role="dialog"]')].map(el => ({
    label: el.getAttribute('aria-label'), exiting: !!el.closest('[data-exiting]'),
  })).map(JSON.stringify).join(', ')`))

  // ── 9. Detalle inexistente ─────────────────────────────────────
  await send('Page.navigate', { url: `${BASE}/movimientos/${userId}` })
  await waitFor('detalle no encontrado', `document.body.innerText.includes('Movimiento no encontrado')`)
  check('Detalle: mensaje cuando el id no existe', true)

  // ── 9. Layout móvil ────────────────────────────────────────────
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await clickElement(byAriaLabel('Calendario'))
  await waitFor('calendario en móvil', `location.pathname === '/calendario' && !!document.querySelector('.calendar-day')`)
  const calendarHistorySize = await evaluate('history.length')
  await clickElement(byAriaLabel('Calendario'))
  check('Móvil: volver a pulsar la página activa no agrega una entrada', await evaluate(`history.length === ${calendarHistorySize}`))
  await clickElement(byAriaLabel('Más'))
  await waitFor('Más en móvil', `location.pathname === '/mas' && !!(${byAriaLabel('Volver')})`)
  check('Móvil: Más entra con deslizamiento y reemplaza la navegación flotante por Volver', await evaluate(`(() => {
    const frame = document.querySelector('.screen-frame')
    return getComputedStyle(frame).animationName === 'more-slide-in' &&
      !document.querySelector('.primary-nav').getClientRects().length &&
      !document.querySelector('.movement-launcher').getClientRects().length &&
      (${byAriaLabel('Volver')}).getBoundingClientRect().height >= 44
  })()`))
  await evaluate(`Promise.all(document.querySelector('.more-back').getAnimations().map(animation => animation.finished))`)
  await clickElement(byAriaLabel('Volver'))
  check('Móvil: Volver desde Más recupera la página anterior sin agregar una entrada', await waitFor(
    'regreso al calendario', `location.pathname === '/calendario' && history.length === ${calendarHistorySize + 1}`
  ))
  for (const path of ['/', '/movimientos', '/calendario', '/mas', '/compromisos', '/presupuestos', '/ajustes', '/ajustes/espacio', '/ajustes/devtools']) {
    await send('Page.navigate', { url: `${BASE}${path}` })
    await sleep(1800)
    check(`Mobile: sin desbordes en ${path}`, await evaluate('document.documentElement.scrollWidth <= 391'))
  }
  check(
    'Mobile: navegación de iconos visible',
    await evaluate(`['Resumen', 'Movimientos', 'Calendario', 'Más'].every((label) => {
      const el = [...document.querySelectorAll('[aria-label]')].find((n) => n.getAttribute('aria-label') === label)
      return !!el && el.getBoundingClientRect().height > 20
    })`)
  )
  check(
    'Móvil: barra flotante con medidas Liquid Glass',
    await evaluate(`(() => {
      const nav = document.querySelector('.primary-nav')
      const rect = nav.getBoundingClientRect()
      const style = getComputedStyle(nav)
      const icon = nav.querySelector('svg')
      return Math.round(rect.height) === 64 && Math.round(rect.left) === 16 &&
        Math.round(innerWidth - rect.right) === 16 && Math.round(innerHeight - rect.bottom) === 8 &&
        style.borderRadius === '32px' && style.backdropFilter.includes('blur') &&
        Math.round(icon.getBoundingClientRect().width) === 24
    })()`)
  )
  check(
    'Móvil: la barra de scroll conserva el centrado y el ancho útil',
    await evaluate(`(() => {
      const content = document.querySelector('.screen-content-inner')
      const scroller = content.closest('.screen-scroll')
      const header = document.querySelector('.app-header')
      const headerBounds = header.getBoundingClientRect()
      const bounds = content.getBoundingClientRect()
      const headerStyle = getComputedStyle(header)
      const leftGap = bounds.left - headerBounds.left
      const rightGap = headerBounds.right - bounds.right
      const initialScroll = scroller.scrollTop
      scroller.scrollTop = initialScroll + 48
      const canScroll = scroller.scrollTop > initialScroll
      scroller.scrollTop = initialScroll
      const scrollbarVisible = getComputedStyle(scroller).scrollbarWidth !== 'none' &&
        getComputedStyle(scroller, '::-webkit-scrollbar').display !== 'none'
      return canScroll && scrollbarVisible && Math.abs(leftGap - rightGap) < 1 &&
        Math.abs(leftGap - parseFloat(headerStyle.paddingLeft)) < 1
    })()`)
  )
  check(
    'Móvil: el contenido reserva espacio para la barra y el FAB',
    await evaluate(`(() => {
      const shell = document.querySelector('.app-shell')
      const content = document.querySelector('.screen-content')
      const nav = document.querySelector('.primary-nav').getBoundingClientRect()
      const fab = document.querySelector('.movement-launcher').getBoundingClientRect()
      const padding = parseFloat(getComputedStyle(content).paddingBottom)
      const clearance = Math.max(innerHeight - nav.top, innerHeight - fab.top) + 8
      return getComputedStyle(shell).paddingBottom === '0px' && padding >= clearance
    })()`)
  )
  check(
    'Móvil: sin cabecera de marca en el top',
    await evaluate(`(() => {
      const brand = document.querySelector('.app-brand')
      const sidebar = document.querySelector('.app-sidebar')
      return getComputedStyle(brand).display === 'none' &&
        Math.round(sidebar.getBoundingClientRect().height) === 0
    })()`)
  )
  // En landscape el ancho cruza el breakpoint de escritorio ($gtSm); la barra
  // inferior debe seguir siendo móvil y no debe aparecer el sidebar vacío.
  await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true })
  await send('Page.navigate', { url: `${BASE}/` })
  await sleep(1800)
  const landscape = await evaluate(`(() => {
    const shell = document.querySelector('.app-shell')
    const sidebar = document.querySelector('.app-sidebar')
    const user = document.querySelector('.app-user')
    const nav = document.querySelector('.primary-nav').getBoundingClientRect()
    const sidebarRect = sidebar.getBoundingClientRect()
    return {
      innerWidth,
      innerHeight,
      flexDirection: getComputedStyle(shell).flexDirection,
      sidebarWidth: Math.round(sidebarRect.width),
      sidebarHeight: Math.round(sidebarRect.height),
      userDisplay: getComputedStyle(user).display,
      navTop: Math.round(nav.top),
      navBottom: Math.round(nav.bottom),
    }
  })()`)
  check(
    'Móvil landscape: sin sidebar de escritorio y con barra inferior',
    landscape.flexDirection === 'column' && landscape.sidebarWidth === 844 &&
      landscape.sidebarHeight < 200 && landscape.userDisplay === 'none' &&
      landscape.navTop > 195 && landscape.navBottom <= 390,
    JSON.stringify(landscape)
  )

  // ── 9b. Regresión: modal en viewport bajo ──────────────────────
  await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  // El cuerpo del modal debe caber en el panel (si el contenido se sale, los
  // clics —p. ej. al elegir un método de pago— caen en el backdrop y lo cierran).
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 600, deviceScaleFactor: 2, mobile: true })
  const { identifier: delayHistoryScript } = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const fetch = window.fetch.bind(window)
      const cash = { id: 'smoke-cash', name: 'Efectivo', type: 'cash' }
      const card = { id: 'smoke-credit', name: 'Tarjeta de prueba', type: 'credit', closing_day: 15,
        grace_days: 5, grace_days_type: 'natural' }
      const sameDayCards = location.pathname === '/calendario' || location.search === '?pagos'
        ? ['Azul', 'Oro', 'Plata', 'Verde'].map(name => ({ ...card, id: 'smoke-' + name, name })) : []
      const historyReady = new Promise((resolve) => { window.releaseSmokeHistory = resolve })
      const estimated = { ...card, id: 'smoke-estimated', grace_days: 40, closing_day: 1, name: 'Tarjeta estimada' }
      let minimumPayment = null
      let savedCut = null
      let dismissed = []
      let trash = []
      window.fetch = async (input, options) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href)
        if (location.search === '?revision') {
          if (url.pathname.endsWith('/household_members')) return Response.json([{ household_id: 'hogar' }])
          if (url.pathname.endsWith('/households')) return Response.json([{ id: 'hogar', name: 'Prueba' }])
          if (url.pathname.endsWith('/dismissed_duplicates')) {
            if (options?.method === 'POST') dismissed = [JSON.parse(options.body)]
            if (options?.method === 'DELETE') dismissed = []
            return Response.json(dismissed, { headers: { 'Content-Range': '*/' + dismissed.length } })
          }
          if (url.pathname.endsWith('/rpc/add_movements')) {
            window.bulkRows = JSON.parse(options.body).p_rows
            return new Response(null, { status: 204 })
          }
          if (url.pathname.endsWith('/rpc/trash_operation')) {
            trash = [{ id: JSON.parse(options.body).p_id, merchant: 'Mercado', date: '2026-12-01',
              amount: 250, deleted_at: new Date().toISOString(), version: 2 }]
            return Response.json(null)
          }
          if (url.pathname.endsWith('/rpc/restore_operation')) {
            if (JSON.parse(options.body).p_expected_version === 2) trash = []
            return Response.json(null)
          }
          if (url.pathname.endsWith('/rpc/trashed_operations')) {
            return Response.json(trash, { headers: { 'Content-Range': '*/' + trash.length } })
          }
        }
        if (url.pathname.endsWith('/rest/v1/categories')) {
          return Response.json([
            { id: 'smoke-category', name: 'Despensa de prueba', type: 'expense',
              icon: 'cart-outline', color: '#8A8A8A', requires_breakdown: false },
            { id: 'smoke-equipment', name: 'Equipo', type: 'expense',
              icon: 'laptop', color: '#8A8A8A', requires_breakdown: false },
            { id: 'smoke-salary', name: 'Salario', type: 'income', icon: 'cash', color: '#16A34A' },
            { id: 'smoke-subscription', name: 'Ocio · Suscripciones', short_name: 'Suscripciones', group_id: 'smoke-leisure',
              type: 'expense', icon: 'game-controller', color: '#F97316', requires_breakdown: false },
            { id: 'smoke-archived', name: 'Compras anteriores', type: 'expense', icon: 'cart-outline', color: '#8A8A8A', archived: true },
          ])
        }
        if (url.pathname.endsWith('/rest/v1/category_groups')) {
          return Response.json([{ id: 'smoke-leisure', name: 'Ocio', icon: 'game-controller', color: '#F97316' }])
        }
        if (url.pathname.endsWith('/rest/v1/category_classifications')) {
          return Response.json([{ id: 'smoke-classification', name: 'Presupuesto 50/30/20', groups: [
            { id: 'smoke-essential', name: 'Esenciales', position: 0, assignments: [{ category_id: 'smoke-equipment' }] },
            { id: 'smoke-wants', name: 'Deseos', position: 1, assignments: [{ category_id: 'smoke-subscription' }] },
          ] }])
        }
        if (url.pathname.endsWith('/rest/v1/payment_methods')) {
          return Response.json(location.pathname === '/compromisos'
            ? [cash, card, { ...card, id: 'smoke-second', name: 'Segunda tarjeta' }, estimated]
            : [cash, card, ...sameDayCards])
        }
        if (location.search === '?proyeccion' && url.pathname.endsWith('/rest/v1/recurring_charges')) {
          return Response.json([{ id: 'servicio', active: true, name: 'Servicio', amount: 125, frequency: 'monthly',
            charge_day: 1, start_date: '2020-01-01', payment_method_id: cash.id, payment_method: cash }])
        }
        if (url.pathname.endsWith('/rest/v1/card_statements')) {
          const now = new Date()
          const previous = new Date(now.getFullYear(), now.getMonth() - 1, 15)
          const currentMonth = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0')].join('-')
          const closingDate = [previous.getFullYear(), String(previous.getMonth() + 1).padStart(2, '0'), '15'].join('-')
          if (location.search === '?pagos') {
            const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
            const nextMonth = [next.getFullYear(), String(next.getMonth() + 1).padStart(2, '0')].join('-')
            return Response.json(sameDayCards.map((method, i) => ({
              payment_method_id: method.id, closing_date: closingDate,
              due_date: (i === 0 ? currentMonth : nextMonth) + '-12', amount_due: 120, payments: [],
            })))
          }
          if (options?.method === 'POST') {
            savedCut = { ...JSON.parse(options.body), payments: [] }
            return Response.json({ closing_date: savedCut.closing_date })
          }
          if (options?.method === 'PATCH') {
            minimumPayment = JSON.parse(options.body).minimum_payment
            return Response.json({ closing_date: closingDate })
          }
          const olderCuts = location.pathname === '/compromisos' ? Array.from({ length: 5 }, (_, index) => {
            const date = new Date(previous.getFullYear(), previous.getMonth() - index - 1, 15)
            const month = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0')].join('-')
            return { payment_method_id: 'smoke-second', closing_date: month + '-15', due_date: month + '-25', amount_due: 100 + index, minimum_payment: 35, payments: [{ id: 'partial-' + index, amount: index === 2 ? 102 : 15, paid_on: month + '-17' }] }
          }) : []
          return Response.json([{
            payment_method_id: card.id, closing_date: closingDate, due_date: currentMonth + '-05', amount_due: 100,
            minimum_payment: minimumPayment,
            payments: [{ id: 'smoke-abono', amount: 100, paid_on: currentMonth + '-04' }],
          }, ...sameDayCards.map((method, i) => ({
            payment_method_id: method.id, closing_date: closingDate, due_date: currentMonth + '-12',
            amount_due: 120 + i, payments: [],
          })), ...olderCuts, ...(savedCut ? [savedCut] : [])])
        }
        if (url.pathname.endsWith('/rest/v1/transactions')) {
          await historyReady

          const now = new Date()
          const monthKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0')].join('-')
          const month = monthKey(now)
          if (location.search === '?desgloses') {
            const categories = ['smoke-equipment', 'smoke-category', 'smoke-subscription', 'smoke-archived']
            return historyPage(categories.map((_, index) => {
              const count = index + 1
              const id = 'ticket-' + count
              const tx = movement(id, 'Comercio ' + count, (count + 1) * 10, month + '-01', cash, 'completed')
              // Despensa se repite y no aparece primero en los tickets con varias categorías.
              const ids = count === 1 ? ['smoke-category'] : categories.slice(0, count)
              tx.operation.details = [...ids, 'smoke-category'].map((category_id, item) => ({
                id: id + '-item-' + item, operation_id: tx.operation_id,
                category_id, description: 'Artículo ' + (item + 1), quantity: 1, unit_price: 10,
              }))
              return tx
            }))
          }
          if (location.search === '?insight') return historyPage([
            movement('cafe-a', 'Cafetería', 40, month + '-01', cash),
            movement('cafe-b', 'Cafetería', 40, month + '-01', cash),
            movement('cafe-c', 'Cafetería', 40, previousDate(), cash),
            movement('extra', 'Otro comercio', 10, previousDate(), cash),
          ])
          if (location.search === '?revision') return historyPage([
            movement('pair-a', 'Mercado', 250, month + '-01', cash, 'completed', 'smoke-category'),
            movement('pair-b', 'Mercado', 250, month + '-01', cash, 'completed', 'smoke-category'),
            movement('older-a', 'Librería', 90, previousDate(), cash),
            movement('older-b', 'Librería', 90, previousDate(), cash),
          ].filter(row => row.operation_id !== trash[0]?.id))
          function previousDate() { return monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)) + '-01' }
          if (location.pathname === '/compromisos') return historyPage([
            movement('current-second', 'Consumo actual', 240,
              monthKey(new Date(now.getFullYear(), now.getMonth() + Number(now.getDate() >= 15), 1)) + '-01',
              { ...card, id: 'smoke-second', name: 'Segunda tarjeta' }),
            movement('old-estimate', 'Compra antigua', 780, (now.getFullYear() - 3) + '-01-01', estimated),
            movement('estimated', 'Compra estimada', 320, month + '-01', estimated),
          ])
          const previousMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1))
          return historyPage([
            movement('smoke-card-3', 'Otra fecha', 90, month + '-15', card, 'not_required', 'smoke-equipment'),
            movement('smoke-card-2', 'Otra compra', 50, month + '-01', card),
            movement('smoke-card-1', 'Compra con tarjeta', 30, month + '-01', card),
            movement('smoke-payment', 'Compra de prueba', 125, month + '-01', cash, 'pending'),
            movement('smoke-previous', 'Compra del mes anterior', 20, previousMonth + '-01', cash),
            {
              ...movement('smoke-msi', 'Compra financiada', 200, previousMonth + '-01', card, 'not_required', 'smoke-equipment'),
              purchase_type: 'installments', installments_count: 2, installments_paid: 2,
              installments_start_date: previousMonth + '-15',
            },
          ])

          // Simular un servidor con un límite inferior al solicitado y un fallo intermedio.
          function historyPage(rows) {
            const offset = Number(url.searchParams.get('offset'))
            if (offset === 2 && window.failSmokePage) {
              window.failSmokePage = false
              return Response.json({ message: 'Error simulado' }, { status: 400 })
            }
            const page = rows.slice(offset, offset + 2)
            return Response.json(page, { headers: {
              'Content-Range': offset + '-' + (offset + page.length - 1) + '/' + rows.length,
            } })
          }

          function movement(id, merchant, amount, date, method, breakdownStatus = 'not_required', categoryId) {
            const operationId = id + '-operation'
            const created_at = date + 'T12:00:00Z'
            return {
              id, operation_id: operationId, amount, payment_method_id: method.id, created_at,
              purchase_type: 'one_time', payment_method: method,
              operation: {
                id: operationId, user_id: ${JSON.stringify(userId)}, type: 'expense', amount, merchant,
                date, created_at, breakdown_status: breakdownStatus, version: 1,
                note: id === 'pair-b' ? 'Ticket de prueba' : null,
                details: categoryId ? [{ id: id + '-detail', operation_id: operationId,
                  category_id: categoryId, description: '', quantity: 1, unit_price: amount }] : [],
              },
            }
          }
        }
        return fetch(input, options)
      }
    })()`,
  })
  // El enlace externo abre el editor habitual sin guardar ni aceptar importes de la URL.
  await send('Page.navigate', { url: `${BASE}/movimientos/smoke-card-3?editar=1` })
  await waitFor('historial del enlace directo', '!!window.releaseSmokeHistory && location.search === "?editar=1"')
  await evaluate('window.releaseSmokeHistory()')
  await waitFor('edición desde el enlace directo', `!!(${byAriaLabel('Bloquear edición')}) && location.search === ''`)
  check('Enlace directo: conserva el monto y no genera cambios', await evaluate(`
    document.querySelector('input[aria-label="Monto"][aria-readonly="false"]')?.value === '90.00' &&
    !document.body.innerText.includes('Tienes cambios sin guardar') && document.documentElement.scrollWidth <= innerWidth
  `))
  await clickElement(byAriaLabel('Bloquear edición'))
  check('Enlace directo: cerrar la edición mantiene el detalle bloqueado', await waitFor('detalle bloqueado', `!!(${byAriaLabel('Desbloquear edición')})`))
  await send('Page.navigate', { url: `${BASE}/ajustes/metodos-de-pago` })
  await waitFor('datos simulados de métodos de pago', '!!window.releaseSmokeHistory')
  await evaluate('window.failSmokePage = true; window.releaseSmokeHistory()')
  const retryHistory = byAriaLabel('Reintentar')
  await waitFor('error de la segunda página de movimientos', `!!(${retryHistory})`)
  await clickElement(retryHistory)
  check('Historial: reintentar recupera todas las páginas', await waitFor('historial completo', `!(${retryHistory})`))
  const editCard = byAriaLabel('Editar Tarjeta de prueba')
  await waitFor('tarjeta de prueba', `!!(${editCard})`)
  await clickElement(editCard)
  const cardEditor = `document.querySelector('[role="dialog"][aria-label="Editar método de pago"]')`
  await waitFor('editor de tarjeta', `!!(${cardEditor})`)
  await evaluate(`Promise.all((${cardEditor}).getAnimations().map(animation => animation.finished))`)
  check('Móvil: editar tarjeta abre la hoja sin tomar foco', await evaluate(`
    !(${cardEditor}).contains(document.activeElement)
  `))
  check('Móvil: Guardar y Eliminar quedan visibles y reciben toques', await evaluate(`(() => {
    const panel = ${cardEditor}
    const nav = document.querySelector('.primary-nav').getBoundingClientRect()
    const footer = panel.querySelector('.modal-footer')
    return footer.getBoundingClientRect().top < nav.bottom &&
      ['Guardar', 'Eliminar'].every(label => {
        const button = footer.querySelector('[aria-label="' + label + '"]')
        const bounds = button.getBoundingClientRect()
        return bounds.top >= 0 && bounds.bottom <= innerHeight &&
          button.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2))
      })
  })()`))
  await escapeKey()
  await waitFor('cierre del editor de tarjeta', `!(${cardEditor})`)

  await send('Page.navigate', { url: `${BASE}/?insight` })
  await waitFor('datos de comparación', '!!window.releaseSmokeHistory && location.search === "?insight"')
  await evaluate('window.releaseSmokeHistory()')
  const changeDetail = byAriaLabel('Ver detalle de Cambio en gastos')
  await waitFor('explicación del cambio', `!!(${changeDetail})`)
  check('Resumen: distingue la variación del comercio del cambio neto', await evaluate(`
    (${changeDetail}).closest('.spend-widget').innerText.includes('En Cafetería gastaste $40.00 más') &&
    (${changeDetail}).closest('.spend-widget').innerText.includes('$30.00 más') &&
    document.documentElement.scrollWidth <= innerWidth
  `))
  await evaluate(`(${changeDetail}).scrollIntoView({ block: 'center' })`)
  await clickElement(changeDetail)
  const allExpenses = byAriaLabel('Todos los gastos')
  await waitFor('detalle de ambos periodos', `!!(${allExpenses})`)
  check('Resumen: compara frecuencia y enlaza los cargos del comercio', await evaluate(`
    document.querySelector('[role=dialog]').innerText.includes('2 compras') &&
    document.querySelectorAll('[role=dialog] a.transaction-link').length === 3
  `))
  await evaluate(`Promise.all(document.querySelector('[role="dialog"]').getAnimations().map(animation => animation.finished))`)
  const detailPanel = "document.querySelector('[role=dialog]')"
  check('Resumen: muestra el cambio del comercio y el efecto del resto sin desbordar', await evaluate(`(() => {
    const panel = ${detailPanel}
    return panel.innerText.includes('$40.00 más') && panel.innerText.includes('El resto de tus gastos bajó $10.00') &&
      panel.querySelectorAll('.metric-pair section').length === 2 &&
      [...panel.querySelectorAll('.modal-body, .metric-pair, .accordion')].every(el => el.scrollWidth <= el.clientWidth)
  })()`))
  const firstGroup = `(${detailPanel}).querySelector('.accordion-toggle')`
  await clickElement(firstGroup)
  check('Resumen: contraer un periodo conserva la comparación', await evaluate(`
    (${firstGroup}).getAttribute('aria-expanded') === 'false' &&
    (${detailPanel}).querySelectorAll('a.transaction-link').length === 1 &&
    (${detailPanel}).querySelectorAll('.metric-pair section').length === 2
  `))
  await clickElement(allExpenses)
  check('Resumen: conserva acceso a la comparación completa', await waitFor('todos los gastos',
    "document.querySelectorAll('[role=dialog] a.transaction-link').length === 4"))
  check('Resumen: el importe principal sigue el filtro de gastos', await evaluate(`
    (${detailPanel}).innerText.includes('$30.00 más') && !(${detailPanel}).innerText.includes('$40.00 más')
  `))
  check('Resumen: gráfica acumulada con ambos periodos', await waitFor('líneas acumuladas',
    "document.querySelectorAll('[role=dialog] .recharts-line').length === 2"))
  await clickElement(byAriaLabel('Por categoría'))
  await waitFor('barras de categoría', "!!document.querySelector('[role=dialog] .recharts-bar')")
  await clickElement(byAriaLabel('Expandir Ver importes'))
  check('Resumen: la tabla incluye los gastos sin categoría y reconcilia la diferencia', await waitFor('diferencia por categoría', `
    document.querySelector('[role=dialog] .chart-values')?.innerText.includes('$30.00') &&
    (${detailPanel}).scrollWidth <= (${detailPanel}).clientWidth
  `))
  await escapeKey()
  await send('Page.navigate', { url: `${BASE}/compromisos?proyeccion` })
  await waitFor('compromisos simulados', '!!window.releaseSmokeHistory && location.search === "?proyeccion"')
  await evaluate('window.releaseSmokeHistory()')
  const forecast = byAriaLabel('Expandir MSI y recurrentes')
  await waitFor('acceso a la estimación', `!!(${forecast})`)
  await evaluate(`(${forecast}).scrollIntoView({block: 'center', behavior: 'instant'})`)
  await clickElement(forecast)
  check('Compromisos: seis meses sin sumar los cortes de tarjeta', await waitFor('proyección de recurrentes', `
    document.querySelectorAll('.recharts-bar-background-rectangle').length === 6 &&
    document.body.innerText.includes('$750.00') && document.documentElement.scrollWidth <= innerWidth
  `))


  await send('Page.navigate', { url: `${BASE}/compromisos?vista=pagos` })
  await waitFor('datos simulados de compromisos', '!!window.releaseSmokeHistory')
  await evaluate('window.releaseSmokeHistory()')
  const detail = byAriaLabel('Ver detalle de Segunda tarjeta')
  await waitFor('corte confirmado', `!!(${detail})`)
  check('Pagos: agrupa cuatro saldos pendientes sin desbordar el móvil', await evaluate(`
    document.body.innerText.split('Segunda tarjeta').length === 2 &&
    (${detail}).closest('.card-payment-tile').innerText.includes('Pago anterior vencido · 4\u00a0pendientes') && document.documentElement.scrollWidth <= innerWidth
  `))
  check('Pagos: el último cierre es el principal y los saldos relacionados son informativos', await evaluate(`(() => {
    const tile = (${detail}).closest('.card-payment-tile')
    const summaries = ['Pago anterior vencido · 4\u00a0pendientes', 'Consumo en curso'].map(label =>
      [...tile.querySelectorAll('span')].find(el => el.textContent === label))
    return tile.querySelector('.card-payment-amount').textContent === '$85.00' &&
      tile.innerText.includes('$89.00') &&
      summaries.every(el => el && !el.closest('a, button, [role="link"], [role="button"]'))
  })()`))
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await waitFor('tarjetas en columnas', "document.querySelector('.card-payment-grid').offsetWidth > 900")
  check('Pagos: tarjetas de igual altura y accesos al detalle alineados', await evaluate(`(() => {
    const tiles = [...document.querySelectorAll('.card-payment-tile')]
    const heights = tiles.map(tile => tile.offsetHeight)
    const buttons = [...document.querySelectorAll('.card-payment-actions [role="button"]')]
    return tiles.length === 3 && buttons.length === 5 && new Set(heights).size === 1 &&
      tiles.every(tile => tile.querySelector('[aria-label^="Ver detalle de"]').textContent === 'Ver detalle') &&
      buttons.every(button => button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight) &&
      tiles.some(tile => tile.innerText.includes('Próximo corte') && tile.innerText.includes('1 pago registrado')) &&
      new Set(buttons.map(button => button.getBoundingClientRect().bottom)).size === 1 &&
      tiles.every(tile => tile.scrollWidth <= tile.clientWidth && tile.scrollHeight <= tile.clientHeight)
  })()`))
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 600, deviceScaleFactor: 2, mobile: true })
  await waitFor('tarjetas en una columna', "document.querySelector('.card-payment-grid').offsetWidth <= 390")
  const statusHelp = byAriaLabel('Estado: Por revisar')
  await evaluate(`(${statusHelp}).scrollIntoView({ block: 'center' })`)
  await clickElement(statusHelp)
  check('Pagos: explica el estado al tocar la etiqueta', await evaluate(`
    document.querySelector('.ui-tooltip [role="tooltip"][aria-hidden="false"]')?.innerText.includes('Falta confirmar el corte')
  `))
  await escapeKey()
  await waitFor('cerrar ayuda de estado', `!document.querySelector('.ui-tooltip [role="tooltip"][aria-hidden="false"]')`)
  const confirmCut = byAriaLabel('Confirmar corte de Tarjeta estimada')
  const firstPayment = byAriaLabel('Registrar pago de Tarjeta estimada')
  await waitFor('estimación del primer corte', `!!(${confirmCut})`)
  await evaluate(`(${confirmCut}).scrollIntoView({ block: 'center' })`)
  check('Pagos: el estimado solo ofrece confirmar y muestra el rango sin prefijo', await evaluate(`(() => {
    const tile = (${confirmCut}).closest('.card-payment-tile')
    return tile.innerText.includes('Por revisar') && !tile.innerText.includes('Periodo') &&
      !(${firstPayment}) && (${detail}).closest('.card-payment-tile').innerText.includes('Vencido')
  })()`))
  check('Pagos: omite cortes estimados de años anteriores y conserva el historial confirmado', await evaluate(`
    (${byAriaLabel('Ver detalle de Tarjeta estimada')}).textContent === 'Ver detalle' &&
    !(${confirmCut}).closest('.card-payment-tile').innerText.includes('$780.00') &&
    (${detail}).closest('.card-payment-tile').innerText.includes('Pago anterior vencido · 4\u00a0pendientes')
  `))
  await clickElement(confirmCut)
  const saveCut = byAriaLabel('Guardar corte')
  await waitFor('confirmar sin pagar', `!!(${saveCut})`)
  await evaluate(`Promise.all(document.querySelector('[role="dialog"]').getAnimations().map(animation => animation.finished))`)
  await clickElement(saveCut)
  await waitFor('habilitar el primer pago tras guardar', `!!(${firstPayment}) && !(${saveCut})`)
  check('Pagos: guardar sin mínimo muestra Por pagar y habilita el registro', await evaluate(`
    !(${confirmCut}) && (${firstPayment}).closest('.card-payment-tile').innerText.includes('Por pagar')
  `))
  check('Pagos: confirma el guardado del corte', await hasText('Corte confirmado'))
  await evaluate(`(${firstPayment}).scrollIntoView({ block: 'center' })`)
  await clickElement(firstPayment)
  await waitFor('pago del primer corte', `!!(${byAriaLabel('Guardar pago')})`)
  check('Pagos: sin mínimo ofrece saldo y otro importe', await evaluate(`
    document.querySelectorAll('input[name="paymentAmount"]').length === 2 &&
    document.querySelector('[role="dialog"]').textContent.includes('$320.00')
  `))
  await escapeKey()
  await waitFor('cerrar primer pago', `!(${byAriaLabel('Guardar pago')})`)
  await evaluate(`(${byAriaLabel('Registrar pago de Segunda tarjeta')}).scrollIntoView({ block: 'center' })`)
  await clickElement(byAriaLabel('Registrar pago de Segunda tarjeta'))
  const radios = `document.querySelectorAll('input[name="paymentAmount"]')`
  await waitFor('opciones de pago', `${radios}.length === 3`)
  await evaluate(`Promise.all(document.querySelector('[role="dialog"]').getAnimations().map(animation => animation.finished))`)
  await clickElement(`${radios}[1]`)
  check('Pagos: descuenta del mínimo los pagos previos y calcula el saldo', await hasText('$20.00', '$65.00'))
  await clickElement(`${radios}[2]`)
  check('Pagos: permite introducir otro importe', await evaluate(`!!(${byAriaLabel('Importe del pago')})`))
  const customPayment = byAriaLabel('Importe del pago')
  await evaluate(`(${customPayment}).focus()`)
  await send('Input.insertText', { text: '90' })
  check('Pagos: muestra solo el excedente sobre el saldo y mantiene visible la acción', await evaluate(`
    document.querySelector('.payment-preview').innerText.includes('excedente de $5.00') &&
    (${byAriaLabel('Guardar pago')}).getBoundingClientRect().bottom <= innerHeight
  `))
  await escapeKey()
  const periodsDialog = `document.querySelector('[role="dialog"][aria-label="Detalle e historial"]')`
  await waitFor('cerrar registro', `!${radios}.length`)
  await evaluate(`(${detail}).scrollIntoView({ block: 'center' })`)
  await clickElement(detail)
  await waitFor('panel de periodos', `!!(${periodsDialog})`)
  check('Pagos: historial lateral sin línea sobre el primer periodo', await evaluate(`(() => {
    const panel = ${periodsDialog}
    const first = panel.querySelector('.payment-period')
    return !!panel.closest('.side-peek-layer') && getComputedStyle(first).borderTopWidth === '0px' &&
      panel.offsetWidth <= innerWidth
  })()`))
  check('Pagos: consumo actual, último cierre, pendientes recientes primero y cortes pagados al final', await evaluate(`(() => {
    const rows = [...(${periodsDialog}).querySelectorAll('.payment-period')]
    return rows[0].innerText.includes('Consumo actual') && rows.at(-1).innerText.includes('Total pagado') &&
      rows.map(row => row.querySelector('.card-payment-amount').textContent).join('|') ===
        '$240.00|$85.00|$86.00|$88.00|$89.00|$102.00'
  })()`))
  const olderPeriod = `(${periodsDialog}).querySelector('.history-entry > summary')`
  await evaluate(`Promise.all((${periodsDialog}).getAnimations().map(animation => animation.finished))`)
  await clickElement(olderPeriod)
  check('Pagos: despliega un saldo anterior sin perder el último corte', await evaluate(`
    (${periodsDialog}).innerText.includes('Último corte') &&
    !!(${periodsDialog}).querySelector('.history-entry[open] [aria-label="Editar corte"]') &&
    (${periodsDialog}).querySelectorAll('.history-entry[open]').length === 1
  `))
  check('Pagos: muestra los cinco cortes en el historial', await evaluate(`
    (${periodsDialog}).querySelectorAll('[aria-label="Editar corte"]').length === 5
  `))
  await escapeKey()
  await waitFor('cierre de periodos', `!(${periodsDialog})`)
  const paidDetail = byAriaLabel('Ver detalle de Tarjeta de prueba')
  await evaluate(`(${paidDetail}).scrollIntoView({ block: 'center' })`)
  await clickElement(paidDetail)
  const editStatement = byAriaLabel('Editar corte')
  await waitFor('detalle de tarjeta pagada', `!!(${editStatement})`)
  await evaluate(`Promise.all((${periodsDialog}).getAnimations().map(animation => animation.finished))`)
  await clickElement(editStatement)
  const minimumInput = `document.querySelector('[role="dialog"] input[aria-label="Pago mínimo"]')`
  await waitFor('campo de pago mínimo', `!!(${minimumInput})`)
  const statementPanel = `document.querySelector('[role="dialog"][aria-label="Editar corte"]')`
  await evaluate(`Promise.all((${statementPanel}).getAnimations().map(animation => animation.finished))`)
  check('Pagos de tarjetas: el formulario abre dentro de la pantalla desde el historial', await evaluate(`(() => {
    const panel = ${statementPanel}
    const scroll = document.querySelector('.screen-scroll')
    const before = panel.getBoundingClientRect()
    const previous = scroll.scrollTop
    scroll.scrollTop = 0
    const after = panel.getBoundingClientRect()
    scroll.scrollTop = previous
    return !!panel.closest('#sheet-root') && before.top >= 0 && before.bottom <= innerHeight + 1 &&
      Math.abs(after.top - before.top) < 1 && Math.abs(after.bottom - before.bottom) < 1
  })()`))
  await clickElement(minimumInput)
  await send('Input.insertText', { text: '100.01' })
  await clickElement(byAriaLabel('Guardar corte'))
  check('Pago mínimo: valida el importe del corte', await hasText('Escribe un pago mínimo válido'))
  await clickElement(minimumInput)
  await evaluate(`(${minimumInput}).select()`)
  await send('Input.insertText', { text: '25.50' })
  await clickElement(byAriaLabel('Guardar corte'))
  check('Pago mínimo: guarda y muestra el importe cubierto', await waitFor('mínimo cubierto', `
    document.body.innerText.includes('Mínimo cubierto') && document.body.innerText.includes('$25.50')
  `))

  await send('Page.navigate', { url: `${BASE}/calendario` })
  await waitFor('datos simulados del calendario', '!!window.releaseSmokeHistory')
  await evaluate('window.releaseSmokeHistory()')
  const sharedDay = "document.querySelector('.calendar-day[data-payment-list]')"
  await waitFor('pagos simultáneos', `!!(${sharedDay})`)
  check('Calendario móvil: conserva los puntos para pagos simultáneos', await evaluate(`
    (${sharedDay}).querySelector('.calendar-markers').offsetHeight > 0 &&
    !(${sharedDay}).querySelector('.calendar-event').offsetHeight
  `))
  await clickElement(sharedDay)
  const fourthPayment = "document.querySelector('.calendar-detail-row[aria-label*=Verde]')"
  await waitFor('cuarto pago', `!!(${fourthPayment})`)
  await evaluate(`(${fourthPayment}).scrollIntoView({block:'nearest'})`)
  const calendarPosition = await evaluate("document.querySelector('.calendar-detail-groups').scrollTop")
  await clickElement(fourthPayment)
  const calendarModal = "document.querySelector('.calendar-period-modal [role=dialog]')"
  await waitFor('corte en el calendario', `!!(${calendarModal})`)
  await evaluate(`Promise.all((${calendarModal}).getAnimations().map(a => a.finished))`)
  check('Calendario móvil: el detalle de tarjeta toma el foco y conserva el día', await evaluate(`
    location.pathname === '/calendario' && (${calendarModal}).contains(document.activeElement) &&
    (${sharedDay}).getAttribute('aria-pressed') === 'true'
  `))
  await clickElement(`(${calendarModal}).querySelector('[aria-label^="Registrar pago"]')`)
  await waitFor('registro sobre el corte', `!!document.querySelector('.modal-panel[aria-label="Registrar pago"]')`)
  await sleep(500)
  await escapeKey()
  check('Calendario: Escape cierra primero el registro y conserva el periodo', await waitFor('solo el corte',
    `!!(${calendarModal}) && document.querySelectorAll('.modal-layer').length === 1`))
  await escapeKey()
  check('Calendario: cerrar restaura la tarjeta y la posición de la lista', await waitFor('volver a la fila',
    `!(${calendarModal}) && document.activeElement === (${fourthPayment}) &&
    document.querySelector('.calendar-detail-groups').scrollTop === ${calendarPosition}`))
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false })
  check('Calendario: muestra tres o dos pagos y cuenta los restantes según el alto disponible', await evaluate(`(() => {
    const day = ${sharedDay}
    const fits = count => {
      const payments = [...day.querySelectorAll('.calendar-card-payment')].filter(el => el.offsetHeight)
      const counter = getComputedStyle(day.querySelector('.calendar-event-overflow'), '::before').content
      return payments.length === count && counter === JSON.stringify('+' + (4 - count)) &&
        !day.querySelector('.calendar-markers').offsetHeight && day.scrollHeight <= day.clientHeight &&
        payments.every(el => el.firstElementChild.offsetHeight && el.lastElementChild.offsetHeight)
    }
    if (!fits(3)) return false
    day.style.height = '104px'
    return fits(2)
  })()`))
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 600, deviceScaleFactor: 2, mobile: true })

  // Revisar el historial sin perder los filtros ni modificar los movimientos.
  await send('Page.navigate', { url: `${BASE}/movimientos?revision` })
  await waitFor('datos simulados de duplicados', '!!window.releaseSmokeHistory && location.search === "?revision"')
  await evaluate('window.releaseSmokeHistory()')
  const actionsButton = byAriaLabel('Acciones de movimientos')
  const actionsSheet = `document.querySelector('.modal-panel[aria-label="Acciones de movimientos"]')`
  const openMovementActions = async () => {
    await waitFor('botón de acciones', `(${actionsButton})?.getAttribute('aria-haspopup') === 'dialog'`)
    await clickElement(actionsButton)
    await waitFor('hoja de acciones', `!!(${actionsSheet})`)
    await evaluate(`Promise.all((${actionsSheet}).getAnimations().map(animation => animation.finished))`)
  }
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  await waitFor('menú de escritorio', `(${actionsButton})?.getAttribute('aria-haspopup') === 'menu'`)
  await clickElement(actionsButton)
  await waitFor('acciones desplegadas', `!!(${byAriaLabel('Revisar duplicados')})`)
  for (const key of ['ArrowDown', 'Escape']) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key })
    if (key === 'ArrowDown') check('Movimientos: navegar por el menú con teclado', await evaluate(
      `document.activeElement === (${byAriaLabel('Exportar movimientos')})`))
  }
  await waitFor('cierre del menú', `!(${byAriaLabel('Revisar duplicados')})`)
  await clickElement(actionsButton)
  await waitFor('captura en lote', `!!(${byAriaLabel('Agregar en lote')})`)
  await clickElement(byAriaLabel('Agregar en lote'))
  const bulk = byAriaLabel('Nuevos gastos')
  await waitFor('tabla de movimientos', `!!(${bulk})`)
  await clickElement(byAriaLabel('Guardar 1 gasto'))
  check('Lote: señala campos incompletos sin enviar', await waitFor('validación', `
    !window.bulkRows && !(${bulk}).closest('[role="dialog"]').querySelector('[role="alert"]') &&
    (${bulk}).querySelectorAll('[aria-invalid="true"]').length === 3`))
  await clickElement(byAriaLabel('Monto, fila 1'))
  check('Lote: tocar un campo limpia solo su contorno', await evaluate(`
    (${byAriaLabel('Monto, fila 1')}).getAttribute('aria-invalid') === 'false' &&
    (${bulk}).querySelectorAll('[aria-invalid="true"]').length === 2`))
  await clickElement(byAriaLabel('Guardar 1 gasto'))
  check('Lote: guardar vuelve a marcar los campos pendientes', await waitFor('revalidación', `
    (${bulk}).querySelectorAll('[aria-invalid="true"]').length === 3`))
  const writeCell = async (label, text) => {
    await evaluate(`(${byAriaLabel(label)}).focus()`)
    await send('Input.insertText', { text })
  }
  check('Lote: orden de campos del formulario de gastos', await evaluate(`
    [...(${bulk}).tHead.rows[0].cells].slice(1,-1).map(cell => cell.innerText).join('|') ===
      'Monto|Comercio|Concepto|Categoría|Método de pago|Fecha|Notas'`))
  const chooseCell = async (label, query, selected) => {
    await clickElement(byAriaLabel(label))
    await waitFor('buscador de ' + label, `document.activeElement === (${byAriaLabel('Buscar ' + label)})`)
    await send('Input.insertText', { text: query })
    await waitFor('resultado ' + selected, `document.querySelector('[role=option]')?.getAttribute('aria-label') === ${JSON.stringify(selected)}`)
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' })
    await waitFor('selección en ' + label, `(${byAriaLabel(label)})?.innerText.includes(${JSON.stringify(selected)})`)
  }
  await writeCell('Concepto, fila 1', 'Pan')
  await chooseCell('Categoría, fila 1', 'despensa', 'Despensa de prueba')
  await chooseCell('Método de pago, fila 1', 'efec', 'Efectivo')
  check('Lote: Enter en los buscadores conserva una fila', await evaluate(`(${bulk}).tBodies[0].rows.length === 1`))
  await writeCell('Monto, fila 1', '22.50')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' })
  check('Lote: Enter crea una fila y conserva el método', await waitFor('segunda fila', `
    document.activeElement === (${byAriaLabel('Monto, fila 2')}) &&
    (${byAriaLabel('Método de pago, fila 2')}).innerText.includes('Efectivo')`))
  await writeCell('Comercio, fila 2', 'Mercado')
  await writeCell('Monto, fila 2', '100')
  await clickElement(byAriaLabel('Agregar fila'))
  await waitFor('tercera fila', `!!(${byAriaLabel('Eliminar fila 3')})`)
  const dragFill = async (label, from, to, cancel = false) => {
    const { start, end } = await evaluate(`(() => {
      const field = ${byAriaLabel(label + ', fila ' + from)}
      field.focus()
      const handle = field.closest('td').querySelector('.bulk-fill').getBoundingClientRect()
      const target = ${byAriaLabel('Monto, fila ' + to)}.getBoundingClientRect()
      return {
        start: { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
        end: { x: target.x + target.width / 2, y: target.y + target.height / 2 },
      }
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...start })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...start, button: 'left', buttons: 1, clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...end, button: 'left', buttons: 1 })
    await waitFor('rango de relleno', `(${bulk}).querySelectorAll('[data-fill]').length === ${Math.abs(from - to)}`)
    if (cancel) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' })
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left', clickCount: 1 })
  }
  await dragFill('Monto', 1, 3, true)
  check('Lote: Escape cancela el relleno sin cerrar la captura', await evaluate(`
    !(${bulk}).querySelector('[data-fill]') && (${byAriaLabel('Monto, fila 2')}).value === '100'`))
  await dragFill('Categoría', 1, 3)
  check('Lote: el arrastre copia solo la columna de origen', await waitFor('categoría copiada', `
    (${byAriaLabel('Categoría, fila 2')}).innerText.includes('Despensa de prueba') &&
    (${byAriaLabel('Categoría, fila 3')}).innerText.includes('Despensa de prueba') &&
    (${byAriaLabel('Monto, fila 2')}).value === '100'`))
  await writeCell('Notas, fila 3', 'Prueba')
  await dragFill('Notas', 3, 2)
  check('Lote: al arrastrar hacia arriba se respeta el límite', await waitFor('nota copiada', `
    (${byAriaLabel('Notas, fila 2')}).value === 'Prueba' && !(${byAriaLabel('Notas, fila 1')}).value`))
  const deleteOpacity = n => `getComputedStyle(${byAriaLabel('Eliminar fila ' + n)}).opacity`
  await clickElement(byAriaLabel('Concepto, fila 3'))
  check('Lote: eliminar aparece solo en la fila bajo el cursor', await waitFor('acción de fila', `
    ${deleteOpacity(3)} === '1' && ${deleteOpacity(2)} === '0'`))
  await clickElement(byAriaLabel('Monto, fila 2'))
  check('Lote: eliminar se oculta al salir de la fila', await waitFor('salida de la acción', `
    ${deleteOpacity(3)} === '0' && ${deleteOpacity(2)} === '1'`))
  await clickElement(byAriaLabel('Eliminar fila 3'))
  await clickElement(byAriaLabel('Guardar 2 gastos'))
  check('Lote: una solicitud con ambas filas', await waitFor('lote guardado', `
    !(${bulk}) && window.bulkRows?.length === 2 && bulkRows[0].amount === 22.5 &&
    bulkRows.every(row => row.type === 'expense' && row.payment_method_id === 'smoke-cash') &&
    bulkRows[0].category_id === 'smoke-category' && bulkRows[1].merchant === 'Mercado' && bulkRows[0].id !== bulkRows[1].id`))

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 600, deviceScaleFactor: 2, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await openMovementActions()
  check('Movimientos: cuatro acciones en la hoja inferior', await evaluate(`
    !(${byAriaLabel('Agregar en lote')}) &&
    (${actionsSheet}).contains(${byAriaLabel('Seleccionar movimientos')}) &&
    (${actionsSheet}).contains(${byAriaLabel('Exportar movimientos')}) &&
    (${actionsSheet}).contains(${byAriaLabel('Revisar duplicados')}) &&
    (${actionsSheet}).contains(${byAriaLabel('Abrir papelera')}) &&
    Math.abs((${actionsSheet}).getBoundingClientRect().bottom - innerHeight) < 2
  `))
  await clickElement(byAriaLabel('Revisar duplicados'))
  const review = `document.querySelector('.modal-panel[aria-label="Posibles duplicados"]')`
  await waitFor('pares de todo el historial', `(${review})?.innerText.includes('2 pares por revisar')`)
  await evaluate(`Promise.all((${review}).getAnimations().map(animation => animation.finished))`)
  await clickElement(byAriaLabel('Vista actual'))
  check('Duplicados: limita la revisión al periodo sin repetir pares', await evaluate(`
    (${review}).innerText.includes('1 par por revisar') && !(${review}).innerText.includes('Librería') &&
    (${byAriaLabel('Vista actual')}).getAttribute('aria-pressed') === 'true'
  `))
  await clickElement(`(${review}).querySelector('.ui-tooltip button')`)
  check('Duplicados: la ayuda no expande el par', await evaluate(`
    !!(${review}).querySelector('[role="tooltip"]:popover-open') &&
    (${review}).querySelector('.pair-header').getAttribute('aria-expanded') === 'false'
  `))
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await waitFor('Escape solo cierra la ayuda', `!!(${review}) &&
    getComputedStyle((${review}).querySelector('[role="tooltip"]')).display === 'none'`)
  await clickElement(byAriaLabel('Comparar'))
  check('Duplicados: muestra ambos originales y el desglose sin desbordar en móvil', await evaluate(`(() => {
    const panel = ${review}
    const links = Array.from(panel.querySelectorAll('a')).map(link => link.pathname)
    return links.includes('/movimientos/pair-a') && links.includes('/movimientos/pair-b') &&
      panel.innerText.includes('Diferencias') && panel.innerText.includes('Ticket de prueba') &&
      panel.innerText.includes('En común') && panel.innerText.split('Despensa de prueba').length === 2 &&
      panel.querySelector('.pair-header')?.getAttribute('aria-expanded') === 'true' &&
      // Los dos conceptos están vacíos y no otorgan los cinco puntos de similitud.
      panel.innerText.includes('95/100') &&
      panel.querySelector('.modal-body').scrollWidth <= panel.clientWidth + 1
  })()`))
  await clickElement(byAriaLabel('Son diferentes'))
  await waitFor('par oculto', `!!(${byAriaLabel('Restaurar pares ocultos (1)')})`)
  await escapeKey()
  await waitFor('cierre tras ocultar', `!(${review})`)
  await openMovementActions()
  await clickElement(byAriaLabel('Revisar duplicados'))
  await waitFor('descarte persistente', `!!(${byAriaLabel('Restaurar pares ocultos (1)')})`)
  await evaluate(`Promise.all((${review}).getAnimations().map(animation => animation.finished))`)
  await clickElement(byAriaLabel('Vista actual'))
  await clickElement(byAriaLabel('Restaurar pares ocultos (1)'))
  await waitFor('par visible', `(${review})?.innerText.includes('1 par por revisar') && !(${byAriaLabel('Restaurar pares ocultos (1)')})`)
  check('Duplicados: restaurar recupera el par', await evaluate(`!!(${byAriaLabel('Comparar')})`))
  await clickElement(byAriaLabel('Comparar'))
  await waitFor('comparación abierta', `!!(${byAriaLabel('Eliminar B')})`)
  await evaluate(`Promise.all((${review}).querySelector('.ui-reveal').getAnimations().map(a => a.finished))`)
  await clickElement(byAriaLabel('Eliminar B'))
  await waitFor('confirmación de eliminación', `!!(${byAriaLabel('Enviar a la papelera')})`)
  await clickElement(byAriaLabel('Enviar a la papelera'))
  await waitFor('par eliminado', `(${review})?.innerText.includes('No se encontraron posibles duplicados')`)
  await escapeKey()
  await waitFor('cierre de revisión', `!(${review})`)

  await openMovementActions()
  await clickElement(byAriaLabel('Abrir papelera'))
  await waitFor('movimiento eliminado', `!!(${byAriaLabel('Recuperar')})`)
  await evaluate("Promise.all(document.querySelector('.modal-panel[aria-label=papelera i]').getAnimations().map(a => a.finished))")
  await clickElement(byAriaLabel('Recuperar'))
  await waitFor('recuperación', "document.body.innerText.includes('La papelera está vacía.')")
  check('Papelera: se recuperó el duplicado', await evaluate("document.body.innerText.split('Mercado').length === 3"))
  await escapeKey()
  await send('Page.navigate', { url: `${BASE}/movimientos?desgloses` })
  await waitFor('historial de tickets', '!!window.releaseSmokeHistory')
  await evaluate('window.releaseSmokeHistory()')
  const ticket = (count) => byAriaLabel('Abrir movimiento Comercio ' + count)
  await waitFor('tickets desglosados', `!!(${ticket(4)})`)
  const reviewBox = count => `document.querySelector('.screen-scroll input[aria-label^="Seleccionar Comercio ${count},"]')`
  const clearReviews = byAriaLabel('Deseleccionar todo')
  const finishSelection = byAriaLabel('Finalizar selección')
  const selectionText = `(${finishSelection}).parentElement.querySelector('[role="status"]').innerText`
  const beginSelection = async () => {
    await openMovementActions()
    await clickElement(byAriaLabel('Seleccionar movimientos'))
    await waitFor('modo selección', `!!(${reviewBox(4)}) && !(${actionsSheet})`)
  }
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] })
  check('Móvil: la fila normal conserva su espaciado sin casilla ni avatar', await evaluate(`
    !(${clearReviews}) && !(${reviewBox(4)}) && (${ticket(4)}).querySelector('[role="img"]').getClientRects().length === 0 &&
    getComputedStyle((${ticket(4)}).firstElementChild).paddingLeft === '12px'
  `))
  const touchTicket = async (count, duration, drag = false) => {
    const point = await evaluate(`(() => {
      const link = ${ticket(count)}
      link.scrollIntoView({ block: 'center' })
      const rect = link.getBoundingClientRect()
      return { x: rect.left + 35, y: rect.top + 18 }
    })()`)
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    if (drag) await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, y: point.y - 60 }] })
    await sleep(duration)
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(350)
  }
  await touchTicket(4, 650, true)
  check('Móvil: desplazar la lista cancela la pulsación prolongada', await evaluate(`
    !!(${ticket(4)}) && !(${finishSelection}) && location.pathname === '/movimientos'
  `))
  await touchTicket(4, 650)
  check('Móvil: mantener pulsado activa la selección y marca solo esa fila al soltar', await evaluate(`
    !!(${finishSelection}) && (${reviewBox(4)})?.checked && ${selectionText}.includes('1 seleccionado') &&
    location.pathname === '/movimientos'
  `))
  await clickElement(clearReviews)
  await clickElement(finishSelection)
  await waitFor('volver al listado tras pulsación prolongada', `!!(${ticket(4)})`)
  await beginSelection()
  check('Movimientos: sin marcas solo se muestra la indicación y Listo', await evaluate(`
    !(${clearReviews}) && !!(${finishSelection}) && !(${ticket(4)})
  `))
  const reviewRow = `(${reviewBox(4)}).closest('label')`
  check('Móvil: casilla con el espaciado original y sin avatar', await evaluate(`
    (${reviewRow}).querySelector('[role="img"]').getClientRects().length === 0 &&
    getComputedStyle((${reviewRow}).firstElementChild).paddingLeft === '12px'
  `))
  await evaluate(`(${reviewRow}).scrollIntoView({ block: 'center' })`)
  await clickElement(reviewRow)
  check('Móvil: pulsar el centro de la fila la marca sin navegar', await evaluate(`
    (${reviewBox(4)}).checked && !(${reviewBox(3)}).checked &&
    !(${reviewRow}).querySelector('[aria-expanded]') &&
    ${selectionText}.includes('1 seleccionado') && ${selectionText}.includes('-$50.00') &&
    location.pathname === '/movimientos' && document.documentElement.scrollWidth <= innerWidth
  `))
  await clickElement(finishSelection)
  await waitFor('regreso a los detalles', `!!(${ticket(4)}) && !(${reviewBox(4)})`)
  check('Móvil: Listo recupera la flecha del desglose sin mostrar el avatar', await evaluate(`
    [${[1, 2, 3, 4].map(ticket).join(',')}].every(row =>
      row.firstElementChild.firstElementChild.getClientRects().length === 0 &&
      row.querySelector('[aria-expanded] svg')?.getClientRects().length > 0
    )
  `))
  await touchTicket(4, 650)
  check('Móvil: mantener pulsado un movimiento ya marcado conserva la selección', await evaluate(`
    (${reviewBox(4)})?.checked && ${selectionText}.includes('1 seleccionado')
  `))
  await send('Page.reload')
  await waitFor('recarga del historial', '!!window.releaseSmokeHistory && performance.getEntriesByType("navigation")[0].type === "reload"')
  await evaluate('window.releaseSmokeHistory()')
  await waitFor('tickets tras recargar', `!!(${ticket(4)})`)
  await beginSelection()
  check('Movimientos: conserva la marca al retomar la selección', await evaluate(`(${reviewBox(4)}).checked`))
  await send('Emulation.setEmulatedMedia', { features: [] })
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  check('Escritorio: la casilla queda a la izquierda del avatar y conserva el espaciado', await evaluate(`
    (${reviewBox(4)}).getBoundingClientRect().right < (${reviewRow}).querySelector('[role="img"]').getBoundingClientRect().left &&
    getComputedStyle((${reviewRow}).firstElementChild).paddingLeft === '12px'
  `))
  await evaluate(`(${reviewBox(3)}).focus()`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  check('Escritorio: revisar varios movimientos con teclado', await evaluate(`(${reviewBox(3)}).checked && (${reviewBox(4)}).checked`))
  check('Movimientos: la selección muestra la cantidad y la suma neta', await evaluate(`
    ${selectionText}.includes('2 seleccionados') && ${selectionText}.includes('-$90.00')
  `))
  await clickElement(reviewRow)
  check('Movimientos: pulsar de nuevo desmarca solo esa fila', await evaluate(`
    !(${reviewBox(4)}).checked && (${reviewBox(3)}).checked && ${selectionText}.includes('-$40.00')
  `))
  await clickElement(clearReviews)
  check('Movimientos: deseleccionar todo mantiene el modo de selección', await evaluate(`
    !(${reviewBox(3)}).checked && !(${reviewBox(4)}).checked && !(${clearReviews}) && !!(${finishSelection})
  `))
  const firstReview = `(${reviewBox(1)}).closest('label')`
  await clickElement(firstReview)
  await clickElement(reviewRow, 8) // Mayús
  check('Movimientos: Mayús + clic selecciona todo el intervalo', await evaluate(`
    ${selectionText}.includes('4 seleccionados') && ${selectionText}.includes('-$140.00')
  `))
  await clickElement(reviewBox(4))
  await clickElement(reviewBox(2), 8)
  check('Movimientos: Mayús en sentido inverso desmarca el intervalo', await evaluate(`
    ${selectionText}.includes('1 seleccionado') && (${reviewBox(1)}).checked
  `))
  await clickElement(clearReviews)
  await clickElement(finishSelection)
  await waitFor('regreso a navegación', `!!(${ticket(4)})`)
  for (const count of [1, 2, 3, 4]) {
    const expectedBadge = 'Despensa de prueba' + (count > 1 ? ' +' + (count - 1) : '')
    check(`Movimientos: resumen del ticket con ${count} categorías`, await evaluate(`(() => {
      const row = ${ticket(count)}
      const icon = row.querySelector('[role="img"]')
      const toggle = row.querySelector('[aria-expanded]')
      const visibleIcons = row.firstElementChild.firstElementChild.querySelectorAll('svg')
      return toggle.textContent === '+${count + 1}' &&
        row.innerText.includes(${JSON.stringify(expectedBadge)}) &&
        !row.innerText.includes('Artículo 1') &&
        [...visibleIcons].every(svg => svg.getBoundingClientRect().width > 0) &&
        visibleIcons.length === ${count === 4 ? 2 : count} &&
        (${count} === 4 ? icon.textContent === '+2' : !icon?.textContent) &&
        (!icon || (() => {
          const [left, right] = icon.children
          const segments = [...right.children].map(segment => segment.getBoundingClientRect())
          const half = icon.getBoundingClientRect().height / 2
          return Math.abs(left.getBoundingClientRect().width - half) < 1 &&
            segments.length === (${count} === 2 ? 1 : 2) &&
            segments.every(segment => Math.abs(segment.height - half * 2 / segments.length) < 1)
        })())
    })()`))
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 600, deviceScaleFactor: 2, mobile: true })
  const ticketToggle = `(${ticket(4)}).querySelector('[aria-expanded]')`
  const ticketChevron = `(${ticketToggle}).querySelector('svg')`
  await evaluate(`(${ticketToggle}).scrollIntoView({ block: 'center' })`)
  const collapsedChevron = await evaluate(`(${ticketChevron})?.innerHTML`)
  await clickElement(ticketChevron)
  check('Movimientos: la flecha abre el ticket en la misma fila', await evaluate(`(() => {
    const toggle = ${ticketToggle}
    const details = document.getElementById(toggle.getAttribute('aria-controls'))
    return toggle.getAttribute('aria-expanded') === 'true' &&
      details.getAttribute('aria-hidden') === 'false' && details.innerText.includes('Artículo 5') &&
      !details.innerText.includes('Total de la operación') && !details.innerText.includes('Este cargo') &&
      (${ticketChevron})?.innerHTML !== ${JSON.stringify(collapsedChevron)} &&
      document.documentElement.scrollWidth <= innerWidth
  })()`))
  await evaluate(`(${ticketToggle}).focus()`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' })
  check('Movimientos: +n también funciona con teclado', await evaluate(`
    (${ticketToggle}).getAttribute('aria-expanded') === 'false'
  `))

  // Esperar a que termine de contraerse el ticket antes de calcular el punto de toque.
  await evaluate(`Promise.all((${ticket(4)}).parentElement.getAnimations({ subtree: true })
    .filter(animation => animation.transitionProperty === 'grid-template-rows')
    .map(animation => animation.finished))`)
  await touchTicket(4, 60)
  check('Móvil: un toque breve abre el detalle', await evaluate(`location.pathname === '/movimientos/ticket-4'`))

  await send('Page.navigate', { url: `${BASE}/?pagos` })
  await waitFor('datos de pagos en Resumen', '!!window.releaseSmokeHistory && location.search === "?pagos"')
  await evaluate('window.releaseSmokeHistory()')
  const expandPayments = byAriaLabel('Expandir pagos de meses siguientes')
  const collapsePayments = byAriaLabel('Contraer pagos de meses siguientes')
  const currentPayment = `document.querySelector('.upcoming-action[aria-label^="Ver periodo de Azul"]')`
  const laterPayments = `document.querySelectorAll('.upcoming-payments .accordion .upcoming-action').length`
  await waitFor('pagos del mes y siguientes', `!!(${currentPayment}) && !!(${expandPayments})`)
  await evaluate(`(${currentPayment}).scrollIntoView({ block: "center" })`)
  await clickElement(`(${currentPayment}).closest('.upcoming-row').querySelector('.ui-tooltip button')`)
  check('Resumen: la ayuda del estado no navega al periodo', await evaluate(`
    location.search === '?pagos' && !document.querySelector('[aria-label="Detalle del periodo"]') &&
    !!document.querySelector('.upcoming-row [role="tooltip"]:popover-open')
  `))
  await escapeKey()
  check('Resumen: los pagos posteriores empiezan ocultos', await evaluate(`${laterPayments} === 0`))
  await evaluate(`(${expandPayments}).click()`)
  check('Resumen: se muestran los tres pagos posteriores', await waitFor('pagos expandidos',
    `!!(${collapsePayments}) && ${laterPayments} === 3 && !!(${currentPayment})`))
  await evaluate(`(${collapsePayments}).click()`)
  check('Resumen: al contraer sigue visible el pago del mes', await waitFor('pagos contraídos',
    `!!(${expandPayments}) && ${laterPayments} === 0 && !!(${currentPayment})`))

  await send('Page.navigate', { url: `${BASE}/movimientos` })
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: delayHistoryScript })
  await waitFor('historial cargando', `document.body.innerText.includes('Cargando movimientos…')`)
  await clickElement(byAriaLabel('+ Nuevo movimiento'))
  await send('Page.bringToFront')
  await waitFor('modal de alta', `!!document.querySelector('[role="dialog"]')`)
  check('Móvil: el formulario permite capturar el monto mientras carga el historial', await evaluate(`(() => {
    const amount = document.querySelector('[role="dialog"] input[aria-label="Monto"]')
    return document.body.innerText.includes('Cargando movimientos…') && !!amount && !amount.disabled && !amount.readOnly
  })()`))
  await evaluate('window.releaseSmokeHistory()')
  await waitFor('inicio de la animación móvil', `!document.querySelector('[data-entrance-pending]')`)
  check('Móvil: la hoja entra desde abajo con un recorrido completo', await evaluate(`(() => {
    const animation = document.querySelector('.modal-panel').getAnimations()[0]
    const frames = animation?.effect.getKeyframes()
    return frames?.[0].transform === 'translateY(100%)' && frames?.at(-1).transform === 'translateY(0px)'
  })()`))
  await evaluate("Promise.all(document.querySelector('.modal-panel').getAnimations().map(animation => animation.finished))")
  check(
    'Modal: cabe en viewport bajo y el panel recibe los clics',
    await evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"]')
      if (!dialog) return false
      const d = dialog.getBoundingClientRect()
      const fits = d.top >= -1 && d.bottom <= window.innerHeight + 1
      const el = document.elementFromPoint(d.left + d.width / 2, d.top + d.height / 2)
      return fits && !!el && dialog.contains(el)
    })()`)
  )
  check('Móvil: la fecha es nativa y el importe recibe el foco inicial', await evaluate(`(() => {
    const date = document.querySelector('input[type="date"][aria-label="Fecha"]')
    return date?.offsetWidth > 100 && document.activeElement?.getAttribute('aria-label') === 'Monto' &&
      parseFloat(getComputedStyle(document.querySelector('input[aria-label="Concepto"]')).fontSize) >= 16
  })()`))
  const accessoryNudge = await evaluate(`(async () => {
    // El accessory bar de iOS solo navega a campos visibles en el scroller.
    const viewport = window.visualViewport
    const body = document.querySelector('.modal-body')
    const amount = body.querySelector('input[aria-label="Monto"]')
    const merchant = body.querySelector('input[aria-label="Comercio"]')
    body.scrollTop = 0
    amount.focus({ preventScroll: true })
    const height = viewport.height
    let result
    try {
      Object.defineProperty(viewport, 'height', { configurable: true, value: height - 300 })
      Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 30 })
      viewport.dispatchEvent(new Event('resize'))
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      const field = merchant.getBoundingClientRect()
      const visible = body.getBoundingClientRect()
      result = {
        scrollTop: body.scrollTop,
        bodyHeight: body.clientHeight,
        fieldTop: Math.round(field.top - visible.top),
        fieldOverflow: Math.round(field.bottom - visible.bottom),
        active: document.activeElement?.getAttribute('aria-label'),
      }
    } finally {
      delete viewport.height
      delete viewport.offsetTop
      viewport.dispatchEvent(new Event('resize'))
      await new Promise(requestAnimationFrame)
    }
    return result
  })()`)
  check(
    'Móvil: con el teclado abierto el siguiente campo queda a la vista',
    accessoryNudge.scrollTop > 0 && accessoryNudge.fieldTop >= -1 && accessoryNudge.fieldOverflow <= 1,
    JSON.stringify(accessoryNudge)
  )
  await clickElement(byAriaLabel('Categoría'))
  const mobileSelector = '.search-select-sheet .modal-panel'
  await waitFor('selector móvil abierto', `!!document.querySelector('${mobileSelector}')`)
  await evaluate(`Promise.all(document.querySelector('${mobileSelector}').getAnimations().map(animation => animation.finished))`)
  const selectorSurface = await evaluate(`(() => {
    const panel = document.querySelector('${mobileSelector}')
    const r = panel.getBoundingClientRect()
    const style = getComputedStyle(panel)
    const movement = document.querySelector('.movement-form').closest('.modal-panel')
    return {
      bottomAligned: Math.abs(r.bottom - visualViewport.height - visualViewport.offsetTop) < 2,
      gripVisible: panel.querySelector('.sheet-grip span').offsetWidth > 0,
      squircle: ['squircle', 'superellipse(2)'].includes(style.getPropertyValue('corner-top-left-shape')) ||
        style.clipPath.startsWith('shape('),
      cornerShape: style.getPropertyValue('corner-top-left-shape'),
      clipPath: style.clipPath,
      matchingBackground: style.backgroundColor === getComputedStyle(movement).backgroundColor,
      movementInert: movement.closest('.modal-layer').inert,
    }
  })()`)
  check('Móvil: el selector comparte el tirador, el squircle y el anclaje inferior',
    selectorSurface.bottomAligned && selectorSurface.gripVisible && selectorSurface.squircle &&
      selectorSurface.matchingBackground && selectorSurface.movementInert,
    JSON.stringify(selectorSurface))
  check('Móvil: la búsqueda y la lista se ajustan al teclado y recuperan el alto al cerrarlo', await evaluate(`(async () => {
    const viewport = window.visualViewport
    const panel = document.querySelector('${mobileSelector}')
    const input = panel.querySelector('input')
    const body = panel.querySelector('.modal-body')
    const height = viewport.height
    const originalHeight = panel.offsetHeight
    const nextFrame = () => new Promise(requestAnimationFrame)
    input.focus({ preventScroll: true })
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'No coincide')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextFrame()
    let fits
    try {
      Object.defineProperty(viewport, 'height', { configurable: true, value: height - 250 })
      Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 20 })
      viewport.dispatchEvent(new Event('resize'))
      await nextFrame()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      fits = Math.abs(panel.getBoundingClientRect().bottom - (height - 230)) < 2 &&
        body.clientHeight > 0 && input.getBoundingClientRect().bottom <= body.getBoundingClientRect().top &&
        document.activeElement === input
    } finally {
      delete viewport.height
      delete viewport.offsetTop
      viewport.dispatchEvent(new Event('resize'))
      await nextFrame()
    }
    // Las listas cortas ajustan su alto a los resultados. Restituye la misma lista para comparar.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextFrame()
    return fits && panel.offsetHeight === originalHeight
  })()`))
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 12, y: 35, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 12, y: 35, button: 'left', clickCount: 1 })
  check('Móvil: el fondo bloquea los toques mientras el selector se cierra', await evaluate(`(() => {
    const selector = document.querySelector('.search-select-sheet')
    return !!selector?.querySelector('[data-exiting]') &&
      selector.contains(document.elementFromPoint(12, 35)) &&
      !document.activeElement.matches('input')
  })()`))
  await waitFor('selector móvil cerrado', `!document.querySelector('.search-select-sheet')`)
  check('Móvil: el formulario recupera la interacción al cerrar su selector', await evaluate(`
    !document.querySelector('.movement-form').closest('.modal-layer').inert &&
    document.body.classList.contains('modal-scroll-locked')
  `))
  await clickElement(byAriaLabel('Categoría'))
  const categoryOption = `document.querySelector('.search-select-sheet [role="option"][aria-label="Despensa de prueba"]')`
  await waitFor('categoría de prueba', `!!${categoryOption}`)
  check('Categorías: el selector único muestra etiquetas completas y omite las archivadas', await evaluate(`
    !!document.querySelector('.search-select-sheet [role="option"][aria-label="Ocio · Suscripciones"]') &&
    !document.querySelector('.search-select-sheet [role="option"][aria-label="Compras anteriores"]')
  `))
  await evaluate(`Promise.all(document.querySelector('${mobileSelector}').getAnimations().map(animation => animation.finished))`)
  await clickElement(categoryOption)
  await waitFor('categoría seleccionada y hoja cerrada', `
    !document.querySelector('.search-select-sheet') &&
    (${byAriaLabel('Categoría')}).textContent.includes('Despensa de prueba')
  `)
  const conceptAfterCategory = await evaluate(`(() => {
    const form = document.querySelector('.movement-form')
    const body = form.closest('.modal-body')
    const concept = form.querySelector('[aria-label="Concepto"]')
    const panel = form.closest('.modal-panel')
    const trigger = form.querySelector('[aria-label="Categoría"]')
    body.scrollTop += concept.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom + 16
    const baseline = [body.scrollTop, panel.getBoundingClientRect().top, scrollY]
    concept.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, pointerType: 'touch' }))
    const focusedTrigger = document.activeElement === trigger
    const click = new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true })
    concept.dispatchEvent(click)
    return {
      stayedPut: baseline.every((value, index) =>
        value === [body.scrollTop, panel.getBoundingClientRect().top, scrollY][index]),
      focusedConcept: document.activeElement === concept && click.defaultPrevented,
      focusedTrigger,
    }
  })()`)
  check('Móvil: al elegir categoría, tocar Concepto enfoca sin desplazar la hoja antes del teclado',
    conceptAfterCategory.stayedPut && conceptAfterCategory.focusedConcept && !conceptAfterCategory.focusedTrigger,
    JSON.stringify(conceptAfterCategory))
  const adjacentFields = await evaluate(`(async () => {
    const viewport = window.visualViewport
    const body = document.querySelector('.movement-form').closest('.modal-body')
    const amount = body.querySelector('[aria-label="Monto"]')
    const merchant = body.querySelector('[aria-label="Comercio"]')
    const concept = body.querySelector('[aria-label="Concepto"]')
    const isVisible = element => {
      const field = element.getBoundingClientRect()
      const area = body.getBoundingClientRect()
      return field.top >= area.top - 1 && field.bottom <= area.bottom + 1
    }
    const nextFrame = () => new Promise(requestAnimationFrame)
    try {
      const height = viewport.height
      Object.defineProperty(viewport, 'height', { configurable: true, value: height - 300 })
      viewport.dispatchEvent(new Event('resize'))
      await nextFrame()
      amount.focus({ preventScroll: true })
      body.scrollTop = 0
      merchant.focus({ preventScroll: true })
      await new Promise(resolve => setTimeout(resolve, 500))
      const forward = isVisible(merchant) && isVisible(concept)
      concept.focus({ preventScroll: true })
      await new Promise(resolve => setTimeout(resolve, 500))
      return { forward, backward: isVisible(concept) && isVisible(merchant) }
    } finally {
      document.activeElement.blur()
      delete viewport.height
      viewport.dispatchEvent(new Event('resize'))
      await nextFrame()
    }
  })()`)
  check('Móvil: los campos contiguos quedan visibles al avanzar por el formulario',
    adjacentFields.forward && adjacentFields.backward, JSON.stringify(adjacentFields))
  check('Móvil: la fecha queda visible al desplazar el formulario y Guardar sigue a mano', await evaluate(`(() => {
    const body = document.querySelector('.modal-body')
    body.scrollTop = body.scrollHeight
    const date = body.querySelector('input[type="date"]').getBoundingClientRect()
    const footer = document.querySelector('.modal-footer').getBoundingClientRect()
    const note = body.querySelector('textarea').getBoundingClientRect()
    return note.bottom + 16 <= footer.top + 1 && body.scrollTop > 0 && date.top >= body.getBoundingClientRect().top &&
      date.bottom <= footer.top + 1 && footer.bottom <= innerHeight + 1
  })()`))
  check('Móvil: el teclado libera espacio y conserva el fondo y el foco', await evaluate(`(async () => {
    const viewport = window.visualViewport
    const form = document.querySelector('.movement-form')
    const button = document.querySelector('[aria-label="Agregar movimiento"]')
    const amount = form.querySelector('input[aria-label="Monto"]')
    const panel = form.closest('.modal-panel')
    const backdrop = document.querySelector('.modal-backdrop')
    const originalBackdrop = backdrop.getBoundingClientRect()
    const shell = document.querySelector('.app-shell')
    const screen = shell.querySelector('.screen-content')
    const originalShell = shell.getBoundingClientRect()
    const screenTop = screen.getBoundingClientRect().top
    const documentScroll = window.scrollY
    const hasFlushBottom = () => getComputedStyle(panel).paddingBottom === '0px' &&
      getComputedStyle(panel).borderBottomWidth === '0px'
    const height = viewport.height
    const padding = parseFloat(getComputedStyle(form).paddingBottom)
    amount.focus()
    const visibleOnFocus = button.getClientRects().length > 0 && hasFlushBottom()
    let hiddenWithKeyboard
    let revealedNext
    let steadyBackdrop
    let continuousSurface
    try {
      Object.defineProperty(viewport, 'height', { configurable: true, value: height - 240 })
      Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 30 })
      viewport.dispatchEvent(new Event('resize'))
      await new Promise(requestAnimationFrame)
      const resizedBackdrop = backdrop.getBoundingClientRect()
      steadyBackdrop = resizedBackdrop.top === originalBackdrop.top && resizedBackdrop.bottom === originalBackdrop.bottom &&
        panel.getBoundingClientRect().top >= 30
      const surface = getComputedStyle(panel, '::after')
      continuousSurface = surface.content === '""' && surface.backgroundColor === getComputedStyle(panel).backgroundColor &&
        parseFloat(surface.height) >= 240 && surface.pointerEvents === 'none' && getComputedStyle(panel).overflowY === 'visible'
      hiddenWithKeyboard = button.getClientRects().length === 0 && getComputedStyle(form).paddingBottom === '0px' &&
        hasFlushBottom()
      const body = form.parentElement
      hiddenWithKeyboard &&= getComputedStyle(body).paddingBottom === '0px'
      const merchant = form.querySelector('input[aria-label="Comercio"]')
      body.scrollTop = body.scrollHeight
      const outside = merchant.getBoundingClientRect().bottom < body.getBoundingClientRect().top
      amount.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      // El modal revela el campo con scroll animado dentro de su propio cuerpo.
      const deadline = performance.now() + 1200
      let field = merchant.getBoundingClientRect()
      let visible = body.getBoundingClientRect()
      while (!(field.top >= visible.top - 1 && field.bottom <= visible.bottom + 1) &&
             performance.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 30))
        field = merchant.getBoundingClientRect()
        visible = body.getBoundingClientRect()
      }
      revealedNext = outside && document.activeElement === merchant && field.top >= visible.top - 1 &&
        field.bottom <= visible.bottom + 1
    } finally {
      delete viewport.height
      delete viewport.offsetTop
      viewport.dispatchEvent(new Event('resize'))
      await new Promise(requestAnimationFrame)
    }
    const restored = button.getClientRects().length > 0 && parseFloat(getComputedStyle(form).paddingBottom) === padding
    const keptFocus = document.activeElement.getAttribute('aria-label') === 'Comercio'
    const currentShell = shell.getBoundingClientRect()
    const fixedBackground = shell.inert && getComputedStyle(shell).position === 'fixed' &&
      currentShell.top === originalShell.top && currentShell.height === originalShell.height &&
      screen.getBoundingClientRect().top === screenTop && window.scrollY === documentScroll
    document.activeElement.blur()
    return padding > 0 && visibleOnFocus && hiddenWithKeyboard && revealedNext && restored && keptFocus &&
      steadyBackdrop && continuousSurface && fixedBackground
  })()`))
  check('Móvil: el foco no desplaza el documento detrás del modal', await evaluate(`(() => {
    // iOS Safari hace scrolleable el documento al enfocar un input; el modal lo
    // fija y lo devuelve a su sitio en el mismo evento (WebKit #191204/#299084).
    const locked = document.body.classList.contains('modal-scroll-locked') &&
      getComputedStyle(document.body).position === 'fixed'
    window.scrollTo(0, 120)
    const documentStill = window.scrollY === 0
    const concept = document.querySelector('input[aria-label="Concepto"]')
    concept.focus({ preventScroll: true })
    return locked && documentStill && window.scrollY === 0
  })()`))
  const merchantHistoryInput = '[role="dialog"] input[aria-label="Comercio"]'
  await evaluate(`document.querySelector(${JSON.stringify(merchantHistoryInput)}).focus({ preventScroll: true })`)
  await send('Input.insertText', { text: 'compra de pr' })
  const merchantOption = `document.querySelector('[role="dialog"] [role="listbox"] [role="option"]')`
  check('Historial: Comercio sugiere una coincidencia guardada', await evaluate(
    `${merchantOption}?.textContent === 'Compra de prueba'`
  ))
  check('Historial: el menú tiene elevación, curvas y animación de entrada', await evaluate(`(() => {
    const item = ${merchantOption}
    if (!item) return false
    const menu = getComputedStyle(item.parentElement)
    return menu.boxShadow !== 'none' && menu.animationName === 'popover-in'
      && menu.borderRadius === menu.getPropertyValue('--curve-control').trim()
      && getComputedStyle(item).borderRadius === menu.getPropertyValue('--curve-compact').trim()
  })()`))
  await clickElement(merchantOption)
  check('Historial: elegir la sugerencia rellena Comercio y cierra la lista', await evaluate(
    `document.querySelector(${JSON.stringify(merchantHistoryInput)}).value === 'Compra de prueba' && !(${merchantOption})`
  ))
  check('Duplicados: avisa, solicita confirmación y conserva el borrador al cancelar', await evaluate(`(async () => {
    const panel = document.querySelector('.modal-panel')
    const set = (label, value) => {
      const input = panel.querySelector('input[aria-label="' + label + '"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const next = () => new Promise(requestAnimationFrame)
    const confirm = window.confirm
    let prompt = ''
    try {
      window.confirm = message => { prompt = message; return false }
      set('Fecha', panel.querySelector('input[type=date]').value.slice(0, 7) + '-01')
      set('Monto', '125')
      await next()
      const warning = panel.querySelector('[role=alert]')?.innerText.includes('Posible duplicado')
      set('Comercio', 'Otra compra')
      set('Monto', '50')
      await next()
      const alert = panel.querySelector('[role=alert]')
      const high = alert?.innerText.includes('Muy probable duplicado') &&
        alert.querySelector('a')?.pathname === '/movimientos/smoke-card-2'
      if (high) panel.querySelector('[aria-label="Agregar movimiento"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await next()
      const retained = panel.isConnected && panel.querySelector('input[aria-label="Monto"]').value === '50'
      set('Monto', '999')
      await next()
      return warning && high && retained && prompt.includes('Guardar de todas formas') && !panel.querySelector('[role=alert]')
    } finally {
      window.confirm = confirm
    }
  })()`))
  const grip = await evaluate(`(() => {
    document.querySelector('input[aria-label="Monto"]').focus({ preventScroll: true })
    const r = document.querySelector('.sheet-header').getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [grip] })
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: grip.x, y: grip.y + 105 }] })
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  check('Móvil: la hoja suelta el foco al iniciar la salida', await evaluate(`(() => {
    const panel = document.querySelector('.modal-panel')
    const animation = panel?.getAnimations()[0]
    const transform = animation?.effect.getKeyframes().at(-1).transform ?? ''
    const distance = parseFloat(transform.replace('translateY(', ''))
    const backdrop = document.querySelector('.modal-backdrop')
    return !!panel && !panel.contains(document.activeElement) && distance >= panel.offsetHeight - 1 &&
      getComputedStyle(backdrop).animationName === 'backdrop-out'
  })()`))
  await waitFor('cierre con gesto', `!document.querySelector('[role="dialog"]')`)
  check('Móvil: deslizar la cabecera cierra la hoja y desbloquea la pantalla', await evaluate(
    `!document.querySelector('.app-shell').inert && !document.querySelector('[data-movement-open]')`
  ))
  await sleep(300)

  for (const label of ['Filtros', 'Elegir periodo']) {
    await clickElement(byAriaLabel(label))
    const dialog = `document.querySelector('.modal-panel[aria-label="${label}"]')`
    await waitFor(`hoja de ${label}`, `!!${dialog}`)
    check(`Móvil: ${label} comparte la transición del formulario y el tirador`, await evaluate(`(() => {
      const panel = ${dialog}
      return panel.querySelector('.sheet-grip span').offsetWidth > 0 &&
        panel.getAnimations()[0]?.effect.getKeyframes()[0].transform === 'translateY(100%)'
    })()`))
    await evaluate(`Promise.all(${dialog}.getAnimations().map(animation => animation.finished))`)
    if (label === 'Elegir periodo') {
      await clickElement(`Array.from(${dialog}.querySelectorAll('.is_Text')).find(el => el.textContent === 'Este mes')`)
    } else {
      await escapeKey()
    }
    check(`Móvil: ${label} inicia la salida antes de desmontarse`, await evaluate(`
      !!${dialog}?.closest('.modal-overlay[data-exiting]')
    `))
    await waitFor(`cierre de ${label}`, `!${dialog}`)
  }

  // ── 9c. Fechas dentro de los grupos de movimientos ─────────────
  const monthHeader = `document.querySelector('[role="button"][aria-label^="Contraer "][aria-controls]')`
  const periodHeader = `document.querySelector('[aria-label^="Contraer periodo con corte "]')`
  const checkMovementDays = async (header, scope, countsByDay, expectedTotal) => {
    await waitFor(`movimientos agrupados por ${scope}`, `!!(${header})`)
    check(`Móvil: ${scope} muestra el total y tarjetas diarias compactas sin sombra`, await evaluate(`(() => {
      const button = ${header}
      if (!button.innerText.includes(${JSON.stringify(expectedTotal)})) return false
      const group = button.parentElement
      const content = document.getElementById(button.getAttribute('aria-controls'))
      if (content !== button.nextElementSibling || parseFloat(getComputedStyle(group).borderLeftWidth) !== 0) return false
      const contentStyle = getComputedStyle(content)
      if (parseFloat(contentStyle.paddingLeft) !== 0 || parseFloat(contentStyle.paddingTop) !== 0) return false
      const bounds = button.getBoundingClientRect()
      if (Math.abs(content.getBoundingClientRect().top - bounds.bottom - 16) >= 1) return false
      const dates = [...content.querySelectorAll('[role="heading"] time[datetime]')]
      if (dates.length !== ${countsByDay.length} || dates.some((date, index) => index > 0 && date.dateTime >= dates[index - 1].dateTime)) return false
      const firstList = dates[0].parentElement.nextElementSibling
      if (Math.abs(dates[1].parentElement.getBoundingClientRect().top - firstList.getBoundingClientRect().bottom - 16) >= 1) return false
      const [countId, summaryId] = button.getAttribute('aria-describedby').split(' ')
      const title = document.getElementById(countId).previousElementSibling
      const summary = document.getElementById(summaryId)
      const chevron = button.querySelector('svg')
      if (Math.abs(title.getBoundingClientRect().left - dates[0].getBoundingClientRect().left) >= 1 ||
          chevron.getBoundingClientRect().left <= summary.getBoundingClientRect().right) return false
      const weekdays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
      return dates.every((date, index) => {
        const heading = date.parentElement
        const list = heading.nextElementSibling
        const rows = [...list.querySelectorAll('a[href^="/movimientos/"]')]
        const [year, month, day] = date.dateTime.split('-').map(Number)
        const weekday = weekdays[new Date(year, month - 1, day).getDay()]
        const listBounds = list.getBoundingClientRect()
        return list.getAttribute('aria-labelledby') === heading.id &&
          Math.abs(listBounds.left - bounds.left) < 1 && Math.abs(listBounds.right - bounds.right) < 1 &&
          heading.getBoundingClientRect().bottom < listBounds.top &&
          date.textContent.startsWith(weekday + ', ' + day + ' ') &&
          date.textContent.endsWith(' ' + year) &&
          rows.length === ${JSON.stringify(countsByDay)}[index] &&
          getComputedStyle(list).boxShadow === 'none' &&
          rows.every(row => !row.innerText.includes(date.textContent) && row.getBoundingClientRect().height <= 64)
      })
    })()`))
    const groupId = await evaluate(`(${header}).getAttribute('aria-controls')`)
    await clickElement(header)
    check(`Móvil: al colapsar ${scope} también se ocultan sus días`, await evaluate(`
      !document.querySelector('[role="heading"] time[datetime]') &&
      !document.querySelector('.screen-scroll a[href^="/movimientos/smoke-"]')
    `))
    const expand = `document.querySelector('[aria-label^="Expandir "][aria-controls="${groupId}"]')`
    check(`Móvil: ${scope} conserva su total al colapsarse`, await evaluate(`
      (${expand})?.innerText.includes(${JSON.stringify(expectedTotal)})
    `))
    await clickElement(expand)
    await waitFor(`días visibles al expandir ${scope}`, `document.querySelectorAll('[role="heading"] time[datetime]').length === ${countsByDay.length}`)
  }

  const installmentRow = `document.querySelector('.screen-scroll a[href="/movimientos/smoke-msi"]')`
  const installmentDay = `(${installmentRow}).closest('[role="group"][aria-labelledby]').previousElementSibling.querySelector('time').dateTime`
  const hasInstallmentStyle = (showIcons = false) => evaluate(`(() => {
    const link = ${installmentRow}
    const row = link?.parentElement
    const icon = link?.querySelector('svg')
    const regular = document.querySelector('.screen-scroll a[href="/movimientos/smoke-card-3"]')
    const categoryIcon = regular?.querySelector('svg')
    const expenseAmount = regular?.firstElementChild.lastElementChild.firstElementChild
    const amount = link?.firstElementChild.lastElementChild.firstElementChild
    if (!amount || !expenseAmount || !icon || !categoryIcon) return false
    const style = getComputedStyle(row)
    const swatch = document.createElement('span')
    swatch.style.color = document.documentElement.dataset.appearance === 'light'
      ? 'var(--installmentSurface)' : 'color-mix(in srgb, var(--credit) 5%, transparent)'
    row.appendChild(swatch)
    const expectedColor = getComputedStyle(swatch).color
    swatch.remove()
    return style.borderLeftColor === 'rgba(0, 0, 0, 0)' &&
      style.backgroundColor === expectedColor && style.borderRadius === '0px' &&
      (icon.getBoundingClientRect().width > 0) === ${showIcons} &&
      (categoryIcon.getBoundingClientRect().width > 0) === ${showIcons} &&
      icon.innerHTML === categoryIcon.innerHTML &&
      getComputedStyle(icon).color === getComputedStyle(categoryIcon).color &&
      getComputedStyle(amount).color === getComputedStyle(expenseAmount).color &&
      Math.abs(row.getBoundingClientRect().width - row.parentElement.clientWidth) < 1
  })()`)
  await checkMovementDays(monthHeader, 'Mes', [1, 1, 3], '-$395.00')
  const chooseSort = async (label) => {
    await clickElement(byAriaLabel('Ordenar movimientos'))
    const panel = `document.querySelector('.modal-panel[aria-label="Ordenar movimientos"]')`
    await waitFor('ordenamiento abierto', `!!(${panel})`)
    await evaluate(`Promise.all((${panel}).getAnimations().map(animation => animation.finished))`)
    await clickElement(byAriaLabel(label))
    await waitFor('ordenamiento cerrado', `!(${panel})`)
  }
  const rowOrder = () => evaluate(`[...document.querySelectorAll('.screen-scroll a[href^="/movimientos/smoke-"]')]
    .map(row => row.pathname.split('smoke-')[1]).join(',')`)
  await chooseSort('Monto · De menor a mayor')
  check('Monto ascendente entre días, con parcialidad', await rowOrder() === 'card-1,card-2,card-3,msi,payment')
  await chooseSort('Monto · De mayor a menor')
  check('Monto descendente entre días, con parcialidad', await rowOrder() === 'payment,msi,card-3,card-2,card-1')
  await chooseSort('Fecha · Más antiguos primero')
  check('Fecha ascendente', (await rowOrder()).endsWith('card-3,msi'))
  await chooseSort('Fecha · Más recientes primero')
  check('Fecha descendente', (await rowOrder()).startsWith('msi,card-3'))
  const dueDate = await evaluate(installmentDay)
  check('MSI en Meses: la parcialidad se agrupa por vencimiento', await evaluate(`
    (${installmentRow}).innerText.includes('MSI 2/2') && Number(${installmentDay}.slice(-2)) >= 20
  `))
  check('MSI en Meses: la etiqueta va debajo del título y después del autor', await evaluate(`(() => {
    const row = ${installmentRow}
    const badge = [...row.querySelectorAll('span')].find((element) => element.textContent.trim() === 'MSI 2/2')
    const titleLine = badge?.parentElement.parentElement.previousElementSibling
    const author = row.querySelector('[aria-label^="Registrado por "]')
    return !!titleLine && !!author && badge.parentElement === badge.parentElement.parentElement.lastElementChild &&
      badge.getBoundingClientRect().top >= titleLine.getBoundingClientRect().bottom &&
      Boolean(author.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING)
  })()`))
  check('Móvil: muestra el nombre completo del autor y omite la etiqueta Cubierta', await evaluate(`(() => {
    const row = ${installmentRow}
    const author = row.querySelector('[aria-label="Registrado por Usuario de Prueba"]')
    return author?.innerText.trim() === 'Usuario de Prueba' && !row.innerText.includes('Cubierta')
  })()`))
  check('MSI en Meses: oculta el icono en móvil y conserva el color de gasto', await hasInstallmentStyle())
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  try {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
    const headerCenter = await evaluate(`(() => {
      const header = ${monthHeader}
      header.scrollIntoView({ block: 'center' })
      const box = header.getBoundingClientRect()
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...headerCenter })
    await waitFor('cursor sobre el encabezado', `(${monthHeader}).matches(':hover')`)
    check('Móvil: el encabezado y su sección mantienen el fondo al pasar el cursor', await evaluate(`(() => {
      const header = ${monthHeader}
      return [header, header.parentElement].every(element =>
        getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)')
    })()`))
  } finally {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  }
  await clickElement(byAriaLabel('Filtros'))
  await waitFor('filtros abiertos', `!!document.querySelector('.modal-panel[aria-label="Filtros"]')`)
  await evaluate(`Promise.all(document.querySelector('.modal-panel[aria-label="Filtros"]').getAnimations().map(animation => animation.finished))`)
  await clickElement(byAriaLabel('Ocultar MSI'))
  await waitFor('total sin MSI', `!(${installmentRow}) && (${monthHeader}).innerText.includes('-$295.00')`)
  await clickElement(byAriaLabel('Incluir MSI'))
  await waitFor('total con MSI', `!!(${installmentRow}) && (${monthHeader}).innerText.includes('-$395.00')`)
  await clickElement(`document.querySelector('.modal-panel[aria-label="Filtros"] [aria-label="Método de pago"]')`)
  await waitFor('selector de método abierto', `!!document.querySelector('.search-select-sheet')`)
  await evaluate(`Promise.all(document.querySelector('.search-select-sheet .modal-panel').getAnimations().map(animation => animation.finished))`)
  await clickElement(`document.querySelector('.search-select-sheet [role="option"][aria-label="Tarjeta de prueba"]')`)
  await escapeKey()
  await waitFor('selector de método cerrado', `!document.querySelector('.search-select-sheet')`)
  await escapeKey()
  await waitFor('filtros cerrados', `!document.querySelector('.modal-panel[aria-label="Filtros"]')`)
  await checkMovementDays(periodHeader, 'Periodo de tarjeta', [2, 2], '-$270.00')
  check('Filtros: el contador sobresale sin quedar dentro del recorte del botón', await evaluate(`(() => {
    const button = document.querySelector('[aria-label="Filtros"][role="button"]')
    const badge = button?.parentElement.querySelector('.filter-count')
    if (!badge || badge.closest('.field-control')) return false
    const control = button.getBoundingClientRect()
    const count = badge.getBoundingClientRect()
    return count.top < control.top && count.right > control.right &&
      getComputedStyle(badge).pointerEvents === 'none'
  })()`))
  check('MSI en Periodos: usa el día de corte y muestra el vencimiento en el encabezado del periodo', await evaluate(`
    ${installmentDay} === ${JSON.stringify(dueDate.slice(0, 8) + '15')} &&
    (${installmentRow}).closest('[role="group"][aria-labelledby]').querySelector('a[href="/movimientos/smoke-card-3"]') &&
    (${installmentRow}).innerText.includes('MSI 2/2') &&
    (${periodHeader}).innerText.includes('Pago ${Number(dueDate.slice(-2))} ') &&
    !(${installmentRow}).innerText.includes('Vence')
  `))
  check('MSI en Periodos: oculta el icono en móvil y conserva el fondo de ancho completo', await hasInstallmentStyle())
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  check('MSI en Periodos: muestra el mismo icono de categoría que un gasto en escritorio', await hasInstallmentStyle(true))
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 600, deviceScaleFactor: 2, mobile: true })
  check('MSI en Periodos: comparte el separador y la alineación con una fila común', await evaluate(`(() => {
    const row = (${installmentRow}).parentElement
    const regular = row.previousElementSibling
    const bounds = row.getBoundingClientRect()
    const regularBounds = regular.getBoundingClientRect()
    const swatch = document.createElement('span')
    swatch.style.color = 'color-mix(in srgb, var(--credit) 14%, transparent)'
    row.appendChild(swatch)
    const expectedColor = getComputedStyle(swatch).color
    swatch.remove()
    return !!regular.querySelector('a[href="/movimientos/smoke-card-3"]') &&
      Math.abs(bounds.top - regularBounds.bottom) < 1 &&
      bounds.left === regularBounds.left && bounds.right === regularBounds.right &&
      getComputedStyle(row).borderTopWidth === '1px' &&
      getComputedStyle(row).borderTopColor === expectedColor &&
      getComputedStyle(row.parentElement).borderBottomColor === expectedColor
  })()`))

  const periodPicker = `document.querySelector('.modal-panel[aria-label="Elegir periodo"]')`
  await clickElement(byAriaLabel('Elegir periodo'))
  await waitFor('selector de rango abierto', `!!(${periodPicker})`)
  await evaluate(`Promise.all((${periodPicker}).getAnimations().map(animation => animation.finished))`)
  const cutoff = dueDate.slice(0, 8) + '15'
  await evaluate(`(() => {
    for (const label of ['Fecha inicial del rango', 'Fecha final del rango']) {
      const input = (${periodPicker}).querySelector('input[aria-label="' + label + '"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(cutoff)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })()`)
  await clickElement(`Array.from((${periodPicker}).querySelectorAll('.is_Text')).find(el => el.textContent === 'Aplicar rango')`)
  await waitFor('selector de rango cerrado', `!(${periodPicker})`)
  check('Periodos: un rango de un día incluye el ciclo completo de ese corte y muestra su vencimiento', await evaluate(`
    (${periodHeader})?.innerText.includes('Pago ${Number(dueDate.slice(-2))} ') &&
    !!document.querySelector('.screen-scroll a[href="/movimientos/smoke-card-1"]') &&
    !!(${installmentRow})
  `))
  await clickElement(byAriaLabel('Filtros'))
  await waitFor('filtros abiertos para limpiar', `!!document.querySelector('.modal-panel[aria-label="Filtros"]')`)
  await evaluate(`Promise.all(document.querySelector('.modal-panel[aria-label="Filtros"]').getAnimations().map(animation => animation.finished))`)
  await clickElement(byAriaLabel('Limpiar filtros'))
  await escapeKey()
  await waitFor('filtros cerrados al limpiar', `!document.querySelector('.modal-panel[aria-label="Filtros"]')`)

  const chooseHistoryPreset = async (label) => {
    const dialog = `document.querySelector('.modal-panel[aria-label="Elegir periodo"]')`
    await clickElement(byAriaLabel('Elegir periodo'))
    await waitFor('selector de periodo abierto', `!!(${dialog})`)
    await evaluate(`Promise.all((${dialog}).getAnimations().map(animation => animation.finished))`)
    await clickElement(`Array.from((${dialog}).querySelectorAll('.is_Text')).find(el => el.textContent === ${JSON.stringify(label)})`)
    await waitFor('selector de periodo cerrado', `!(${dialog})`)
  }

  const summarySelector = `document.querySelector('[aria-label="Resumen de movimientos"]')`
  await chooseHistoryPreset('Todo el historial')
  await waitFor('resumen de varios meses', `!!(${summarySelector}) && !!(${monthHeader})`)
  check('Móvil: el resumen general queda separado de los desplegables', await evaluate(`(() => {
    const summary = ${summarySelector}
    const firstGroup = ${monthHeader}
    const totalBottom = summary.lastElementChild.getBoundingClientRect().bottom
    return summary.innerText.includes('6 movimientos + 2 parcialidades MSI') && summary.innerText.includes('-$515.00') &&
      firstGroup.getBoundingClientRect().top - totalBottom >= 31
  })()`))
  await chooseHistoryPreset('Mes pasado')
  check('MSI en Meses: la compra original indica el primer pago sin etiqueta de conteo', await evaluate(`(() => {
    const purchase = Array.from(document.querySelectorAll('.screen-scroll a[href="/movimientos/smoke-msi"]'))
      .find(row => row.innerText.includes('Compra a 2 MSI'))
    return purchase?.innerText.includes('1er pago') && !purchase.innerText.includes('No cuenta')
  })()`))
  await chooseHistoryPreset('Este mes')
  await waitFor('resumen oculto en un solo mes', `!(${summarySelector})`)

  // ── 9d. Desglosar desde el detalle en móvil ────────────────────
  const pendingRow = `document.querySelector('.screen-scroll a[href="/movimientos/smoke-payment"]')`
  await waitFor('movimiento pendiente', `!!(${pendingRow})`)
  check('Móvil: el importe ocupa el extremo derecho y la fila indica que está pendiente', await evaluate(`(() => {
    const link = ${pendingRow}
    const row = link.firstElementChild
    const payment = [...row.querySelectorAll('*')].find((el) => el.textContent === 'Efectivo')
    const rightPadding = parseFloat(getComputedStyle(row).paddingRight)
    return !!payment && /pendiente/i.test(row.innerText) && !row.querySelector('[role="button"]') &&
      Math.abs(row.getBoundingClientRect().right - payment.getBoundingClientRect().right - rightPadding) < 2
  })()`))
  const movementSearch = `document.querySelector('input[aria-label="Buscar movimiento"]')`
  const detailDialog = `document.querySelector('[role="dialog"][aria-label="Detalle del movimiento"]')`
  await clickElement(movementSearch)
  await send('Input.insertText', { text: 'Compra' })
  await waitFor('búsqueda de movimientos aplicada', `(${movementSearch}).value === 'Compra'`)
  await evaluate(`(${movementSearch}).blur()`)
  // Leer los archivos generados por la interfaz sin guardarlos en el equipo.
  await evaluate(`(() => {
    window.smokeFiles = {}
    window.captureExport = event => {
      const link = event.target.closest('a[download]')
      if (!link) return
      event.preventDefault()
      fetch(link.href).then(response => response.blob()).then(blob => {
        window.smokeFiles[link.download.split('.').pop()] = blob
      })
    }
    document.addEventListener('click', window.captureExport, true)
  })()`)
  for (const extension of ['xlsx', 'csv']) {
    await openMovementActions()
    await clickElement(byAriaLabel('Exportar movimientos'))
    const dialog = `document.querySelector('[role="dialog"][aria-label="Exportar movimientos"]')`
    await waitFor('exportación filtrada', `(${dialog})?.innerText.includes('«Compra»')`)
    await evaluate(`Promise.all((${dialog}).getAnimations().map(animation => animation.finished))`)
    if (extension === 'csv') await clickElement(byAriaLabel('CSV'))
    await clickElement(byAriaLabel(extension === 'csv' ? 'Descargar CSV' : 'Descargar Excel'))
    await waitFor('descarga de ' + extension, `window.smokeFiles.${extension}?.size > 0 && !(${dialog})`)
  }
  check('Exportación: CSV respeta la búsqueda y Excel genera un libro', await evaluate(`(async () => {
    document.removeEventListener('click', window.captureExport, true)
    const csv = await window.smokeFiles.csv.text()
    const xlsx = new Uint8Array(await window.smokeFiles.xlsx.arrayBuffer())
    return csv.includes('Compra de prueba') && !csv.includes('Otra fecha') && xlsx[0] === 80 && xlsx[1] === 75
  })()`))
  await evaluate(`(() => {
    const list = document.querySelector('.screen-scroll')
    list.scrollTop = 60
    window.smokeTabs = { list, search: ${movementSearch}, row: ${pendingRow}, top: list.scrollTop }
  })()`)
  await clickElement(byAriaLabel('Resumen'))
  await waitFor('Resumen visible', `location.pathname === '/' && document.querySelector('.screen-scroll').innerText.includes('Balance del mes')`)
  const weekCard = "document.querySelector('.screen-scroll .spend-week').closest('.spend-widget')"
  const weekHelp = `${weekCard}.querySelector('.ui-tooltip button')`
  const weekTip = `${weekCard}.querySelector('[role=tooltip]:popover-open')`
  await evaluate(`(${weekHelp}).scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await clickElement(weekHelp)
  check('Resumen: ayuda de cada indicador y explicación del acumulado semanal', await evaluate(`
    document.querySelectorAll('.screen-scroll .spend-widget .ui-tooltip button').length === 3 &&
    (${weekTip})?.innerText.includes('Cada barra') && (${weekTip}).getBoundingClientRect().right <= innerWidth
  `))
  await escapeKey()
  await waitFor('cerrar ayuda del indicador', `!(${weekTip})`)
  await clickElement(`${weekCard}.querySelector('.spend-details button')`)
  const weekDialog = `document.querySelector('[role=dialog][aria-label^="Gastos ·"]')`
  check('Resumen: el detalle semanal enlaza a los movimientos', await waitFor('cargos del día',
    `!!(${weekDialog})?.querySelector('a.transaction-link')`))
  await escapeKey()
  await waitFor('cerrar detalle semanal', `!(${weekDialog})`)
  const changeDayView = async label => {
    const option = byAriaLabel(label)
    await evaluate(`(${option}).scrollIntoView({ block: 'center', behavior: 'instant' })`)
    await clickElement(option)
    await waitFor(label, `(${option}).getAttribute('aria-pressed') === 'true'`)
  }
  check('Resumen: métricas sin ayudas', await evaluate("!document.querySelector('.balance-summary .ui-tooltip')"))
  await changeDayView('Esta semana')
  const firstDay = "document.querySelector('.screen-scroll .spend-week button')"
  await clickElement(firstDay)
  check('Resumen: selecciona un día de la semana actual', await evaluate(`(${firstDay}).getAttribute('aria-pressed') === 'true'`))
  await clickElement(firstDay)
  check('Resumen: vuelve al total semanal', await evaluate("!document.querySelector('.screen-scroll .spend-week [aria-pressed=true]')"))
  await changeDayView('Día del mes')
  await clickElement("document.querySelector('.screen-scroll .spend-month button')")
  check('Resumen: cuadrícula mensual sin desbordamiento y con gasto del día 1', await evaluate(`(() => {
    const grid = document.querySelector('.screen-scroll .spend-month')
    const now = new Date()
    const card = grid.closest('.spend-widget')
    return grid.children.length === new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() &&
      card.scrollWidth <= card.clientWidth + 1 && grid.firstElementChild.getAttribute('aria-pressed') === 'true' &&
      card.innerText.includes('$205.00')
  })()`))
  await changeDayView('% por día')
  const weekday = await evaluate(`(() => {
    const button = document.querySelector('.screen-scroll .spend-week button[aria-pressed=false]')
    button.scrollIntoView({ block: 'center', behavior: 'instant' })
    return button.getAttribute('aria-label')
  })()`)
  await clickElement(byAriaLabel(weekday))
  check('Resumen: permite seleccionar el día de la semana', await evaluate(`(${byAriaLabel(weekday)}).getAttribute('aria-pressed') === 'true'`))
  await evaluate(`document.querySelector('.screen-scroll .spend-category').scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await clickElement(`document.querySelector('.screen-scroll .spend-category')`)
  check('Resumen: desglose de categoría en móvil', await evaluate(`(() => {
    const chart = document.querySelector('.screen-scroll .spend-category[aria-expanded=true]')?.closest('.is_AppCard')
    return !!chart?.querySelector('a.transaction-link') && chart.scrollWidth <= chart.clientWidth + 1 &&
      !!chart.querySelector('circle[aria-pressed=true]') && document.querySelector('.spend-week i').parentElement.clientHeight > 0
  })()`))
  await clickElement(byAriaLabel('Movimientos'))
  await waitFor('vuelta a Movimientos desde Resumen', `location.pathname === '/movimientos' && document.querySelector('.screen-scroll').contains(${movementSearch})`)
  check('Móvil: al alternar pestañas conserva la lista, la búsqueda y el scroll', await evaluate(`(() => {
    const { list, search, row, top } = window.smokeTabs
    return top > 0 && document.querySelector('.screen-scroll') === list &&
      (${movementSearch}) === search && (${pendingRow}) === row && search.value === 'Compra' && Math.abs(list.scrollTop - top) < 2
  })()`))

  // En el viewport bajo, la barra flotante puede cubrir el final de la lista.
  await evaluate(`(() => {
    (${pendingRow}).scrollIntoView({ block: 'center' })
    const list = document.querySelector('.screen-scroll')
    window.smokeMovementOrigin = { list, top: list.scrollTop, size: history.length }
  })()`)
  await clickElement(pendingRow)
  await waitFor('detalle abierto en su ruta', `location.pathname === '/movimientos/smoke-payment' && !!(${detailDialog})`)
  check('Móvil: abrir el detalle agrega una entrada al historial', await evaluate(`
    history.length === window.smokeMovementOrigin.size + 1
  `))

  check('Móvil: Atrás retira el detalle sin reproducir la animación de cierre', await evaluate(`
    new Promise(resolve => {
      window.addEventListener('popstate', () => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(!(${detailDialog}))))
      }, { once: true })
      history.back()
    })
  `))
  await waitFor('vuelta a Movimientos', `location.pathname === '/movimientos' && !(${detailDialog})`)
  check('Móvil: Atrás conserva la búsqueda, la lista y su scroll', await evaluate(`(() => {
    const { list, top } = window.smokeMovementOrigin
    return document.querySelector('.screen-scroll') === list && Math.abs(list.scrollTop - top) < 2 &&
      (${movementSearch}).value === 'Compra'
  })()`))
  await evaluate('history.forward()')
  check('Móvil: Adelante reabre el detalle en su URL', await waitFor(
    'detalle reabierto desde el historial',
    `location.pathname === '/movimientos/smoke-payment' && !!(${detailDialog})`
  ))

  await evaluate(`Promise.all((${detailDialog}).getAnimations().map(animation => animation.finished))`)
  await clickElement(byAriaLabel('Cerrar detalle'))
  check('Móvil: Cerrar detalle vuelve a la entrada anterior', await waitFor(
    'cierre del detalle sin crear una entrada',
    `location.pathname === '/movimientos' && !(${detailDialog}) &&
      history.length === window.smokeMovementOrigin.size + 1`
  ))

  await evaluate('history.forward()')
  await waitFor('detalle reabierto para desglosar', `!!(${detailDialog})`)
  await evaluate(`Promise.all((${detailDialog}).getAnimations().map(animation => animation.finished))`)
  const breakdownAction = byAriaLabel('Desglosar operación')
  await waitFor('acción de desglose en el detalle', `!!(${breakdownAction})`)
  await clickElement(breakdownAction)
  check('Móvil: Desglosar abre el editor desde el detalle', await waitFor('editor de desglose', `!!(${byAriaLabel('Finalizar desglose')})`))
  await evaluate('history.back()')
  check('Móvil: Atrás desde el desglose vuelve a Movimientos y cierra los diálogos', await waitFor(
    'vuelta desde el desglose',
    `location.pathname === '/movimientos' && !document.querySelector('[role="dialog"]') &&
      !document.body.classList.contains('modal-scroll-locked') && document.body.style.overflow !== 'hidden'`
  ))

  await clickElement(byAriaLabel('Resumen'))
  const dashboardPayment = `document.querySelector('.upcoming-action[aria-label^="Ver periodo de Tarjeta de prueba"]')`
  await waitFor('botón del pago en Resumen', `!!(${dashboardPayment})`)
  await evaluate(`(${dashboardPayment}).scrollIntoView({ block: 'center' })`)
  const dashboardUrl = await evaluate('location.href')
  await clickElement(`(${dashboardPayment}).closest('.upcoming-row').querySelector('.upcoming-amount')`)
  const periodDetail = `document.querySelector('[role="dialog"][aria-label="Detalle del periodo"]')`
  check('Resumen: pulsar el importe abre el periodo pendiente sin navegar', await waitFor('periodo pendiente',
    `location.href === ${JSON.stringify(dashboardUrl)} && (${periodDetail})?.innerText.includes('Tarjeta de prueba') &&
      !(${periodDetail}).innerText.includes('Total pagado')`))
  await escapeKey()
  await waitFor('volver al resumen', `!!(${dashboardPayment}) && !(${periodDetail})`)

  await clickElement(byAriaLabel('Calendario'))
  const firstCalendarDay = "document.querySelector('.calendar-day')"
  await waitFor('mes del calendario', `!!(${firstCalendarDay})`)
  const equalCalendarWeeks = `(() => {
    const heights = [...document.querySelectorAll('.calendar-week')].map(week => week.getBoundingClientRect().height)
    return heights.length > 1 && Math.max(...heights) - Math.min(...heights) < 1
  })()`
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  check('Calendario de escritorio: días uniformes que aprovechan el alto incluso con más contenido', await evaluate(`(() => {
    const days = [...document.querySelectorAll('.calendar-day, .calendar-adjacent-day')]
    const first = days[0].getBoundingClientRect()
    const uniform = height => days.every(day => {
      const rect = day.getBoundingClientRect()
      return Math.abs(rect.width - first.width) < 1 && Math.abs(rect.height - height) < 1
    })
    const month = document.querySelector('.calendar-month').getBoundingClientRect()
    const detail = document.querySelector('.calendar-day-details').getBoundingClientRect()
    if (!uniform(first.height) || first.height < 64 || Math.abs(month.bottom - detail.bottom) > 1 ||
        innerHeight - month.bottom > 32) return false
    const extra = document.createElement('span')
    extra.style.minHeight = first.width * 2 + 'px'
    days[0].append(extra)
    try {
      const expanded = days[0].getBoundingClientRect().height
      return Math.abs(expanded - first.height) < 1 && uniform(expanded)
    } finally {
      extra.remove()
    }
  })()`))
  check('Calendario de escritorio: cada semana está alineada con sus siete días', await evaluate(`(() => {
    const grid = document.querySelector('.calendar-grid')
    const days = [...grid.querySelectorAll('.calendar-day, .calendar-adjacent-day')]
    const weeks = [...grid.querySelectorAll('.calendar-week')]
    return weeks.every((week, index) => {
      const row = week.getBoundingClientRect()
      return days.slice(index * 7, index * 7 + 7).every(day => {
        const cell = day.getBoundingClientRect()
        return Math.abs(cell.top - row.top) < 1 && Math.abs(cell.height - row.height) < 1
      })
    })
  })()`))
  check('Calendario de escritorio: el mes completo cabe junto al detalle', await evaluate(`(() => {
    const layout = document.querySelector('.calendar-layout-grid').getBoundingClientRect()
    const month = document.querySelector('.calendar-month').getBoundingClientRect()
    const detail = document.querySelector('.calendar-day-details').getBoundingClientRect()
    const widths = [...document.querySelectorAll('.calendar-weekday')].map(day => day.getBoundingClientRect().width)
    const week = document.querySelector('.calendar-week').getBoundingClientRect()
    return month.bottom <= innerHeight && month.top >= 0 && detail.right <= layout.right + 1 &&
      detail.left >= month.right && widths.length === 7 && Math.max(...widths) - Math.min(...widths) < 1 &&
      week.width < Math.min(...widths)
  })()`))
  check('Calendario: números de semana a la derecha y encabezado con espacio vertical', await evaluate(`(() => {
    const weekday = document.querySelector('.calendar-weekday')
    const week = document.querySelector('.calendar-week')
    const sunday = document.querySelectorAll('.calendar-weekday')[6]
    const { paddingTop, paddingBottom, color } = getComputedStyle(weekday)
    return weekday.textContent === 'Lun' && week.getBoundingClientRect().left > sunday.getBoundingClientRect().right &&
      parseFloat(paddingTop) > 0 && parseFloat(paddingBottom) > 0 && getComputedStyle(week).color !== color
  })()`))
  check('Calendario: separadores visibles, contorno redondeado y semanas completas sin encabezado', await evaluate(`(() => {
    const grid = document.querySelector('.calendar-grid')
    const { gap, backgroundColor, borderTopLeftRadius } = getComputedStyle(grid)
    return gap === '1px' && parseFloat(borderTopLeftRadius) > 0 && !grid.textContent.includes('Sem.') &&
      backgroundColor !== 'rgba(0, 0, 0, 0)' && backgroundColor !== getComputedStyle(${firstCalendarDay}).backgroundColor &&
      grid.querySelectorAll('.calendar-day, .calendar-adjacent-day').length === grid.querySelectorAll('.calendar-week').length * 7
  })()`))
  check('Calendario: las fechas de los meses vecinos completan semanas y se muestran atenuadas', await evaluate(`(() => {
    const grid = document.querySelector('.calendar-grid')
    const dates = [...grid.querySelectorAll('.calendar-day, .calendar-adjacent-day')]
    const mutedColor = getComputedStyle(grid.querySelector('.calendar-week')).color
    const index = dates.indexOf(${firstCalendarDay})
    const first = new Date()
    first.setDate(1)
    const offset = (first.getDay() + 6) % 7
    return index === offset && dates.every((cell, slot) => {
      const date = new Date(first.getFullYear(), first.getMonth(), 1 - offset + slot)
      const adjacent = date.getMonth() !== first.getMonth()
      return cell.classList.contains('calendar-adjacent-day') === adjacent &&
        cell.querySelector('.calendar-day-number').textContent === String(date.getDate()) &&
        (!adjacent || getComputedStyle(cell).color === mutedColor)
    })
  })()`))
  check('Calendario de escritorio: oculta los puntos', await evaluate(`getComputedStyle(document.querySelector('.calendar-markers')).display === 'none'`))
  check('Calendario de escritorio: cada pago muestra la tarjeta y debajo su importe', await evaluate(`(() => {
    const pago = document.querySelector('.calendar-card-payment')
    if (!pago) return false
    const [nombre, importe] = pago.children
    return nombre.textContent.includes('Tarjeta de prueba') && importe.textContent.includes('$') &&
      nombre.getBoundingClientRect().height > 0 && importe.getBoundingClientRect().top >= nombre.getBoundingClientRect().bottom
  })()`))
  check('Calendario de escritorio: el nombre largo se acorta y conserva el texto completo', await evaluate(`(() => {
    const nombre = document.querySelector('.calendar-card-payment > strong')
    nombre.closest('.calendar-card-payment').style.width = '50px'
    const { textOverflow, whiteSpace } = getComputedStyle(nombre)
    const ok = textOverflow === 'ellipsis' && whiteSpace === 'nowrap' &&
      nombre.scrollWidth > nombre.clientWidth && nombre.title === nombre.textContent
    nombre.closest('.calendar-card-payment').style.removeProperty('width')
    return ok
  })()`))
  check('Calendario de escritorio: el nombre y el importe de un corte pagado se tachan', await evaluate(`(() => {
    const paid = document.querySelector('.calendar-card-payment[data-paid="true"]')
    const pending = document.querySelector('.calendar-card-payment:not([data-paid])')
    return paid?.closest('.calendar-day').getAttribute('aria-label').includes('Pagado') &&
      [...paid.children].every(item => getComputedStyle(item).textDecorationLine === 'line-through') &&
      !!pending && getComputedStyle(pending.firstElementChild).textDecorationLine === 'none'
  })()`))
  await clickElement(`document.querySelector('.calendar-card-payment[data-paid="true"]').closest('.calendar-day')`)
  const paidLink = `document.querySelector('.calendar-detail-row[data-paid="true"]')`
  await waitFor('pago en el detalle del día', `!!(${paidLink})`)
  check('Calendario: el pago tachado no suma al saldo pendiente', await evaluate(`(() => {
    const link = ${paidLink}
    return [...link.querySelectorAll('span')].every(item => getComputedStyle(item).textDecorationLine === 'line-through') &&
      link.closest('section').querySelector('.calendar-group-heading').innerText.includes('$0.00')
  })()`))
  check('Calendario: la fila interactiva del pago tiene esquinas redondeadas', await evaluate(`
    parseFloat(getComputedStyle(${paidLink}).borderTopLeftRadius) > 0
  `))
  const calendarUrl = await evaluate('location.href')
  await clickElement(paidLink)
  check('Calendario: el modal muestra el periodo pagado sin cambiar la URL', await waitFor('periodo pagado',
    `location.href === ${JSON.stringify(calendarUrl)} && !!(${calendarModal}) &&
      (${periodDetail})?.innerText.includes('Total pagado') && (${periodDetail}).innerText.includes('$100.00')`))
  await evaluate('history.back()')
  check('Calendario: al regresar conserva el día del pago', await waitFor('volver al día seleccionado', `!(${periodDetail}) && document.activeElement === (${paidLink})`))
  const dayWithPayment = `document.querySelector('.calendar-card-payment').closest('.calendar-day')`
  await clickElement(dayWithPayment)
  check('Calendario: el pago se distingue del fondo del día seleccionado', await evaluate(`(() => {
    const day = ${dayWithPayment}
    const dayStyle = getComputedStyle(day)
    const paymentStyle = getComputedStyle(day.querySelector('.calendar-card-payment'))
    return day.getAttribute('aria-pressed') === 'true' &&
      dayStyle.backgroundColor !== paymentStyle.backgroundColor &&
      dayStyle.borderTopColor === paymentStyle.color
  })()`))
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 600, deviceScaleFactor: 2, mobile: true })
  check('Calendario móvil: el punto de un pago registrado es hueco', await evaluate(`(() => {
    const paid = document.querySelector('.calendar-marker[data-paid="true"]')
    const pending = document.querySelector('.calendar-marker[data-concept="payment"]:not([data-paid])')
    if (!paid || !pending) return false
    const outline = getComputedStyle(paid)
    return outline.backgroundColor === 'rgba(0, 0, 0, 0)' && outline.boxShadow.includes('inset') &&
      getComputedStyle(pending).backgroundColor !== outline.backgroundColor
  })()`))
  check('Calendario móvil: todas las semanas tienen la misma altura', await evaluate(equalCalendarWeeks))
  check('Calendario móvil: muestra una barra en lugar del importe de gastos', await evaluate(`(() => {
    const day = ${firstCalendarDay}
    const bar = day.querySelector('.calendar-expense-track > span')
    return bar?.getBoundingClientRect().width > 0 && getComputedStyle(day.querySelector('.calendar-expense')).display === 'none'
  })()`))
  await clickElement(firstCalendarDay)
  const firstCalendarDayIsToday = await evaluate(`(${firstCalendarDay}).getAttribute('aria-current') === 'date'`)
  if (firstCalendarDayIsToday) await clickElement("document.querySelector('.calendar-day:not([aria-current=date])')")
  check('Calendario: hoy conserva el realce al seleccionar otra fecha', await evaluate(`(() => {
    const today = document.querySelector('.calendar-day[aria-current="date"]')
    if (!today) return false
    const selected = document.querySelector('.calendar-day[aria-pressed="true"]')
    const currentBadge = today.querySelector('.calendar-day-number')
    const otherBadge = [...document.querySelectorAll('.calendar-day')].find(day => day !== today)
      ?.querySelector('.calendar-day-number')
    return today !== selected && currentBadge && otherBadge &&
      currentBadge.offsetWidth === currentBadge.offsetHeight &&
      getComputedStyle(selected).backgroundColor === getComputedStyle(today).backgroundColor &&
      getComputedStyle(currentBadge).backgroundColor !== getComputedStyle(otherBadge).backgroundColor &&
      getComputedStyle(currentBadge).backgroundColor !== 'rgba(0, 0, 0, 0)'
  })()`))
  if (firstCalendarDayIsToday) await clickElement(firstCalendarDay)
  check('Calendario: suma los gastos del primer día', await hasText('$205.00', 'Compra con tarjeta', 'Compra de prueba'))
  const calendarMovement = `document.querySelector('.calendar-detail-groups a[href="/movimientos/smoke-payment"]')`
  await clickElement(calendarMovement)
  check('Calendario: consulta un movimiento sin desmontar el día', await waitFor('movimiento sobre el calendario',
    `!!(${detailDialog}) && (${firstCalendarDay}).getAttribute('aria-pressed') === 'true'`))
  await evaluate('history.back()')
  await waitFor('cerrar el movimiento del calendario', `!(${detailDialog}) && location.pathname === '/calendario'`)
  await evaluate(`(${firstCalendarDay}).focus()`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown' })
  check('Calendario: las flechas seleccionan y enfocan la semana siguiente', await waitFor('mismo día de la semana',
    "document.activeElement === document.querySelectorAll('.calendar-day')[7] && document.activeElement.getAttribute('aria-pressed') === 'true'"))
  await clickElement(firstCalendarDay)
  const calendarFits = `(() => {
    const screen = document.querySelector('.screen-scroll')
    const rect = selector => document.querySelector(selector).getBoundingClientRect()
    const month = rect('.calendar-month')
    const detail = rect('.calendar-day-details')
    const nav = rect('.primary-nav')
    return screen.scrollHeight <= screen.clientHeight + 1 && screen.scrollWidth <= screen.clientWidth + 1 &&
      month.bottom <= detail.top && detail.height >= 110 && detail.bottom <= nav.top &&
      rect('.movement-launcher').bottom <= month.top &&
      [...document.querySelectorAll('.calendar-day')].every(day => {
        const bounds = day.getBoundingClientRect()
        return bounds.height >= 28 && bounds.bottom <= month.bottom
      })
  })()`
  check('Calendario móvil: mes y detalle encima de la navegación sin desplazar la página', await evaluate(calendarFits))
  check('Calendario: un día con muchos movimientos solo desplaza la lista', await evaluate(`(() => {
    const list = document.querySelector('.calendar-detail-groups')
    const month = document.querySelector('.calendar-month')
    const heading = document.querySelector('.calendar-detail-heading')
    const top = month.getBoundingClientRect().top
    const dateTop = heading.getBoundingClientRect().top
    const extra = list.firstElementChild.cloneNode(true)
    list.append(extra)
    try {
      list.scrollTop = list.scrollHeight
      return list.scrollTop > 0 && month.getBoundingClientRect().top === top &&
        heading.getBoundingClientRect().top === dateTop && ${calendarFits}
    } finally {
      extra.remove()
      list.scrollTop = 0
    }
  })()`))
  for (let i = 0; i < 12 && !await evaluate("document.querySelectorAll('.calendar-week').length === 6"); i++) {
    await clickElement(byAriaLabel('Mes siguiente'))
  }
  check('Calendario móvil: las seis semanas caben con el detalle', await evaluate(`
    document.querySelectorAll('.calendar-week').length === 6 && ${equalCalendarWeeks} && ${calendarFits}
  `))
  await clickElement(byAriaLabel('Hoy'))
  await clickElement(firstCalendarDay)
  const expenseFilter = "[...document.querySelectorAll('label')].find(label => label.textContent.trim() === 'Gastos')?.querySelector('input')"
  await clickElement(expenseFilter)
  check('Calendario: ocultar gastos actualiza el detalle', await hasText('Sin actividad para los conceptos visibles.'))
  check('Calendario: ocultar gastos quita sus importes de la cuadrícula', await evaluate(`!document.querySelector('.calendar-expense')`))
  await clickElement(byAriaLabel('Mes siguiente'))
  await clickElement(byAriaLabel('Mes anterior'))
  check('Calendario: mantiene la selección de conceptos al cambiar de mes', await evaluate(`!(${expenseFilter}).checked`))
  await clickElement(expenseFilter)

  await clickElement(firstCalendarDay)
  const openDay = `document.querySelector('.calendar-day-details [aria-label^="Ver movimientos del"]')`
  await evaluate(`(${openDay}).scrollIntoView({ block: 'center' })`)
  await clickElement(openDay)
  await waitFor('movimientos del día', `location.pathname === '/movimientos' && !!(${pendingRow})`)
  check('Calendario: abre solo los movimientos del primer día', await evaluate(`
    !!document.querySelector('.screen-scroll a[href="/movimientos/smoke-card-1"]') &&
    !!document.querySelector('.screen-scroll a[href="/movimientos/smoke-card-2"]') &&
    !document.querySelector('.screen-scroll a[href="/movimientos/smoke-card-3"]')
  `))

  await clickElement(byAriaLabel('Más'))
  await waitFor('menú Más visible', `!!document.querySelector('[data-more-screen] > .screen-frame')`)
  await evaluate(`Promise.all(document.querySelector('[data-more-screen] > .screen-frame').getAnimations().map(animation => animation.finished))`)
  await clickElement(`document.querySelector('a[aria-label="Presupuestos"]')`)
  await waitFor('selector de resumen presupuestario', `!!(${byAriaLabel('Ver resumen por')})`)
  await clickElement(byAriaLabel('Ver resumen por'))
  await waitFor('clasificación disponible', `!!(${byAriaLabel('Presupuesto 50/30/20')})`)
  await evaluate(`Promise.all(document.querySelector('.search-select-sheet .modal-panel').getAnimations().map(animation => animation.finished))`)
  await clickElement(byAriaLabel('Presupuesto 50/30/20'))
  await waitFor('resumen de la clasificación visible', `!document.querySelector('.search-select-sheet') &&
    document.body.innerText.includes('Esenciales')`)
  check('Presupuestos: suma por grupo y muestra las categorías sin asignar', await hasText('Esenciales', '$190.00 gastado', 'Deseos', 'Sin asignar'))

  await clickElement(byAriaLabel('Más'))
  await waitFor('menú Más visible', `!!document.querySelector('[data-more-screen] > .screen-frame')`)
  await evaluate(`Promise.all(document.querySelector('[data-more-screen] > .screen-frame').getAnimations().map(animation => animation.finished))`)
  await clickElement(`document.querySelector('.screen-frame a[aria-label="Ajustes"]')`)
  await waitFor('ajustes visibles', `!!(${byAriaLabel('Categorías')})`)
  await clickElement(byAriaLabel('Categorías'))
  const leisureGroup = `document.querySelector('[role="group"][aria-label="Ocio"]')`
  await waitFor('grupo Ocio visible', `!!(${leisureGroup})`)
  check('Categorías: Gastos usa Otras e Ingresos muestra su lista directa', await evaluate(`(() => {
    const expense = document.querySelector('[aria-label="Categorías de gastos"] [role="group"][aria-label="Otras"]')
    const income = document.querySelector('[aria-label="Categorías de ingresos"]')
    return expense.innerText.includes('Despensa de prueba') && !expense.innerText.includes('Salario') &&
      income.innerText.includes('Salario') && !income.innerText.includes('Despensa de prueba') && !income.querySelector('[role="group"]') &&
      !expense.innerText.includes('Suscripciones')
  })()`))
  check('Categorías: el grupo contiene su lista, Editar y la acción Añadir al final', await evaluate(`(() => {
    const group = ${leisureGroup}
    return group.querySelector('[aria-label="Editar grupo Ocio"]')?.innerText === 'Editar' &&
      group.querySelector('[aria-label="Editar categoría Ocio · Suscripciones"]')?.innerText === 'Suscripciones' &&
      !!group.lastElementChild.querySelector('[aria-label="Añadir categoría a Ocio"]')
  })()`))
  const addToLeisure = byAriaLabel('Añadir categoría a Ocio')
  await evaluate(`(${addToLeisure}).scrollIntoView({ block: 'center' })`)
  await clickElement(addToLeisure)
  await waitFor('alta dentro del grupo', `!!(${categoryPanel})`)
  check('Categorías: el alta desde un grupo lo deja preseleccionado y evita el foco automático', await evaluate(`(() => {
    const panel = ${categoryPanel}
    return panel.querySelector('[aria-label="Grupo de la categoría"]')?.innerText.includes('Ocio') &&
      !panel.contains(document.activeElement)
  })()`))
  await escapeKey()
  await waitFor('cierre del alta del grupo', `!(${categoryPanel})`)
  const addIncome = byAriaLabel('Añadir categoría de ingresos')
  await evaluate(`(${addIncome}).scrollIntoView({ block: 'center' })`)
  await clickElement(addIncome)
  await waitFor('alta de ingreso desde su sección', `(${categoryPanel})?.innerText.includes('Categoría de ingresos')`)
  check('Ingresos: el alta no muestra un selector de grupo', await evaluate(`
    !(${categoryPanel}).querySelector('[aria-label="Grupo de la categoría"]')
  `))
  await escapeKey()
  await waitFor('cierre del alta de ingreso', `!(${categoryPanel})`)

  await send('Page.navigate', { url: `${BASE}/movimientos` })
  const periodButton = byAriaLabel('Elegir periodo')
  const filterPanel = `document.querySelector('.modal-panel[aria-label="Filtros"]')`
  const selectedExpense = `document.querySelector('.modal-panel [aria-label="Gastos"][aria-pressed="true"]')`
  await waitFor('movimientos tras volver desde ajustes', `!!(${periodButton}) && !!(${byAriaLabel('Filtros')})`)
  await clickElement(byAriaLabel('Periodo anterior'))
  const savedPeriod = await evaluate(`(${periodButton}).innerText`)
  await clickElement(byAriaLabel('Filtros'))
  await waitFor('filtros disponibles', `!!(${filterPanel})`)
  await evaluate(`Promise.all((${filterPanel}).getAnimations().map(animation => animation.finished))`)
  await clickElement(`document.querySelector('.modal-panel [aria-label="Gastos"]')`)
  await waitFor('filtro de gastos activo', `!!(${selectedExpense})`)
  await evaluate('window.smokeBeforeReload = true')
  await send('Page.reload')
  await waitFor('movimientos recargados', `!window.smokeBeforeReload && !!(${periodButton}) && !!(${byAriaLabel('Filtros')})`)
  check('Movimientos: conserva el periodo al recargar', await evaluate(`(${periodButton}).innerText === ${JSON.stringify(savedPeriod)}`))
  await clickElement(byAriaLabel('Filtros'))
  await waitFor('filtros abiertos tras recargar', `!!(${filterPanel})`)
  check('Movimientos: conserva el filtro de gastos al recargar', await evaluate(`!!(${selectedExpense})`))
  await evaluate(`Promise.all((${filterPanel}).getAnimations().map(animation => animation.finished))`)
  await clickElement(`document.querySelector('.modal-panel [aria-label="Limpiar filtros"]')`)
  await waitFor('filtro de gastos desactivado', `!(${selectedExpense})`)
  await evaluate('window.smokeBeforeReload = true')
  await send('Page.reload')
  await waitFor('movimientos recargados tras limpiar', `!window.smokeBeforeReload && !!(${byAriaLabel('Filtros')})`)
  await clickElement(byAriaLabel('Filtros'))
  await waitFor('filtros abiertos tras limpiar y recargar', `!!(${filterPanel})`)
  check('Movimientos: conserva la limpieza de filtros al recargar', await evaluate(`!(${selectedExpense})`))

  // El laboratorio usa los componentes reales, sin proveedores de sesión ni datos.
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
  await send('Page.navigate', { url: `${BASE}/sandbox/#navegacion` })
  await waitFor('barras en ambos temas', `document.querySelectorAll('.lab-sidebar .sidebar-toggle').length === 2`)
  for (const compact of [true, false]) {
    await clickElement(byAriaLabel(compact ? 'Contraer barra lateral' : 'Expandir barra lateral'))
    await waitFor('fin de la transición lateral', `[...document.querySelectorAll('.lab-sidebar .app-sidebar')].every(bar =>
      bar.dataset.collapsed === '${compact}' && !bar.getAnimations({ subtree: true }).some(a => a.transitionProperty === 'flex-basis')
    )`)
    check('Sandbox: barra ' + (compact ? 'compacta' : 'expandida') + ' en ambos temas', await evaluate(`
      [...document.querySelectorAll('.lab-sidebar .app-sidebar')].every(bar => {
        const rect = bar.getBoundingClientRect()
        const button = bar.querySelector('.sidebar-toggle').getBoundingClientRect()
        return (${compact} ? rect.width < 100 : rect.width >= 200) &&
          button.left >= rect.left && button.right <= rect.right && button.bottom <= bar.querySelector('.primary-nav').getBoundingClientRect().top
      })`))
  }
  await send('Page.navigate', { url: `${BASE}/sandbox/#interacciones` })
  const labAction = byAriaLabel('Simular pago')
  await waitFor('ejemplo de interacciones', `!!(${labAction})`)
  check('Sistema visual: ambos temas usan la misma transición de progreso', await evaluate(`(() => {
    const fills = [...document.querySelectorAll('.lab-preview .ui-progress-fill')]
    return fills.length === 2 && fills.every(fill => getComputedStyle(fill).animationName === 'ui-fill')
  })()`))
  const labHelp = byAriaLabel('Estado: Por pagar')
  const labTip = `document.getElementById((${labHelp}).getAttribute('aria-describedby'))`
  await clickElement(labHelp)
  await waitFor('entrada de la ayuda', `getComputedStyle(${labTip}).opacity === '1' && getComputedStyle(${labTip}).visibility === 'visible'`)
  check('Interacciones: la ayuda entra en ambos temas con la curva de los controles', await evaluate(`
    [...document.querySelectorAll('.lab-preview .ui-tooltip-surface')].length === 2 &&
    getComputedStyle(${labTip}).transitionProperty.includes('transform') &&
    getComputedStyle((${labTip}).firstElementChild).borderRadius !== '0px'
  `))
  await escapeKey()
  await waitFor('salida de la ayuda', `getComputedStyle(${labTip}).visibility === 'hidden'`)
  await evaluate(`(${labAction}).focus()`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' })
  check('Sistema visual: Enter registra una sola acción y anuncia el resultado', await waitFor('aviso de abono',
    `document.querySelector('.ui-notice[role=status]')?.innerText.includes('Abono registrado') &&
      [...document.querySelectorAll('.lab-preview')].every(panel => panel.innerText.includes('50%'))`))
  await clickElement(byAriaLabel('Liquidar'))
  check('Interacciones: el indicador se desplaza en ambos temas y el aviso tiene salida', await evaluate(`(() => {
    const active = [...document.querySelectorAll('.lab-preview .segmented-control [aria-pressed=true]')]
    return active.length === 2 && active.every(el =>
      getComputedStyle(el, '::before').animationName === 'ui-slide' &&
      Math.abs(parseFloat(getComputedStyle(el, '::before').width) - el.clientWidth) < 1 &&
      parseFloat(el.style.getPropertyValue('--selection-x')) < 0
    ) && getComputedStyle(document.querySelector('.ui-notice > div')).animationName.includes('ui-notice-out')
  })()`))
  await clickElement(byAriaLabel('Abonar $600'))
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await clickElement(byAriaLabel('Liquidar'))
  await clickElement(labAction)
  check('Sistema visual: con movimiento reducido se mantiene el resultado y se deshabilita el botón', await evaluate(`
    parseFloat(getComputedStyle(document.querySelector('.lab-preview [role="tooltip"]')).transitionDuration) < 0.001 &&
    [...document.querySelectorAll('.lab-preview .ui-progress-fill')].every(fill => getComputedStyle(fill).animationName === 'none') &&
    (${byAriaLabel('Corte liquidado')})?.getAttribute('aria-disabled') === 'true' &&
    getComputedStyle(document.querySelector('.ui-notice > div')).animationName === 'none' &&
    getComputedStyle(document.querySelector('.lab-preview [aria-pressed=true]'), '::before').animationName === 'none' &&
    document.querySelector('.ui-notice').innerText.includes('Corte liquidado')
  `))
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true })
  check('Sistema visual: la comparación cabe en móvil', await evaluate('document.documentElement.scrollWidth <= innerWidth'))

  await evaluate("location.hash = 'periodos'")
  await waitFor('periodos en ambos temas', "document.querySelectorAll('.month-selector').length === 2")
  await clickElement(byAriaLabel('Pendientes'))
  await clickElement(byAriaLabel('Ingresos'))
  await clickElement(byAriaLabel('Gastos'))
  check('Filtros: al pasar por Ingresos se limpia Pendientes en los dos temas', await evaluate(`
    document.querySelectorAll('[aria-label="Pendientes"][aria-pressed=false]').length === 2
  `))
  await clickElement(byAriaLabel('Elegir periodo'))
  await waitFor('meses del catálogo', "!!document.querySelector('.period-months')")
  check('Periodos: tres columnas y fechas sin desbordamiento en móvil', await evaluate(`(() => {
    const months = document.querySelector('.period-months')
    const panel = months.closest('.modal-panel')
    return getComputedStyle(months).gridTemplateColumns.split(' ').length === 3 &&
      panel.scrollWidth <= panel.clientWidth && document.documentElement.scrollWidth <= innerWidth
  })()`))
  await evaluate("Promise.all(document.querySelector('.period-months').closest('.modal-panel').getAnimations().map(a => a.finished))")
  await clickElement(byAriaLabel('Este año'))
  await waitFor('cierre del selector móvil', "!document.querySelector('.period-months')")
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  // Dejar que el catálogo se redistribuya antes de calcular el centro del botón.
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  await clickElement(byAriaLabel('Elegir periodo'))
  await waitFor('rango anual restaurado', "!!document.querySelector('.period-months')")
  check('Periodos: conserva el rango aplicado y enfoca el primer acceso', await evaluate(`
    document.activeElement.getAttribute('aria-label') === 'Este mes' &&
    document.querySelector('input[aria-label="Fecha inicial del rango"]').value.startsWith('01/01/') &&
    document.querySelector('input[aria-label="Fecha final del rango"]').value.startsWith('31/12/')
  `))
  await evaluate(`(() => {
    const input = document.querySelector('input[aria-label="Fecha inicial del rango"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '01/01/')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  check('Periodos: una fecha incompleta bloquea Aplicar rango', await waitFor('rango incompleto',
    `(${byAriaLabel('Aplicar rango')})?.getAttribute('aria-disabled') === 'true'`))
  await escapeKey()
  await evaluate("location.hash = 'indicadores'")
  await waitFor('anillos interactivos', "!!document.querySelector('circle[role=button]')")
  await evaluate("document.querySelector('circle[role=button]').focus()")
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' })
  check('Indicadores: Enter selecciona la categoría en ambos temas', await evaluate(`
    document.querySelectorAll('circle[aria-pressed=true]').length === 2
  `))

  await evaluate("location.hash = 'graficas'")
  await waitFor('gráficas de ambos temas', "document.querySelectorAll('.lab-preview .recharts-surface').length >= 2")
  check('Gráficas: las líneas caben en ambos temas', await evaluate(`
    [...document.querySelectorAll('.lab-preview')].every(panel =>
      panel.querySelectorAll('.recharts-line-curve[stroke-linecap="round"]').length === 2 && panel.scrollWidth <= panel.clientWidth)
  `))
  await clickElement(byAriaLabel('Categorías'))
  await waitFor('cambios por categoría', "document.querySelectorAll('.lab-preview .recharts-bar').length >= 2")
  // Recharts representa cada esquina redondeada con un arco SVG.
  const roundedBars = (pairs, full) => evaluate(`
    [...document.querySelectorAll('.lab-preview')].every(panel => {
      const corners = [...panel.querySelectorAll('.recharts-bar path')].map(path => path.getAttribute('d').split('A').length - 1)
      return corners.filter(n => n === 2).length === ${pairs} && corners.filter(n => n === 4).length === ${full}
    })
  `)
  check('Gráficas: las cuatro categorías redondean solo el extremo libre', await roundedBars(4, 0))
  await clickElement(byAriaLabel('Expandir Ver importes'))
  check('Gráficas: ambas tablas muestran aumentos y reducciones', await waitFor('tablas de categorías', `
    document.querySelectorAll('.chart-values tbody tr').length === 8 &&
    document.querySelector('.chart-values').innerText.includes('−$200')
  `))
  await clickElement(byAriaLabel('Compromisos'))
  check('Gráficas: seis meses de compromisos por tema', await waitFor('tablas de compromisos', `
    document.querySelectorAll('.chart-values tbody tr').length === 12 &&
    [...document.querySelectorAll('.lab-preview')].every(panel => panel.scrollWidth <= panel.clientWidth)
  `))

  check('Gráficas: seis fondos de cápsula por tema y uniones rectas entre segmentos', await roundedBars(10, 1) &&
    await evaluate("document.querySelectorAll('.recharts-bar-background-rectangle').length === 12"))
  check('Gráficas: MSI y recurrentes visibles con el cambio y total semestral', await evaluate(`
    [...document.querySelectorAll('.lab-preview')].every(panel =>
      panel.querySelectorAll('.recharts-bar').length === 2 &&
      panel.innerText.includes('$600 menos en marzo') && panel.innerText.includes('$12,100.00'))
  `))

  // ── 10. Consola sin errores propios ────────────────────────────
  // Ignorables: fallos de red esperados por la sesión simulada, el aviso de
  // tokens ausentes del tema custom y mensajes internos de Chrome.
  const ignorables =
    /401|400|Failed to load resource|missing token color|DevTools|Password field|network|No suitable key|creando (categorías|métodos de pago) por defecto/i
  const realErrors = [...consoleMessages, ...pageErrors].filter((message) => !ignorables.test(message))
  check('Consola sin errores propios', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))
} catch (error) {
  console.error('ERROR EN EL SMOKE:', error)
  console.error('CONSOLA:', consoleMessages.slice(0, 8))
  console.error('PAGE ERRORS:', pageErrors.slice(0, 8))
  results.push({ name: 'Error inesperado', ok: false })
} finally {
  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} comprobaciones OK`)
  ws.close()
  cleanup()
  process.exit(failed.length === 0 ? 0 : 1)
}
