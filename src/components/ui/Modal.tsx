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

  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const element = overlay.current
    if (!open || !viewport || !element) return
    let frame = 0
    let revealField = false
    const sync = (reveal: boolean) => {
      // Al ampliar manualmente, dejamos que Safari desplace la pantalla.
      if (viewport.scale !== 1 || element.hasAttribute('data-exiting')) return
      element.style.setProperty('--visible-height', viewport.height + 'px')
      element.style.setProperty('--visible-top', viewport.offsetTop + 'px')

      // La diferencia descarta los cambios de altura de la barra de Safari.
      const focused = document.activeElement
      const editable = focused?.matches(
        'input:is([type="text"], [type="search"], [type="number"], :not([type])), textarea, [contenteditable="true"]'
      )
      const reduced = document.documentElement.clientHeight - viewport.height > 100
      const keyboardOpen = reduced && (
        Boolean(editable) || element.hasAttribute('data-keyboard-open')
      )
      element.toggleAttribute('data-keyboard-open', keyboardOpen)

      if (!keyboardOpen || !focused || !editable || !reveal) return
      const body = focused.closest<HTMLElement>('.modal-body')
      if (!body || !element.contains(body) || !focused.closest('.movement-form')) return
      revealInScrollArea(body, focused)
    }
    const syncViewport = (event: Event) => {
      revealField ||= event.type === 'resize'
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        sync(revealField)
        revealField = false
      })
    }
    const syncFocus = () => sync(true)
    sync(false)
    viewport.addEventListener('resize', syncViewport)
    viewport.addEventListener('scroll', syncViewport)
    document.addEventListener('focusin', syncFocus)
    return () => {
      window.cancelAnimationFrame(frame)
      viewport.removeEventListener('resize', syncViewport)
      viewport.removeEventListener('scroll', syncViewport)
      document.removeEventListener('focusin', syncFocus)
      element.removeAttribute('data-keyboard-open')
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      // Si hay un combobox/popover abierto, Escape lo cierra a él, no al modal
      if (event.key === 'Escape' && !hasOpenPopovers()) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [open, onClose])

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
