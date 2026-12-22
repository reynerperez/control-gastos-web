import { Text, XStack, YStack } from 'tamagui'

import { formatCurrency } from '@/utils/format'

/** Contenido común de las filas de importes secundarios. */
export function PaymentPeriodSummary({ label, amount, hint, late = false }: {
  label: string
  amount: number
  hint?: string
  late?: boolean
}) {
  return (
    <XStack alignItems="center" gap="$sm">
      <YStack flex={1} minWidth={0} gap="$xs">
        <Text color={late ? '$expense' : '$textSecondary'} fontWeight={late ? '600' : '400'} fontSize={13}>{label}</Text>
        {hint && <Text color="$textSecondary" fontSize={12}>{hint}</Text>}
      </YStack>
      <Text color={late ? '$expense' : '$text'} fontSize={14} fontWeight="700">{formatCurrency(amount)}</Text>
    </XStack>
  )
}
