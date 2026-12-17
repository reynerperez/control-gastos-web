import { palette } from '@/constants/webTheme'
import { useId, type ReactNode } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { AppIcon } from '@/components/ui/Icon'
import { CSS_TRANSITION, focusOutline, TYPO } from '@/constants/ui'

export function CollapsibleGroup({
  title,
  toggleLabel = title,
  countLabel,
  summary,
  expanded,
  onToggle,
  variant = 'card',
  children,
}: {
  title: string
  toggleLabel?: string
  countLabel: string
  summary?: ReactNode
  expanded: boolean
  onToggle: () => void
  variant?: 'card' | 'section'
  children: ReactNode
}) {
  const section = variant === 'section'
  const contentId = useId()
  const countId = `${contentId}-count`
  const summaryId = `${contentId}-summary`
  const chevron = (
    <AppIcon name={expanded ? 'chevron-down' : 'chevron-forward'} size={section ? 16 : 14} color={palette.muted} />
  )

  return (
    <YStack
      className={section ? undefined : 'group-card'}
      gap={section && expanded ? '$lg' : undefined}
      borderRadius="$lg"
      borderWidth={section ? 0 : 1}
      borderColor="$border"
      backgroundColor={section ? undefined : '$card'}
      overflow={section ? undefined : 'hidden'}>
      <XStack
        alignItems="center"
        justifyContent="space-between"
        gap="$md"
        paddingLeft={section ? '$xs' : '$md'}
        paddingRight={section ? 0 : '$md'}
        paddingVertical={section ? '$xs' : '$sm'}
        backgroundColor={section ? undefined : '$background'}
        cursor="pointer"
        style={{ transition: CSS_TRANSITION }}
        hoverStyle={section ? undefined : { backgroundColor: '$surfaceHover' }}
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
        aria-describedby={section ? (summary ? `${countId} ${summaryId}` : countId) : undefined}
        aria-label={`${expanded ? 'Contraer' : 'Expandir'} ${toggleLabel}`}>
        <XStack alignItems="center" gap="$sm" minWidth={0} flex={section ? 1 : undefined}>
          {section ? null : chevron}
          {section ? (
            <YStack flex={1} minWidth={0} gap={2}>
              <Text {...TYPO.section} fontSize={19} color="$text" numberOfLines={2}>{title}</Text>
              <Text id={countId} {...TYPO.micro} color="$textSecondary">{countLabel}</Text>
            </YStack>
          ) : (
            <>
              <Text {...TYPO.label} color="$textSecondary" numberOfLines={1}>{title}</Text>
              <Text fontSize={11} fontWeight="600" color="$tabIconDefault">· {countLabel}</Text>
            </>
          )}
        </XStack>
        {section || summary ? (
          <XStack alignItems="center" gap="$sm" flexShrink={0}>
            {summary ? <YStack id={summaryId}>{summary}</YStack> : null}
            {section ? chevron : null}
          </XStack>
        ) : null}
      </XStack>
      <YStack
        id={contentId}
        gap={section ? '$lg' : undefined}>
        {expanded ? children : null}
      </YStack>
    </YStack>
  )
}
