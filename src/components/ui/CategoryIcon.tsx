import { buttonKeys } from '@/utils/buttonKeys'
import { categoryInk, palette, translucent } from '@/constants/webTheme'
import { styled, Text, View, XStack } from 'tamagui'

import { AppIcon } from '@/components/ui/Icon'
import { formatNumber } from '@/utils/format'

// ═══════════════════════════════════════════════════════════════
// 🎯 CategoryIcon — círculo de color con el icono de la categoría
//    Misma API que el componente de la app móvil.
// ═══════════════════════════════════════════════════════════════

const Badge = styled(View, {
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
})

type Props = {
  icon: string
  color: string
  size?: number
  categories?: readonly { name: string; icon: string; color: string }[]
}

export function CategoryIcon({ icon, color, size = 44, categories }: Props) {
  if (categories && categories.length > 1) {
    const [main, second, third] = categories
    const more = categories.length > 3 ? `+${formatNumber(categories.length - 2)}` : null
    const splitRight = categories.length > 2
    return (
      <XStack
        width={size}
        height={size}
        borderRadius="$full"
        overflow="hidden"
        flexShrink={0}
        role="img"
        aria-label={categories.map((category) => category.name).join(', ')}>
        <Badge flex={1} backgroundColor={translucent(main.color, 13)} aria-hidden>
          <AppIcon name={main.icon} size={Math.round(size * 0.38)} color={categoryInk(main.color)} />
        </Badge>
        <View width="50%" flexDirection="column" borderLeftWidth={1} borderLeftColor="$card" aria-hidden>
          <Badge flex={1} backgroundColor={translucent(second.color, 13)}>
            <AppIcon name={second.icon} size={Math.round(size * (splitRight ? 0.29 : 0.38))} color={categoryInk(second.color)} />
          </Badge>
          {more ? (
            <Badge flex={1} borderTopWidth={1} borderTopColor="$card" backgroundColor="$background">
              <Text fontSize={Math.round(size * 0.24)} fontWeight="800" color="$textSecondary" lineHeight={size / 2}>
                {more}
              </Text>
            </Badge>
          ) : third ? (
            <Badge flex={1} borderTopWidth={1} borderTopColor="$card" backgroundColor={translucent(third.color, 13)}>
              <AppIcon name={third.icon} size={Math.round(size * 0.29)} color={categoryInk(third.color)} />
            </Badge>
          ) : null}
        </View>
      </XStack>
    )
  }

  return (
    <Badge
      width={size}
      height={size}
      borderRadius={size / 2}
      backgroundColor={translucent(color, 13)}>
      <AppIcon name={icon} size={Math.round(size * 0.5)} color={categoryInk(color)} />
    </Badge>
  )
}

// ═══════════════════════════════════════════════════════════════
// 🔲 IconButton — botón cuadrado con icono (headers, acciones)
// ═══════════════════════════════════════════════════════════════

export function IconButton({
  icon,
  color = palette.text,
  size = 20,
  onPress,
  ariaLabel,
  danger = false,
}: {
  icon: string
  color?: string
  size?: number
  onPress: () => void
  ariaLabel: string
  danger?: boolean
}) {
  return (
    <XStack
      className="icon-button"
      {...buttonKeys(onPress)}
      width={38}
      height={38}
      alignItems="center"
      justifyContent="center"
      borderRadius="$md"
      cursor="pointer"
      hoverStyle={{ backgroundColor: '$background' }}
      pressStyle={{ opacity: 0.6 }}
      onPress={onPress}
      aria-label={ariaLabel}
      role="button">
      <AppIcon name={icon} size={size} color={danger ? palette.expense : color} />
    </XStack>
  )
}

// ═══════════════════════════════════════════════════════════════
// 🏷️ Pill — etiqueta/chip de solo lectura
// ═══════════════════════════════════════════════════════════════

export function Pill({
  icon,
  component,
  label,
  color,
  backgroundColor = '$background',
}: {
  icon?: string
  component?: React.ReactNode
  label: string
  color?: string
  backgroundColor?: string
}) {
  return (
    <XStack
      alignItems="center"
      gap="$xs"
      paddingHorizontal="$sm"
      paddingVertical={4}
      borderRadius="$full"
      backgroundColor={backgroundColor}>
      {component ?? (icon ? <AppIcon name={icon} size={13} color={color} /> : null)}
      <Text fontSize={12} color={color ?? '$tabIconDefault'} numberOfLines={1}>
        {label}
      </Text>
    </XStack>
  )
}
