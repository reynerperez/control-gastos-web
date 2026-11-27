import { useEffect, useLayoutEffect, useRef } from 'react'
import { hasOpenPopovers, Text, XStack, YStack } from 'tamagui'

import { IconButton } from '@/components/ui/CategoryIcon'
import { shadow } from '@/constants/ui'
import { revealInScrollArea } from '@/utils/revealInScrollArea'

type Props = {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: React.ReactNode
  footer?: React.ReactNode
  width?: number
  /** Alto máximo del panel (por defecto 92vh) */
  bodyMaxHeight?: string
}

const TOUCH_QUERY = '(pointer: coarse)'
const EDITABLE_QUERY =
  'input:is([type="text"], [type="search"], [type="number"], :not([type])), textarea, [contenteditable="true"]'

const isEditable = (node: Element | null): node is HTMLElement =>
  Boolean(node?.matches(EDITABLE_QUERY))

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 560,
  bodyMaxHeight,
}: Props) {
  const overlay = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; y: number } | null>(null)
  const onCloseRef = useRef(onClose)

  useLayoutEffect(() => {
    onCloseRef.current = onClose
  })

  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const element = overlay.current
    if (!open || !viewport || !element) return
    const touch = window.matchMedia(TOUCH_QUERY).matches
    let frame = 0
    let settleTimer = 0
    let claiming = false
    // Alto que ocupó el teclado la última vez (clientHeight − visualViewport).
    let lastKeyboardInset = 0

    // `documentElement.clientHeight` es el viewport de layout estable: en iOS 26
    // `innerHeight` también se encoge con el teclado y falsea la detección.
    const layoutHeight = () => document.documentElement.clientHeight

    /**
     * El accessory bar de iOS solo navega a campos que considera visibles en el
     * contenedor con scroll (WebKit #242060). Al abrir con el foco en el monto,
     * el teclado encoge el cuerpo y el siguiente campo puede quedar fuera: las
     * flechas se deshabilitan hasta que el usuario lo enfoca a mano. Dejamos el
     * siguiente campo a la vista sin sacar de pantalla al enfocado.
     */
    const keepNextVisible = () => {
      const focused = document.activeElement
      if (!(focused instanceof HTMLElement) || !isEditable(focused)) return
      const form = focused.closest<HTMLElement>('.movement-form')
      const body = focused.closest<HTMLElement>('.modal-body')
      if (!form || !body) return
      const fields = Array.from(form.querySelectorAll<HTMLElement>('input, textarea'))
        .filter((field) => isEditable(field) && field.offsetHeight > 0 &&
          !field.hasAttribute('disabled') && !field.hasAttribute('readonly') &&
          !field.closest('[aria-hidden="true"]'))
      const next = fields[fields.indexOf(focused) + 1]
      if (!next) return

      const area = body.getBoundingClientRect()
      const style = getComputedStyle(body)
      const visibleTop = area.top + body.clientTop + (parseFloat(style.scrollPaddingTop) || 0)
      const visibleBottom = area.top + body.clientTop + body.clientHeight -
        (parseFloat(style.scrollPaddingBottom) || 0)
      const current = focused.getBoundingClientRect()
      const target = next.getBoundingClientRect()
      if (target.bottom <= visibleBottom) return
      const room = Math.max(0, current.top - visibleTop)
      const delta = Math.min(target.bottom - visibleBottom, room)
      if (delta > 0) body.scrollTop += delta
    }

    const applyViewport = () => {
      // Al ampliar manualmente, dejamos que Safari desplace la pantalla.
      if (viewport.scale !== 1 || element.hasAttribute('data-exiting')) return false
      element.style.setProperty('--visible-height', viewport.height + 'px')
      element.style.setProperty('--visible-top', viewport.offsetTop + 'px')

      const focused = document.activeElement
      const editable = isEditable(focused)
      const keyboardHeight = layoutHeight() - viewport.height
      if (keyboardHeight > 100) lastKeyboardInset = keyboardHeight
      const reduced = keyboardHeight > 100
      const keyboardOpen = reduced && (
        Boolean(editable) || element.hasAttribute('data-keyboard-open')
      )
      element.toggleAttribute('data-keyboard-open', keyboardOpen)
      if (keyboardOpen && focused instanceof HTMLElement &&
          focused.classList.contains('movement-amount')) keepNextVisible()
      return keyboardOpen
    }
    const revealFocused = (smooth: boolean) => {
      if (viewport.scale !== 1 || element.hasAttribute('data-exiting')) return
      const focused = document.activeElement
      if (!focused || !isEditable(focused) || !focused.closest('.movement-form') ||
          !element.contains(focused)) return
      const body = focused.closest<HTMLElement>('.modal-body')
      if (!body) return
      const animate = smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      revealInScrollArea(body, focused, { smooth: animate })
    }
    const sync = (reveal: boolean, smooth = false) => {
      if (!applyViewport() || !reveal) return
      revealFocused(smooth)
    }
    const syncViewport = (event: Event) => {
      if (!frame) {
        frame = window.requestAnimationFrame(() => {
          frame = 0
          applyViewport()
        })
      }
      if (event.type !== 'resize') return
      // Esperamos a que el teclado termine de redimensionar para revelar una
      // sola vez; hacerlo en cada frame produce un scroll a tirones.
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => revealFocused(true), 120)
    }
    const syncFocus = () => sync(true, true)
    /**
     * Safari revela el campo enfocado desplazando el documento: como el panel es
     * fijo, se “monta” encima y da el salto. El `blur` se dispara en captura
     * antes del paso de foco del navegador y ya trae el destino en
     * `relatedTarget`, así que enfocamos nosotros con `preventScroll`: cuando
     * Safari llega, el campo ya está activo y no tiene nada que revelar.
     * Cubre toque, flecha “siguiente”, Tab y `focus()` programático.
     */
    const claimFocus = (event: FocusEvent) => {
      if (claiming) return
      const destination = event.relatedTarget
      if (!(destination instanceof HTMLElement) || destination === document.activeElement) return
      if (!isEditable(destination) || !destination.closest('.movement-form') ||
          !element.contains(destination)) return
      claiming = true
      destination.focus({ preventScroll: true })
      claiming = false
    }
    /**
     * Con el teclado cerrado no hay `blur` que interceptar. Si el campo tocado
     * va a quedar tapado por el teclado, subimos el propio formulario antes de
     * que Safari decida revelarlo: así no mueve el visual viewport y el panel
     * no salta. La reserva de alto usa el teclado medido la última vez.
     */
    const onPointerDown = (event: PointerEvent) => {
      if (!touch || viewport.scale !== 1 || element.hasAttribute('data-keyboard-open')) return
      const field = event.target instanceof Element
        ? event.target.closest<HTMLElement>(EDITABLE_QUERY)
        : null
      if (!field || !field.closest('.movement-form') || !element.contains(field)) return
      const body = field.closest<HTMLElement>('.modal-body')
      if (!body) return
      const bottomInset = lastKeyboardInset > 100
        ? lastKeyboardInset
        : Math.round(layoutHeight() * 0.45)
      revealInScrollArea(body, field, { bottomInset, anchor: 0.28 })
    }
    applyViewport()
    viewport.addEventListener('resize', syncViewport)
    viewport.addEventListener('scroll', syncViewport)
    document.addEventListener('focusin', syncFocus)
    document.addEventListener('blur', claimFocus, true)
    element.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(settleTimer)
      viewport.removeEventListener('resize', syncViewport)
      viewport.removeEventListener('scroll', syncViewport)
      document.removeEventListener('focusin', syncFocus)
      document.removeEventListener('blur', claimFocus, true)
      element.removeEventListener('pointerdown', onPointerDown, true)
      element.removeAttribute('data-keyboard-open')
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      // Si hay un combobox/popover abierto, Escape lo cierra a él, no al modal
      if (event.key === 'Escape' && !hasOpenPopovers()) onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  useEffect(() => {
    if (!open) return
    const body = document.body
    const previousOverflow = body.style.overflow
    const previousTop = body.style.top
    const previousScroll = window.scrollY
    const previousX = window.scrollX
    const coarse = window.matchMedia(TOUCH_QUERY).matches

    body.style.overflow = 'hidden'
    if (coarse) {
      // Conservamos la posición visual aunque fijemos el body (iOS).
      body.style.top = `-${previousScroll}px`
      body.classList.add('modal-scroll-locked')
    }

    // Safari 26 volvió a hacer scrolleable el documento al abrir el teclado
    // (WebKit #299084). Lo devolvemos a su sitio en el mismo evento para que
    // no se vea el tirón del contenido que queda detrás del modal.
    const pin = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0)
    }
    window.addEventListener('scroll', pin, { passive: true })

    return () => {
      window.removeEventListener('scroll', pin)
      body.classList.remove('modal-scroll-locked')
      body.style.top = previousTop
      body.style.overflow = previousOverflow
      if (coarse) window.scrollTo(previousX, previousScroll)
    }
  }, [open])

  if (!open) return null

  return (
    <div className="modal-layer">
      <YStack
        className="modal-backdrop"
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        backgroundColor="rgba(0, 0, 0, 0.62)"
        onPress={onClose}
      />
      <YStack
        ref={(node) => { overlay.current = node instanceof HTMLDivElement ? node : null }}
        className="modal-overlay"
        position="fixed"
        top={0}
        left={0}
        right={0}
        bottom={0}
        alignItems="center"
        justifyContent="center"
        padding="$lg">
        {/* En escritorio el panel es el propio contenedor de scroll: la cabecera y el pie quedan
            fijos con `position: sticky`. Así el contenido nunca se sale del panel
            (si se saliera, los clics caerían en el backdrop y el modal se cerraría
            al pulsar un chip, p. ej. el método de pago). */}
        <YStack
          className="modal-panel"
          role="dialog"
          aria-modal
          aria-label={title}
          position="relative"
          zIndex={1}
          width={width}
          maxWidth="100%"
          maxHeight={bodyMaxHeight ?? '92vh'}
          backgroundColor="$card"
          borderColor="$border"
          borderWidth={1}
          borderRadius="$xl"
          overflow="hidden"
          style={{ overflowY: 'auto', animation: 'modal-in 140ms ease-out' }}
          {...shadow.raised}>
          <div className="sheet-header"
            onPointerDown={(event) => {
              if (!window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 500px)').matches ||
                  !event.isPrimary || event.button !== 0 ||
                  (event.target instanceof Element && event.target.closest('[role="button"], button'))) return
              drag.current = { id: event.pointerId, y: event.clientY }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              if (drag.current?.id !== event.pointerId) return
              const distance = Math.max(0, event.clientY - drag.current.y)
              overlay.current?.style.setProperty('--drag-offset', distance + 'px')
            }}
            onPointerUp={(event) => {
              if (drag.current?.id !== event.pointerId) return
              const dismiss = event.clientY - drag.current.y >= 88
              drag.current = null
              if (dismiss) onClose()
              overlay.current?.style.removeProperty('--drag-offset')
            }}
            onLostPointerCapture={() => {
              drag.current = null
              overlay.current?.style.removeProperty('--drag-offset')
            }}>
            <XStack
            position="sticky"
            top={0}
            zIndex={2}
            alignItems="center"
            justifyContent="space-between"
            gap="$md"
            paddingHorizontal="$lg"
            paddingVertical="$md"
            backgroundColor="$card"
            borderBottomWidth={1}
            borderBottomColor="$border">
            <YStack flex={1}>
              <Text fontSize={17} fontWeight="800" color="$text">
                {title}
              </Text>
              {subtitle ? (
                <Text fontSize={13} color="$tabIconDefault">
                  {subtitle}
                </Text>
              ) : null}
            </YStack>
            <IconButton icon="close" onPress={onClose} ariaLabel="Cerrar" />
            </XStack>
          </div>

          <YStack className="modal-body" padding="$lg" gap="$md">
            {children}
          </YStack>

          {footer ? (
            <YStack
              className="modal-footer"
              position="sticky"
              bottom={0}
              zIndex={2}
              paddingHorizontal="$lg"
              paddingVertical="$md"
              borderTopWidth={1}
              borderTopColor="$border"
              backgroundColor="$card">
              {footer}
            </YStack>
          ) : null}
        </YStack>
      </YStack>
    </div>
  )
}
