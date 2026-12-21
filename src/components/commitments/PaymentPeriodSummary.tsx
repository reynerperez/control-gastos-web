import { Text, XStack, YStack } from 'tamagui'

import { AppIcon } from '@/components/ui/Icon'
import { formatCurrency } from '@/utils/format'

/** Contenido común de las filas de saldo anterior y consumo en curso. */
export function PaymentPeriodSummary({ label, amount, hint, late = false }: {
  label: string
  amount: number
  hint?: string
  late?: boolean
}) {
  return (
    <XStack alignItems="center" gap="$sm" padding="$sm">
      <YStack flex={1} gap="$xs">
        <Text color={late ? '$expense' : '$textSecondary'} fontWeight="600" fontSize={13}>{label}</Text>
        {hint && <Text color="$textSecondary" fontSize={12}>{hint}</Text>}
      </YStack>
      <Text color={late ? '$expense' : '$text'} fontSize={14} fontWeight="700">{formatCurrency(amount)}</Text>
      <AppIcon name="chevron-forward" size={15} color="currentColor" />
    </XStack>
  )
}
