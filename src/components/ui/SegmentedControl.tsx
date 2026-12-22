import { useSelectionMotion } from '@/hooks/useSelectionMotion'
import { buttonKeys } from '@/utils/buttonKeys'
import { Text, XStack } from 'tamagui'

import { CSS_TRANSITION, focusOutline } from '@/constants/ui'

export function SegmentedControl<Value extends string>({
  label,
  options,
  size = 'sm',
  value,
  onChange,
}: {
  label: string
  size?: 'sm' | 'md'
  options: readonly { key: Value; label: string }[]
  value: Value
  onChange: (value: Value) => void
}) {
  const group = useSelectionMotion(value)
  return (
    <XStack
      ref={group}
      className="segmented-control"
      role="group"
      aria-label={label}
      flexWrap={size === 'md' ? 'wrap' : 'nowrap'}
      gap={2}
      padding={2}
      borderRadius="$md"
      borderWidth={1}
      borderColor="$border"
      backgroundColor="$background">
      {options.map((option) => {
        const active = value === option.key
        return (
          <XStack
            key={option.key}
            height={size === 'md' ? 34 : 26}
            paddingHorizontal={size === 'md' ? '$md' : '$sm'}
            borderRadius="$sm"
            alignItems="center"
            justifyContent="center"
            cursor="pointer"
            style={{ transition: CSS_TRANSITION }}
            backgroundColor={active ? '$primaryLight' : 'transparent'}
            pressStyle={{ opacity: 0.8 }}
            focusVisibleStyle={focusOutline}
            onPress={() => onChange(option.key)}
            {...buttonKeys(() => onChange(option.key))}
            role="button"
            aria-pressed={active}
            aria-label={option.label}>
            <Text fontSize={size === 'md' ? 12 : 11} fontWeight="700" color={active ? '$primary' : '$tabIconDefault'}>
              {option.label}
            </Text>
          </XStack>
        )
      })}
    </XStack>
  )
}
