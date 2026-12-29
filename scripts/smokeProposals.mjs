// Datos ficticios aislados de los escenarios de Movimientos.
function proposalFixture(userId) {
  if (!location.pathname.startsWith('/propuestas/')) return
  const fetch = window.fetch.bind(window)
  const id = location.pathname.split('/').pop()
  const category = (id, name, icon, color) => ({ id, name, icon, color, type: 'expense' })
  const categories = [category('market', 'Despensa', 'cart', '#35A580'),
    category('dining', 'Restaurantes', 'cafe', '#DA8244'), category('home', 'Hogar', 'home', '#5581CC')]
  const expenses = [
    ['Mercado Central', 'Compra', 'Fruta y verdura', 38550, 'market', 'market', 'El ticket detalla manzanas, aguacates y jitomates.'],
    ['Café del Parque', 'Desayuno', 'Desayuno', 16800, 'market', 'dining', 'El recibo corresponde a un desayuno en el local.'],
    ['Casa Norte', 'Varios', 'Productos de limpieza', 24590, 'market', 'home', 'El ticket incluye jabón y detergente.'],
  ]
  const changes = expenses.slice(0, id.endsWith('1') ? 1 : 3).map(([, before, after, amount, from, to, evidence], i) => ({
    operation_id: 'op' + i, expected_version: 1, payment_id: 'p' + i, detail_id: 'd' + i,
    amount_cents: amount, date: '2026-11-1' + (8 - i), evidence,
    before: { category_id: from, description: before }, after: { category_id: to, description: after },
  }))
  if (id.endsWith('6')) {
    changes.splice(0, changes.length, ...[10, 11].map(month => ({
      kind: 'statement', payment_method_id: 'card', closing_date: '2026-' + month + '-08',
      amount_cents: 60000, minimum_cents: 6000, due_date: '2026-' + month + '-28',
      before: { name: 'Prueba', amount_cents: 50000, minimum_cents: null, due_date: '2026-' + month + '-28', payments: [] },
      add_payments: [{ amount_cents: 25000, paid_on: '2026-' + month + '-13' }],
      expenses: month === 10 ? [] : [{ operation_id: 'mock', date: '2026-11-06', amount_cents: 1100,
        before: { merchant: 'Ajuste mensual', amount_cents: 1200, date: '2026-11-07' }, evidence: 'Ticket revisado' }],
      remove_payment_ids: [], observed_remaining_cents: 34900, evidence: 'Comprobante del pago',
    })))
  }
  const expires_at = new Date(Date.now() + (id.endsWith('2') ? 1800 : 1800000)).toISOString()
  window.writes = 0
  window.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href)
    if (url.pathname === '/auth/v1/token') {
      const session = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('-auth-token'))))
      return Response.json(session)
    }
    if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 })
    if (!url.pathname.startsWith('/rest/v1/')) return fetch(input, options)
    if (options?.method && options.method !== 'GET') window.writes++
    const table = url.pathname.split('/').pop()
    if (table === 'prepare_mcp_review') {
      window.prepared = options.body
      return new Response(null, { status: 204 })
    }
    if (table === 'resolve_mcp_proposal' || table === 'resolve_statement_review') {
      if (id.endsWith('6') && table !== 'resolve_statement_review') throw Error('Función incorrecta')
      if (options.body !== window.prepared) throw Error('La selección cambió')
      const { p_decision } = JSON.parse(options.body)
      const applied = (p_decision.selection ?? []).filter(c => !p_decision.closing_dates ||
        p_decision.closing_dates.includes(c.closing_date))
      window.result = { status: p_decision.action === 'discard' ? 'descartada' : 'aplicada',
        applied, closing_dates: p_decision.closing_dates, expense_ids: p_decision.expense_ids, omitted: changes.length - applied.length }
      return Response.json(window.result)
    }
    if (table === 'household_members') return Response.json([{ household_id: 'hogar', user_id: userId }])
    if (table === 'households') return Response.json([{ id: 'hogar', name: 'Prueba' }])
    if (table === 'categories') return Response.json(categories)
    if (table === 'payment_methods') return Response.json([{ id: 'cash', type: 'cash', name: 'Efectivo' }])
    if (table === 'mcp_proposals') {
      const matches = url.searchParams.get('id') === 'eq.' + id &&
        url.searchParams.get('household_id') === 'eq.hogar' && url.searchParams.get('user_id') === 'eq.' + userId
      return Response.json(matches && !window.noAccess ? [{ id, expires_at, changes }] : [])
    }
    if (table === 'operations') return Response.json(changes.map((change, i) => ({
      id: change.operation_id, version: window.conflict && i === 0 ? 2 : 1, merchant: expenses[i][0],
      date: change.date, amount: change.amount_cents / 100, type: 'expense', breakdown_status: 'not_required',
      transactions: [{ id: change.payment_id, purchase_type: 'one_time' }],
      details: [{ ...change.before, id: change.detail_id }],
    })))
    return Response.json([], { headers: { 'Content-Range': '*/0' } })
  }
}

