import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { hasOpenPopovers, Text, XStack, YStack } from 'tamagui'

import { IconButton } from '@/components/ui/CategoryIcon'
import { shadow } from '@/constants/ui'
import { isMobileSheet, useMobileSheet } from '@/hooks/useMobileSheet'
import { revealInScrollArea } from '@/utils/revealInScrollArea'

/** Reproduce la salida antes de desmontar la hoja o pasar a otro panel. */
export type ModalHandle = (afterClose?: () => void) => void

type Props = {
  ref?: Ref<ModalHandle>
  className?: string
  initialFocus?: string
  /** En móvil, permite abrir la hoja sin enfocar automáticamente el panel. */
  focusSheetOnOpen?: boolean
  bodyHeader?: React.ReactNode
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

const layers: HTMLDivElement[] = []
let unlockDocument: (() => void) | undefined
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const EXIT_DURATION = 380
const TOUCH_QUERY = '(pointer: coarse)'
const EDITABLE_QUERY =
  'input:is([type="text"], [type="search"], [type="number"], :not([type])), textarea, [contenteditable="true"]'

const isEditable = (node: Element | null): node is HTMLElement =>
  Boolean(node?.matches(EDITABLE_QUERY))

export function Modal({
  ref,
  className,
  initialFocus,
  focusSheetOnOpen = true,
  bodyHeader,
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 560,
  bodyMaxHeight,
}: Props) {
  const layer = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const motion = useRef<Animation | null>(null)
  const exitTimer = useRef<number | undefined>(undefined)
  const drag = useRef<{ id: number; y: number; offset: number } | null>(null)
  const mobile = useMobileSheet()

  const close: ModalHandle = (afterClose = onClose) => {
    const element = overlay.current
    const sheet = panel.current
    if (!element || !sheet || element.hasAttribute('data-exiting')) return
    const focused = document.activeElement
    const blur = () => {
      if (focused instanceof HTMLElement && sheet.contains(focused)) focused.blur()
    }

    if (!mobile || reducedMotion() || sheet.hasAttribute('data-entrance-pending')) {
      if (mobile) blur()
      afterClose()
      return
    }

    // Fijamos la geometría antes de soltar el teclado y continuamos desde el
    // desplazamiento real del gesto o de una entrada aún en curso.
    const start = getComputedStyle(sheet).transform
    const bounds = element.getBoundingClientRect()
    const distance = sheet.offsetHeight + Math.max(document.documentElement.clientHeight - bounds.bottom, 0)
    element.style.setProperty('--visible-top', bounds.top + 'px')
    element.style.setProperty('--visible-height', bounds.height + 'px')
    element.setAttribute('data-exiting', '')
    motion.current?.cancel()
    motion.current = sheet.animate(
      [{ transform: start }, { transform: `translateY(${distance}px)` }],
      { duration: EXIT_DURATION, easing: 'cubic-bezier(0.42, 0, 0.72, 1)', fill: 'forwards' }
    )
    blur()
    sheet.inert = true
    const finish = () => {
      if (exitTimer.current === undefined) return
      window.clearTimeout(exitTimer.current)
      exitTimer.current = undefined
      afterClose()
    }
    // Una pestaña en segundo plano puede detener la animación sin emitir finish.
    exitTimer.current = window.setTimeout(finish, EXIT_DURATION + 100)
    motion.current.onfinish = finish
  }
  useImperativeHandle(ref, () => close)

  const closeRef = useRef(close)
  useLayoutEffect(() => {
    closeRef.current = close
  })

  useLayoutEffect(() => {
    const current = layer.current
    if (!open || !current) return
    const previousLayer = layers.at(-1)
    if (previousLayer) previousLayer.inert = true
    layers.push(current)

    unlockDocument ??= lockDocument()
    const onKeyDown = (event: KeyboardEvent) => {
      if (layers.at(-1) !== current || event.defaultPrevented ||
          event.key !== 'Escape' || hasOpenPopovers()) return
      closeRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      const index = layers.indexOf(current)
      layers.splice(index, 1)
      if (index === layers.length) {
        const next = layers.at(-1)
        if (next) {
          next.inert = false
          next.dispatchEvent(new Event('modal-resume'))
        }
      }
      if (!layers.length) {
        unlockDocument?.()
        unlockDocument = undefined
      }
    }
  }, [open])

  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const element = overlay.current
    const current = layer.current
    if (!open || !viewport || !element || !current) return
    const touch = window.matchMedia(TOUCH_QUERY).matches
    let frame = 0
    let settleTimer = 0
    let claiming = false
    let lastField: HTMLElement | undefined
    let reverse = false
    let tappedField: HTMLElement | undefined

    // `documentElement.clientHeight` es el viewport de layout estable: en iOS 26
    // `innerHeight` también se encoge con el teclado y falsea la detección.
    const layoutHeight = () => document.documentElement.clientHeight

    // WebKit #242060 omite los campos fuera del scroller al calcular las flechas.
    const neighborsOf = (focused: HTMLElement) => {
      const form = touch ? focused.closest('.movement-form') : null
      if (!form) return []
      const fields = [...form.querySelectorAll<HTMLElement>(`${EDITABLE_QUERY}, input[type="date"]`)]
        .filter(field => field.tabIndex >= 0 && field.offsetHeight > 0 &&
          !field.matches(':disabled, [readonly]') && !field.closest('[aria-hidden="true"]'))
      const index = fields.indexOf(focused)
      if (index < 0) return []
      const previous = fields[index - 1]
      const next = fields[index + 1]
      return (reverse ? [previous, next] : [next, previous]).filter(Boolean)
    }

    // Al ampliar manualmente, dejamos que Safari desplace la pantalla.
    const canSync = () => viewport.scale === 1 && !element.hasAttribute('data-exiting') && !current.inert
    const applyViewport = () => {
      if (!canSync()) return false
      element.style.setProperty('--visible-height', viewport.height + 'px')
      element.style.setProperty('--visible-top', viewport.offsetTop + 'px')

      const focused = document.activeElement
      const editable = isEditable(focused)
      const keyboardHeight = layoutHeight() - viewport.height
      const reduced = keyboardHeight > 100
      const keyboardOpen = reduced && (
        (editable && element.contains(focused)) || element.hasAttribute('data-keyboard-open')
      )
      element.toggleAttribute('data-keyboard-open', keyboardOpen)
      return keyboardOpen
    }
    const revealField = (field: HTMLElement, smooth: boolean) => {
      const body = field.closest<HTMLElement>('.modal-body')
      if (!body) return
      revealInScrollArea(body, field, {
        neighbors: neighborsOf(field),
        smooth: smooth && !reducedMotion(),
      })
    }
    const revealFocused = (smooth: boolean) => {
      const focused = document.activeElement
      if (isEditable(focused) && element.contains(focused)) revealField(focused, smooth)
    }
    const keyboardIsOpen = () => element.hasAttribute('data-keyboard-open')
    const scheduleReveal = () => {
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => {
        if (canSync() && keyboardIsOpen()) revealFocused(true)
        tappedField = undefined
      }, 120)
    }
    const syncViewport = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        const wasOpen = keyboardIsOpen()
        if (!applyViewport()) {
          window.clearTimeout(settleTimer)
          return
        }
        // Preparamos la primera navegación antes de que empiece la entrada.
        // Al volver a abrir el teclado por toque, dejamos que se ajuste primero.
        if (!wasOpen && tappedField !== document.activeElement) revealFocused(false)
        scheduleReveal()
      })
    }
    const syncFocus = () => {
      const focused = document.activeElement
      if (!isEditable(focused) || !element.contains(focused)) return
      if (lastField && lastField !== focused) {
        reverse = Boolean(lastField.compareDocumentPosition(focused) & Node.DOCUMENT_POSITION_PRECEDING)
      }
      lastField = focused
      if (focused !== tappedField) tappedField = undefined
      if (applyViewport() && focused !== tappedField) revealField(focused, true)
    }
    /**
     * Al cambiar de campo, interceptamos el blur para aplicar preventScroll
     * antes de que Safari intente desplazar todo el viewport por su cuenta.
     */
    const claimFocus = (event: FocusEvent) => {
      if (claiming || !canSync()) return
      const destination = event.relatedTarget
      if (!(destination instanceof HTMLElement) || !isEditable(destination) || !element.contains(destination) ||
          destination === document.activeElement) return
      claiming = true
      destination.focus({ preventScroll: true })
      claiming = false
    }
    /**
     * Al volver del selector, el teclado está cerrado y aún no hay un campo
     * cuyo blur podamos interceptar. Enfocamos al completar el toque y dejamos
     * que el viewport se ajuste antes de mover el contenido.
     */
    const onMouseDown = (event: MouseEvent) => {
      if (!touch || event.button !== 0 || !canSync()) return
      const focused = document.activeElement
      if (keyboardIsOpen() && isEditable(focused) && element.contains(focused)) return
      const field = event.target
      if (!(field instanceof HTMLElement) || !isEditable(field) ||
          !field.closest('.movement-form') || field === document.activeElement ||
          field.matches(':disabled, [readonly]')) return
      event.preventDefault()
      tappedField = field
      field.focus({ preventScroll: true })
      if (keyboardIsOpen()) scheduleReveal()
    }
    const refresh = () => {
      tappedField = undefined
      if (applyViewport()) revealFocused(false)
    }
    applyViewport()
    current.addEventListener('modal-resume', refresh)
    viewport.addEventListener('resize', syncViewport)
    viewport.addEventListener('scroll', syncViewport)
    document.addEventListener('focusin', syncFocus)
    document.addEventListener('blur', claimFocus, true)
    element.addEventListener('mousedown', onMouseDown, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(settleTimer)
      current.removeEventListener('modal-resume', refresh)
      viewport.removeEventListener('resize', syncViewport)
      viewport.removeEventListener('scroll', syncViewport)
      document.removeEventListener('focusin', syncFocus)
      document.removeEventListener('blur', claimFocus, true)
      element.removeEventListener('mousedown', onMouseDown, true)
      element.removeAttribute('data-keyboard-open')
    }
  }, [open])

  useLayoutEffect(() => {
    const sheet = panel.current
    const element = overlay.current
    if (!open || !sheet || !element) return
    const input = initialFocus ? sheet.querySelector<HTMLElement>(initialFocus) : null
    const mobileAtOpen = isMobileSheet()
    const viewport = window.visualViewport
    const touch = window.matchMedia(TOUCH_QUERY).matches
    const restoreShell = input && touch ? freezeShell() : undefined
    if (input) input.focus({ preventScroll: true })
    else if (mobileAtOpen && focusSheetOnOpen) sheet.focus({ preventScroll: true })
    const play = () => {
      if (isMobileSheet() && !element.hasAttribute('data-exiting')) {
        motion.current = sheet.animate([
          { transform: 'translateY(100%)' },
          { transform: 'translateY(0)' },
        ], { duration: 440, easing: 'cubic-bezier(0.22, 0.55, 0.38, 1)', fill: 'backwards' })
      }
      sheet.removeAttribute('data-entrance-pending')
    }

    let disposeEntrance: (() => void) | undefined
    if (mobileAtOpen && !reducedMotion()) {
      if (input && touch && viewport) {
        // Safari ajusta primero el viewport del teclado. La hoja entra
        // en ese espacio y el foco sigue disponible para el accessory bar.
        sheet.setAttribute('data-entrance-pending', '')
        let frame = 0
        let settle = 0
        const start = () => {
          window.clearTimeout(settle)
          window.clearTimeout(deadline)
          viewport.removeEventListener('resize', schedule)
          frame = requestAnimationFrame(() => { frame = requestAnimationFrame(play) })
        }
        const schedule = () => {
          if (document.documentElement.clientHeight - viewport.height <= 100) return
          window.clearTimeout(settle)
          settle = window.setTimeout(start, 120)
        }
        const deadline = window.setTimeout(start, 500)
        viewport.addEventListener('resize', schedule)
        schedule()
        disposeEntrance = () => {
          window.clearTimeout(settle)
          window.clearTimeout(deadline)
          cancelAnimationFrame(frame)
          viewport.removeEventListener('resize', schedule)
          sheet.removeAttribute('data-entrance-pending')
        }
      } else {
        play()
      }
    }

    return () => {
      disposeEntrance?.()
      window.clearTimeout(exitTimer.current)
      exitTimer.current = undefined
      motion.current?.cancel()
      restoreShell?.()
      sheet.inert = false
      element.removeAttribute('data-exiting')
      element.style.removeProperty('--drag-offset')
      drag.current = null
    }
  }, [open, initialFocus, focusSheetOnOpen])

  if (!open) return null

  return (
    <div
      ref={layer}
      className={className ? `modal-layer ${className}` : 'modal-layer'}
      onClick={(event) => event.stopPropagation()}>
      <YStack
        className="modal-backdrop"
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        backgroundColor="rgba(0, 0, 0, 0.62)"
        onPointerDown={(event) => event.preventDefault()}
        onPress={() => close()}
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
          ref={(node) => { panel.current = node instanceof HTMLDivElement ? node : null }}
          className="modal-panel"
          role="dialog"
          tabIndex={-1}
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
          style={{ overflowY: 'auto' }}
          {...shadow.raised}>
          <div className="sheet-header"
            onPointerDownCapture={(event) => {
              if (mobile && event.target instanceof Element && event.target.closest('[role="button"], button')) {
                event.preventDefault()
              }
            }}
            onPointerDown={(event) => {
              if (!mobile || !event.isPrimary || event.button !== 0 ||
                  (event.target instanceof Element && event.target.closest('[role="button"], button'))) return
              event.preventDefault()
              const sheet = panel.current
              if (!sheet || sheet.hasAttribute('data-entrance-pending')) return
              const offset = new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42
              motion.current?.cancel()
              overlay.current?.style.setProperty('--drag-offset', offset + 'px')
              drag.current = { id: event.pointerId, y: event.clientY, offset }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              if (drag.current?.id !== event.pointerId) return
              const distance = Math.max(0, drag.current.offset + event.clientY - drag.current.y)
              overlay.current?.style.setProperty('--drag-offset', distance + 'px')
            }}
            onPointerUp={(event) => {
              if (drag.current?.id !== event.pointerId) return
              if (event.clientY - drag.current.y >= 88) {
                drag.current = null
                close()
              }
            }}
            onLostPointerCapture={() => {
              if (!drag.current) return
              drag.current = null
              const sheet = panel.current
              if (!sheet) return
              const start = getComputedStyle(sheet).transform
              overlay.current?.style.removeProperty('--drag-offset')
              if (!reducedMotion()) {
                motion.current = sheet.animate([{ transform: start }, { transform: 'translateY(0)' }],
                  { duration: 260, easing: 'cubic-bezier(0.22, 0.8, 0.32, 1)' })
              }
            }}>
            <div className="sheet-grip" aria-hidden="true">
              <span />
            </div>
            <XStack
              position="sticky"
              top={0}
              zIndex={2}
              alignItems="center"
              justifyContent="space-between"
              gap="$md"
              paddingHorizontal="$lg"
              paddingVertical={mobile ? '$sm' : '$md'}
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
              <IconButton icon="close" onPress={() => close()} ariaLabel="Cerrar" />
            </XStack>
          </div>

          {bodyHeader}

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

function lockDocument() {
  const body = document.body
  const previousOverflow = body.style.overflow
  const previousTop = body.style.top
  const previousScroll = window.scrollY
  const previousX = window.scrollX
  const coarse = window.matchMedia(TOUCH_QUERY).matches

  body.style.overflow = 'hidden'
  if (coarse) {
    body.style.top = `-${previousScroll}px`
    body.classList.add('modal-scroll-locked')
  }

  // Safari puede desplazar el documento al abrir el teclado.
  const pin = () => {
    if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0)
  }
  if (coarse) window.addEventListener('scroll', pin, { passive: true })
  return () => {
    window.removeEventListener('scroll', pin)
    body.classList.remove('modal-scroll-locked')
    body.style.top = previousTop
    body.style.overflow = previousOverflow
    if (coarse) window.scrollTo(previousX, previousScroll)
  }
}

function freezeShell() {
  const shell = document.querySelector<HTMLElement>('.app-shell')
  if (!shell) return
  const previous = shell.inert
  const bounds = shell.getBoundingClientRect()
  shell.style.setProperty('--frozen-shell-height', bounds.height + 'px')
  shell.style.setProperty('--frozen-shell-top', bounds.top + 'px')
  shell.setAttribute('data-movement-open', '')
  shell.inert = true

  return () => {
    shell.inert = previous
    shell.removeAttribute('data-movement-open')
    shell.style.removeProperty('--frozen-shell-height')
    shell.style.removeProperty('--frozen-shell-top')
  }
}
