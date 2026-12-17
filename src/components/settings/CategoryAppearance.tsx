import { useRef } from 'react'
import { categoryInk, palette, translucent } from '@/constants/webTheme'
import { XStack, YStack } from 'tamagui'

import { SectionLabel } from '@/components/ui/Field'
import { AppIcon, ICON_OPTIONS } from '@/components/ui/Icon'
import { COLOR_OPTIONS } from '@/constants/settings'

export function CategoryAppearance({ icon, color, onIcon, onColor }: {
  icon: string
  color: string
  onIcon: (icon: string) => void
  onColor: (color: string) => void
}) {
  // Las categorías anteriores conservan su muestra seleccionada.
  const original = useRef(color).current
  const options = COLOR_OPTIONS.includes(original) ? COLOR_OPTIONS : [original, ...COLOR_OPTIONS]
  return (
    <>
      <YStack gap="$sm">
        <SectionLabel>Color</SectionLabel>
        <XStack flexWrap="wrap" gap="$sm">
          {options.map((option) => (
            <YStack
              key={option}
              width={34}
              height={34}
              borderRadius="$full"
              backgroundColor={option}
              borderWidth={color === option ? 3 : 0}
              borderColor={palette.text}
              cursor="pointer"
              pressStyle={{ opacity: 0.7 }}
              onPress={() => onColor(option)}
              role="button"
              aria-label={`Color ${option}`}
            />
          ))}
        </XStack>
      </YStack>

      <YStack gap="$sm">
        <SectionLabel>Ícono</SectionLabel>
        <XStack flexWrap="wrap" gap="$sm">
          {ICON_OPTIONS.map((option) => {
            const active = icon === option
            return (
              <XStack
                key={option}
                width={44}
                height={44}
                alignItems="center"
                justifyContent="center"
                borderRadius="$md"
                borderWidth={1}
                cursor="pointer"
                pressStyle={{ opacity: 0.7 }}
                backgroundColor={active ? translucent(color, 13) : '$background'}
                borderColor={active ? categoryInk(color) : palette.borderStrong}
                onPress={() => onIcon(option)}
                role="button"
                aria-label={`Ícono ${option}`}>
                <AppIcon name={option} size={22} color={active ? categoryInk(color) : palette.muted} />
              </XStack>
            )
          })}
        </XStack>
      </YStack>

    </>
  )
}