export async function smokeProposals({ BASE, send, evaluate, byAriaLabel, clickElement, waitFor, check, userId }) {
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + proposalFixture.toString() + ')(' + JSON.stringify(userId) + ')',
  })
  const open = async number => {
    await send('Page.navigate', { url: BASE + '/propuestas/88149c02-13eb-46e1-9a2e-ceceb3e1857' + number })
    await waitFor('propuesta ' + number, '!!document.querySelector(".proposal-item") && location.pathname.endsWith("' + number + '")')
  }
  const click = label => clickElement(byAriaLabel(label))
  const review = 'Revisar selección'
  const has = text => 'document.body.innerText.includes(' + JSON.stringify(text) + ')'
  async function reconcile(mode) {
    await open(6)
    check('Conciliación ' + mode + ': compara dos cortes, muestra diferencias y bloquea el avance', await evaluate(
      has('$350.00') + ' && ' + has('$1.00') + ' && document.querySelectorAll(".statement-review").length === 2 && ' +
      'document.querySelector(".screen-scroll").scrollWidth <= innerWidth && (' + byAriaLabel('Revisar conciliación') + ').getAttribute("aria-disabled") === "true"'))
    check('Conciliación ' + mode + ': compara en paralelo y destaca solo importe y fecha', await evaluate(`(() => {
      const [left, right] = document.querySelectorAll('.comparison-side')
      return left.getBoundingClientRect().right < right.getBoundingClientRect().left &&
        !left.querySelector('[data-changed=true]') && right.querySelectorAll('[data-changed=true]').length === 2 &&
        !!right.querySelector('time[data-changed=true]') && !!right.querySelector('strong[data-changed=true]')
    })()`))
    await click('Incluir Ajuste mensual')
    await waitFor('impacto opcional', has('Cambio -$1.00'))
    await click('Revisar conciliación')
    await waitFor('confirmar solo el gasto', has('Confirmar conciliación') + ' && !window.writes')
    check('Conciliación ' + mode + ': un gasto sin cortes ni contraseña', await evaluate(
      '!document.querySelector(".statement-review, input[type=password]") && !!document.querySelector(".comparison-pair")'))
    await click('Aprobar y aplicar')
    check('Conciliación ' + mode + ': recibo sin cortes', await waitFor('recibo del gasto',
      has('Conciliación aplicada') + ' && window.result.applied.length === 0 && window.result.expense_ids[0] === "mock" && window.writes === 2 && !document.querySelector(".statement-review")'))
    await open(6)
    await clickElement('document.querySelector(".statement-group input")')
    await waitFor('aviso de diferencias', '!!document.querySelector(".proposal-aside .statement-check input")')
    await clickElement('document.querySelector(".proposal-aside .statement-check input")')
    await click('Revisar conciliación')
    await waitFor('confirmar un corte', has('Confirmar conciliación') + ' && !window.writes')
    await click('Aprobar y aplicar')
    check('Conciliación ' + mode + ': solo el corte marcado y sus abonos', await waitFor('recibo del corte',
      has('Conciliación aplicada') + ' && window.result.applied.length === 1 && window.result.closing_dates[0] === "2026-10-08" && !window.result.expense_ids.length && document.querySelectorAll(".statement-review").length === 1'))
  }
  await reconcile('escritorio')
  await open(3)
  check('Propuesta: antes, después, evidencia y redistribución', await evaluate(
    [has('Fruta y verdura'), has('Compra'), has('El recibo corresponde'), has('−$413.90'), has('Sin cambios')].join(' && ')))
  await click('Incluir Café del Parque')
  check('Propuesta: recalcula al excluir una fila', await evaluate(has('−$245.90')))
  await click('Seleccionar todos')
  await waitFor('selección completa', '!!(' + byAriaLabel('Quitar selección') + ')')
  await click('Quitar selección')
  check('Propuesta: sin selección bloquea el avance', await evaluate(
    '(' + byAriaLabel(review) + ').getAttribute("aria-disabled") === "true"'))
  await click('Seleccionar todos')
  await evaluate('window.conflict = true')
  await click(review)
  check('Propuesta: comprueba las versiones y excluye el gasto que cambió', await waitFor('conflicto',
    has('La selección cambió') + ' && document.querySelector(".proposal-item input").disabled'))
  await click(review)
  check('Propuesta: muestra solo las filas elegidas antes de escribir', await waitFor('confirmación',
    has('Confirmar · 2 gastos') + ' && !window.writes && document.querySelectorAll(".proposal-item").length === 2'))
  await click('Aprobar y aplicar')
  check('Propuesta: solo aplica lo revisado', await waitFor('aplicación', has('Propuesta aplicada') +
    ' && window.writes === 2 && window.result.applied.map(x => x.operation_id).join() === "op1,op2"'))
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] })
  await send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 24, top: 32 } })
  await reconcile('PWA')
  await open(4)
  check('Propuesta en PWA: acciones visibles y sin desbordes', await evaluate(`(() => {
    const rect = document.querySelector('.proposal-actions').getBoundingClientRect()
    const button = document.querySelector('.proposal-actions .action-button').getBoundingClientRect()
    return button.bottom <= innerHeight - 24 && rect.bottom <= innerHeight + 1 &&
      rect.top >= 0 && document.querySelector('.screen-scroll').scrollWidth <= innerWidth
  })()`))
  await click('Ajustar Mercado Central')
  await click('Concepto propuesto')
  await evaluate('document.activeElement.select()')
  await send('Input.insertText', { text: 'Verdura local' })
  await click('Categoría propuesta')
  await waitFor('selector móvil', '!!document.querySelector("[role=dialog] [role=option]")')
  await waitFor('hoja de categorías abierta', `(() => {
    const el = ${byAriaLabel('Hogar')}
    return el && el.getBoundingClientRect().bottom <= innerHeight && !el.closest('[role=dialog]').getAnimations().length
  })()`)
  await click('Hogar')
  await waitFor('cerrar categoría', '!document.querySelector("[role=dialog]")')
  check('Propuesta en PWA: permite ajustar concepto y categoría', await evaluate(has('Tu ajuste') + ' && ' + has('Verdura local') + ' && ' + has('+$631.40')))
  await click(review)
  await waitFor('revisión móvil', has('Confirmar · 3 gastos'))
  check('Propuesta en PWA: aprobación sin contraseña al alcance', await evaluate(`(() => {
    const password = document.querySelector('input[type=password]')
    const rect = document.querySelector('.proposal-actions').getBoundingClientRect()
    return !password && rect.bottom <= innerHeight + 1 && rect.top >= 0 &&
      document.querySelector('.screen-scroll').scrollWidth <= innerWidth
  })()`))
  await click('Aprobar y aplicar')
  check('Propuesta en PWA: guarda los ajustes exactos', await waitFor('ajustes', has('Propuesta aplicada') +
    ' && window.result.applied[0].description === "Verdura local" && window.result.applied[0].category_id === "home"'))
  await open(5)
  await click('Descartar')
  await click('Volver')
  check('Propuesta: cancelar no escribe', await evaluate('!window.writes'))
  await click('Descartar')
  await click('Confirmar descarte')
  check('Propuesta en PWA: confirma el descarte', await waitFor('descarte', has('Propuesta descartada') + ' && window.writes === 2'))
  await open(1)
  check('Propuesta individual: sin selección en lote', await evaluate('!document.querySelector(".movement-check")'))
  await evaluate('window.noAccess = true')
  await click(review)
  check('Propuesta: al perder acceso se retira la revisión', await waitFor('acceso retirado', has('no está disponible para esta cuenta') + ' && !document.querySelector(".proposal-item")'))
  await open(2)
  check('Propuesta: retira el contenido al vencer', await waitFor('caducidad', has('La propuesta venció') + ' && !window.writes'))
  await send('Emulation.setSafeAreaInsetsOverride', { insets: {} })
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
  await send('Emulation.setEmulatedMedia', { features: [] })
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
}
