import { useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Popover, XStack, YStack, useThemeName } from 'tamagui'
import { CONTROL_HEIGHT, CSS_TRANSITION, focusOutline } from '@/constants/ui'
import { palette } from '@/constants/webTheme'
import { useMobileSheet } from '@/hooks/useMobileSheet'
import { ActionRow } from './ActionRow'
import { AppIcon } from './Icon'
import { Modal, type ModalHandle } from './Modal'

type Action = {
  title: string
  icon: string
  subtitle?: string
  ariaLabel?: string
  disabled?: boolean
  onPress: () => void
}

function navigate(event: KeyboardEvent<HTMLDivElement>) {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
  const index = items.findIndex(item => item === document.activeElement)
  const next = {
    ArrowDown: (index + 1) % items.length,
    ArrowUp: (index + items.length - 1) % items.length,
    Home: 0,
    End: items.length - 1,
  }[event.key]
  if (next === undefined) return
  event.preventDefault()
  items[next]?.focus()
}

export function ActionsMenu({ label, actions, icon = 'ellipsis-horizontal', active = false }: {
  icon?: string
  active?: boolean
  label: string
  actions: Action[]
}) {
  const [open, setOpen] = useState(false)
  const mobile = useMobileSheet()
  const theme = useThemeName()
  const sheet = useRef<ModalHandle>(null)
  const list = useRef<HTMLDivElement>(null)

  function select(action: Action) {
    const run = () => {
      setOpen(false)
      action.onPress()
    }
    if (mobile) sheet.current?.(run)
    else run()
  }

  const trigger = (
    <XStack role="button" tabIndex={0} aria-label={label} aria-haspopup={mobile ? 'dialog' : 'menu'} aria-expanded={open}
      className="field-control ui-press" width={CONTROL_HEIGHT} height={CONTROL_HEIGHT} flexShrink={0}
      alignItems="center" justifyContent="center" cursor="pointer" backgroundColor="$card"
      borderRadius="$md" borderWidth={1} borderColor={open || active ? '$primary' : '$border'}
      hoverStyle={{ borderColor: '$primary' }} focusVisibleStyle={focusOutline} style={{ transition: CSS_TRANSITION }}
      onPress={mobile ? () => setOpen(true) : undefined}
      onKeyDown={event => {
        const key = (event as unknown as { key: string }).key
        if (key === 'Enter' || key === ' ' || key === 'ArrowDown') {
          event.preventDefault()
          setOpen(true)
        }
      }}>
      <AppIcon name={icon} size={22} color={open || active ? palette.primary : palette.textSecondary} />
    </XStack>
  )
  const rows = actions.map(action => (
    <ActionRow key={action.title} {...action} compact={!mobile} menuItem={!mobile} onPress={() => select(action)} />
  ))

  if (mobile) {
    const host = open && document.getElementById('sheet-root')
    return <>{trigger}{host && createPortal(
      <Modal ref={sheet} open title={label} className={`t_${theme}`} onClose={() => setOpen(false)}>
        <YStack gap="$xs">{rows}</YStack>
      </Modal>, host
    )}</>
  }

  return (
    <Popover open={open} onOpenChange={setOpen} offset={6} placement="bottom-end" zIndex={100000}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Content className="selector-menu" width={264} padding={0} borderWidth={1}
        borderColor="$border" borderRadius="$lg" backgroundColor="$card" overflow="hidden"
        onOpenAutoFocus={event => {
          event.preventDefault()
          list.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true })
        }}>
        <div ref={list} role="menu" style={{ width: '100%' }} aria-label={label} onKeyDown={navigate}>
          <YStack style={{ animation: 'popover-in 120ms ease-out' }}>{rows}</YStack>
        </div>
      </Popover.Content>
    </Popover>
  )
}
