import type { CSSProperties } from 'react'
import { Text, YStack } from 'tamagui'

import { palette } from '@/constants/webTheme'

export type DonutSlice = {
  label: string
  value: number
  color: string
}

type Props = {
  data: DonutSlice[]
  size?: number
  strokeWidth?: number
  activeIndex?: number
  onSelect?: (index: number) => void
  centerLabel?: string
  centerValue?: string
}

/**
 * DonutChart — misma gráfica que la app móvil, ahora en SVG nativo
 * (sin react-native-svg): círculos con strokeDasharray.
 */
export function DonutChart({
  data,
  size = 190,
  strokeWidth = 26,
  activeIndex = -1,
  onSelect,
  centerLabel,
  centerValue,
}: Props) {
  const radius = (size - strokeWidth) / 2 - 2
  const circumference = 2 * Math.PI * radius
  const total = data.reduce((sum, d) => sum + d.value, 0)

  let offset = 0
  const slices =
    total > 0
      ? data.map((d) => {
          const dash = (d.value / total) * circumference
          const slice = {
            color: d.color,
            dash,
            space: data.length > 1 ? Math.min(2, dash / 4) : 0,
            gap: circumference - dash,
            offset: -offset,
          }
          offset += dash
          return slice
        })
      : []

  return (
    <YStack
      width={size}
      height={size}
      alignItems="center"
      justifyContent="center"
      position="relative"
      flexShrink={0}>
      <svg className="spend-ring" style={{ '--ring-length': circumference } as CSSProperties}
        width={size} height={size} viewBox={`0 0 ${size} ${size}`} role={onSelect ? 'group' : 'img'} aria-label="Gastos por categoría">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={palette.border}
            strokeWidth={strokeWidth}
            fill="transparent"
          />
          {slices.map((s, index) => (
            <circle
              key={index}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={s.color}
              pointerEvents="visibleStroke"
              role={onSelect ? 'button' : undefined}
              aria-label={onSelect ? 'Explorar ' + data[index].label : undefined}
              aria-pressed={onSelect ? activeIndex === index : undefined}
              tabIndex={onSelect ? 0 : undefined}
              onKeyDown={onSelect ? event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelect(index)
                }
              } : undefined}
              strokeWidth={activeIndex === index ? strokeWidth + 4 : strokeWidth}
              opacity={activeIndex < 0 || activeIndex === index ? 1 : 0.38}
              style={{ cursor: onSelect ? 'pointer' : undefined }}
              onClick={onSelect ? () => onSelect(index) : undefined}
              strokeDasharray={`${s.dash - s.space} ${s.gap + s.space}`}
              strokeDashoffset={s.offset}
              fill="transparent"
            />
          ))}
        </g>
      </svg>

      <YStack
        key={`${centerLabel}:${centerValue}`}
        className="ui-reveal"
        pointerEvents="none"
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        alignItems="center"
        justifyContent="center">
        {centerValue ? (
          <Text fontSize={Math.min(20, (size - strokeWidth * 2 - 12) / (centerValue.length * 0.65))} fontWeight="800" color="$text">
            {centerValue}
          </Text>
        ) : null}
        {centerLabel ? (
          <Text maxWidth={size - strokeWidth * 2 - 24} numberOfLines={1} fontSize={12} color="$textSecondary">
            {centerLabel}
          </Text>
        ) : null}
      </YStack>
    </YStack>
  )
}
