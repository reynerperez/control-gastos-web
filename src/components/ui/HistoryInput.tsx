import { useId, useMemo, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react'
import { Input, Text, XStack, YStack } from 'tamagui'

import { TextInput } from '@/components/ui/Field'
import { CSS_TRANSITION } from '@/constants/ui'
import { useData } from '@/hooks/useData'
import { getHistorySuggestions, type HistoryScope, type HistorySuggestion } from '@/utils/historySuggestions'

type Props = Pick<ComponentProps<typeof TextInput>, 'aria-label' | 'autoCapitalize' |
  'borderColor' | 'enterKeyHint' | 'placeholder' | 'readOnly'> & HistoryScope & {
  value: string
  onChangeText: (value: string) => void
  inline?: boolean
  decorate?: (input: ReactNode) => ReactNode
  onSelectSuggestion?: (suggestion: HistorySuggestion) => void
  renderSuggestionDetail?: (suggestion: HistorySuggestion) => ReactNode
}

export function HistoryInput({
  value, onChangeText, type, field, merchant, excludeId, inline, decorate,
  onSelectSuggestion, renderSuggestionDetail, readOnly, ...inputProps
}: Props) {
  const { operations } = useData()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const suggestions = useMemo(() => open && !readOnly
    ? getHistorySuggestions(operations, value, { type, field, merchant, excludeId })
    : [], [operations, value, type, field, merchant, excludeId, open, readOnly])
  const shown = suggestions.length > 0
  const active = suggestions[activeIndex]

  function close() {
    setOpen(false)
    setActiveIndex(-1)
  }

  function select(suggestion: HistorySuggestion) {
    onChangeText(suggestion.label)
    onSelectSuggestion?.(suggestion)
    close()
  }

  function onKeyDown(event: KeyboardEvent) {
    if (readOnly || event.nativeEvent.isComposing) return
    if (shown && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (shown && event.key === 'Enter' && active) {
      event.preventDefault()
      select(active)
    } else if (event.key === 'ArrowDown' || (shown && event.key === 'ArrowUp')) {
      if (!shown && open) return
      event.preventDefault()
      setOpen(true)
      setActiveIndex(event.key === 'ArrowDown'
        ? Math.min(activeIndex + 1, Math.max(0, suggestions.length - 1))
        : Math.max(0, activeIndex - 1))
    }
  }

  const Control = inline ? Input : TextInput
  const input = (
    <Control
      {...(inline ? {
        unstyled: true, height: 26, width: '100%', paddingVertical: 0, paddingHorizontal: 4,
        fontSize: 15, fontWeight: '600', color: '$text', placeholderTextColor: '$tabIconDefault',
        cursor: readOnly ? 'default' : 'text',
        style: { transition: CSS_TRANSITION, caretColor: readOnly ? 'transparent' : 'currentColor' },
      } : {})}
      {...inputProps}
      data-warning={inputProps.borderColor ? 'true' : undefined}
      value={value}
      readOnly={readOnly}
      tabIndex={readOnly ? -1 : undefined}
      role={readOnly ? undefined : 'combobox'}
      aria-autocomplete={readOnly ? undefined : 'list'}
      aria-expanded={readOnly ? undefined : shown}
      aria-controls={shown ? id : undefined}
      aria-activedescendant={active ? id + '-' + activeIndex : undefined}
      autoComplete="off"
      onFocus={() => setOpen(true)}
      onBlur={close}
      onChangeText={(text) => {
        onChangeText(text)
        setActiveIndex(-1)
        setOpen(true)
      }}
    />
  )

  return (
    <div onKeyDown={onKeyDown} style={{ position: 'relative' }}>
      {decorate ? decorate(input) : input}
      {shown ? (
        <div id={id} role="listbox" aria-label="Sugerencias del historial"
          style={inline ? undefined : { position: 'absolute', top: '100%', width: '100%', zIndex: 2 }}>
          <YStack className="history-suggestions" marginTop="$xs" padding="$xs" borderWidth={1} borderColor="$border"
            backgroundColor="$card" overflow="hidden">
            {suggestions.map((suggestion, index) => (
              <XStack key={suggestion.label} id={id + '-' + index} role="option"
                aria-selected={index === activeIndex} tabIndex={-1} alignItems="center" gap="$sm"
                paddingHorizontal="$sm" paddingVertical="$sm" cursor="pointer"
                style={{ transition: CSS_TRANSITION }}
                backgroundColor={index === activeIndex ? '$surfaceHover' : undefined}
                hoverStyle={{ backgroundColor: '$surfaceHover' }}
                onMouseDown={(event) => event.preventDefault()}
                onPress={(event) => {
                  event.stopPropagation()
                  select(suggestion)
                }}>
                <Text flex={1} color="$text" fontSize={14}>{suggestion.label}</Text>
                {renderSuggestionDetail?.(suggestion)}
              </XStack>
            ))}
          </YStack>
        </div>
      ) : null}
    </div>
  )
}
