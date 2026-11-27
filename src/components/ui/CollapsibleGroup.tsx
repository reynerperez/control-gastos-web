import { useId, type ReactNode } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { AppIcon } from '@/components/ui/Icon'
import { palette } from '@/constants/theme'
import { CSS_TRANSITION, focusOutline, TYPO } from '@/constants/ui'

export function CollapsibleGroup({
  title,
  countLabel,
  summary,
  expanded,
  onToggle,
  children,
}: {
  title: string
  countLabel: string
  summary?: string
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const contentId = useId()

  return (
    <YStack borderRadius="$lg" borderWidth={1} borderColor="$border" backgroundColor="$card" overflow="hidden">
      <XStack
        alignItems="center"
        justifyContent="space-between"
        gap="$md"
        paddingHorizontal="$md"
        paddingVertical="$sm"
        backgroundColor="$background"
        cursor="pointer"
        style={{ transition: CSS_TRANSITION }}
        hoverStyle={{ backgroundColor: '$surfaceHover' }}
        pressStyle={{ opacity: 0.7 }}
        focusVisibleStyle={focusOutline}
        onPress={onToggle}
        onKeyDown={(event) => {
          const key = (event as unknown as { key?: string }).key
          if (key === 'Enter' || key === ' ') {
            event.preventDefault()
            onToggle()
          }
        }}
        tabIndex={0}
        role="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        aria-label={`${expanded ? 'Contraer' : 'Expandir'} ${title}`}>
        <XStack alignItems="center" gap="$sm" minWidth={0}>
          <AppIcon name={expanded ? 'chevron-down' : 'chevron-forward'} size={14} color={palette.muted} />
          <Text {...TYPO.label} color="$textSecondary" numberOfLines={1}>
            {title}
          </Text>
          <Text fontSize={11} fontWeight="600" color="$tabIconDefault">
            · {countLabel}
          </Text>
        </XStack>
        {summary ? (
          <Text
            fontSize={12}
            fontWeight="700"
            color="$tabIconDefault"
            style={{ fontVariantNumeric: 'tabular-nums' }}>
            {summary}
          </Text>
        ) : null}
      </XStack>
      <YStack id={contentId}>{expanded ? children : null}</YStack>
    </YStack>
  )
}
