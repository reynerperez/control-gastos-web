import { Text, XStack } from 'tamagui'

import { CSS_TRANSITION, focusOutline } from '@/constants/ui'

export function SegmentedControl<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { key: Value; label: string }[]
  value: Value
  onChange: (value: Value) => void
}) {
  return (
    <XStack
      className="segmented-control"
      role="group"
      aria-label={label}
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
            height={26}
            paddingHorizontal="$sm"
            borderRadius="$sm"
            alignItems="center"
            justifyContent="center"
            cursor="pointer"
            style={{ transition: CSS_TRANSITION }}
            backgroundColor={active ? '$primaryLight' : 'transparent'}
            pressStyle={{ opacity: 0.8 }}
            focusVisibleStyle={focusOutline}
            onPress={() => onChange(option.key)}
            onKeyDown={(event) => {
              const key = (event as unknown as { key?: string }).key
              if (key === 'Enter' || key === ' ') {
                event.preventDefault()
                onChange(option.key)
              }
            }}
            tabIndex={0}
            role="button"
            aria-pressed={active}
            aria-label={option.label}>
            <Text fontSize={11} fontWeight="700" color={active ? '$primary' : '$tabIconDefault'}>
              {option.label}
            </Text>
          </XStack>
        )
      })}
    </XStack>
  )
}
