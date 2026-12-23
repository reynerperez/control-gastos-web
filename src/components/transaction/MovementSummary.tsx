import { Text, XStack } from 'tamagui'
import { translucent } from '@/constants/webTheme'
import { formatNumber } from '@/utils/format'

export function MovementCategoryBadge({ color, label }: { color: string; label: string }) {
  return (
    <XStack
      alignItems="center"
      minWidth={0}
      flexShrink={1}
      paddingHorizontal="$xs"
      paddingVertical={1}
      borderRadius="$full"
      backgroundColor={translucent(color, 10)}>
      <Text minWidth={0} flexShrink={1} fontSize={11} fontWeight="600" color="$textSecondary" numberOfLines={1}>
        {label}
      </Text>
    </XStack>
  )
}

export function BreakdownCount({ count }: { count: number }) {
  return (
    <Text fontSize={12} fontWeight="700" color="$textSecondary" flexShrink={0}>
      +{formatNumber(count)}
    </Text>
  )
}
