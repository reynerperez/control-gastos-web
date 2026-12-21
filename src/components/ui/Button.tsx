import { buttonKeys } from '@/utils/buttonKeys'
import { palette } from '@/constants/webTheme'
import { AppIcon } from './Icon'
import { Spinner, Text, XStack } from 'tamagui'

import { CONTROL_HEIGHT, CSS_TRANSITION, focusOutline } from '@/constants/ui'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'

type Props = {
  title: string
  icon?: string
  ariaLabel?: string
  onPress: () => void
  variant?: Variant
  loading?: boolean
  disabled?: boolean
  size?: 'md' | 'sm'
  flex?: number
}

/**
 * Button — botón web con estados consistentes (hover, press, loading,
 * disabled) y foco de teclado.
 */
export function Button({
  title,
  icon,
  ariaLabel = title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  size = 'md',
  flex,
}: Props) {
  const isDisabled = disabled || loading

  const backgroundColor =
    variant === 'primary'
      ? palette.primaryButton
      : variant === 'danger'
        ? '$expense'
        : variant === 'secondary'
          ? '$card'
          : 'transparent'

  const borderColor =
    variant === 'secondary' ? '$border' : variant === 'ghost' ? 'transparent' : 'transparent'

  const textColor = variant === 'primary' ? palette.onPrimaryButton : variant === 'danger' ? palette.onAction : '$text'

  return (
    <XStack
      className={size === 'sm' ? 'action-button compact' : 'action-button'}
      data-secondary={variant === "secondary" ? "true" : undefined}
      flex={flex}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      gap="$sm"
      height={size === 'md' ? CONTROL_HEIGHT : 36}
      paddingHorizontal={size === 'md' ? '$lg' : '$md'}
      borderRadius="$md"
      borderWidth={variant === 'secondary' ? 1 : 0}
      borderColor={borderColor}
      backgroundColor={backgroundColor}
      opacity={isDisabled ? 0.48 : 1}
      cursor={isDisabled ? 'not-allowed' : 'pointer'}
      style={{ transition: CSS_TRANSITION }}
      hoverStyle={
        isDisabled
          ? undefined
          : variant === 'primary'
            ? { backgroundColor: palette.primaryButtonHover }
            : { opacity: 0.92, backgroundColor: variant === 'secondary' ? '$surfaceHover' : backgroundColor }
      }
      pressStyle={isDisabled ? undefined : variant === 'primary'
        ? { backgroundColor: palette.primaryButtonPressed }
        : { opacity: 0.8 }}
      focusVisibleStyle={focusOutline}
      onPress={() => {
        if (!isDisabled) onPress()
      }}
      {...buttonKeys(onPress, isDisabled)}
      role="button"
      aria-busy={loading}
      aria-disabled={isDisabled}
      aria-label={ariaLabel}>
      {loading ? (
        <Spinner
          size="small"
          color={textColor}
        />
      ) : (
        <>
          {icon && <AppIcon name={icon} size={16} color={variant === 'primary' ? palette.onPrimaryButton : variant === 'danger' ? palette.onAction : palette.text} />}
          <Text fontSize={size === 'md' ? 14 : 13} fontWeight="700" color={textColor}>
            {title}
          </Text>
        </>
      )}
    </XStack>
  )
}
