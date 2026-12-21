import { useFeedback } from '@/hooks/useFeedback'
import { palette, getPaymentMethodColor, translucent } from '@/constants/webTheme'
import { useRef, useMemo, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { isFinancedPaymentMethod, getPaymentMethodIcon } from '@/utils/paymentMethod'
import { Button } from '@/components/ui/Button'
import { FormError, SectionLabel, TextInput } from '@/components/ui/Field'
import { AppIcon } from '@/components/ui/Icon'
import { Modal, type ModalHandle } from '@/components/ui/Modal'
import { CSS_TRANSITION } from '@/constants/ui'
import { PAYMENT_TYPE_OPTIONS } from '@/constants/settings'
import { useHolidays } from '@/contexts/HolidaysContext'
import { useData } from '@/hooks/useData'
import { GraceDaysType, PaymentMethod, PaymentMethodType } from '@/types'
import { resolveDueDate } from '@/utils/bankingDates'
import { nextClosingDate } from '@/utils/creditCardRecommendation'
import { formatDateLabel, toISODate } from '@/utils/format'

const typeColor = getPaymentMethodColor

/**
 * PaymentMethodEditorModal — alta/edición/borrado de un método de pago.
 *
 * La fecha de pago se deriva del corte: días de gracia o un día fijo del mes.
 */
export function PaymentMethodEditorModal({
  editing,
  onClose,
}: {
  editing: PaymentMethod | null
  onClose: () => void
}) {
  const notify = useFeedback()
  const modal = useRef<ModalHandle>(null)
  const { addPaymentMethod, updatePaymentMethod, deletePaymentMethod } = useData()
  const { holidays } = useHolidays()

  const [name, setName] = useState(editing?.name ?? '')
  const [type, setType] = useState<PaymentMethodType>(editing?.type ?? 'cash')
  const [cardholderName, setCardholderName] = useState(editing?.cardholder_name ?? '')
  const [lastFourDigits, setLastFourDigits] = useState(editing?.last_four_digits ?? '')
  const [closingDay, setClosingDay] = useState(
    editing?.closing_day ? String(editing.closing_day) : ''
  )
  const [graceDays, setGraceDays] = useState(
    String(editing?.grace_days ?? 20)
  )
  const [graceType, setGraceType] = useState<GraceDaysType>(
    editing?.grace_days_type === 'business' ? 'business' : 'natural'
  )
  const [dueMode, setDueMode] = useState<'grace' | 'fixed'>(
    editing?.due_day != null ? 'fixed' : 'grace'
  )
  const [dueDay, setDueDay] = useState(
    editing?.due_day != null ? String(editing.due_day) : ''
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const parsedClosing = closingDay ? parseInt(closingDay, 10) : null
  const parsedGrace = graceDays ? parseInt(graceDays, 10) : null
  const parsedDueDay = dueDay ? parseInt(dueDay, 10) : null

  const preview = useMemo(() => {
    if (
      !isFinancedPaymentMethod(type) ||
      !parsedClosing ||
      parsedClosing < 1 ||
      parsedClosing > 31
    ) {
      return null
    }
    if (
      dueMode === 'fixed' &&
      (parsedDueDay === null ||
        !Number.isInteger(parsedDueDay) ||
        parsedDueDay < 1 ||
        parsedDueDay > 31)
    ) {
      return null
    }
    const closingDate = nextClosingDate(new Date(), parsedClosing)
    return resolveDueDate(
      closingDate,
      {
        grace_days: parsedGrace,
        grace_days_type: graceType,
        due_day: dueMode === 'fixed' ? parsedDueDay : null,
      },
      holidays
    )
  }, [
    type,
    parsedClosing,
    parsedGrace,
    graceType,
    dueMode,
    parsedDueDay,
    holidays,
  ])

  const onSave = async () => {
    if (!name.trim()) {
      setError('Escribe un nombre para el método de pago.')
      return
    }
    if (type !== 'cash' && lastFourDigits && !/^[0-9]{4}$/.test(lastFourDigits)) {
      setError('La terminación de la tarjeta debe tener exactamente cuatro dígitos.')
      return
    }
    if (parsedClosing !== null && (parsedClosing < 1 || parsedClosing > 31)) {
      setError('El día de corte debe estar entre 1 y 31.')
      return
    }
    if (isFinancedPaymentMethod(type)) {
      if (!parsedClosing) {
        setError('Configura el día de corte de la tarjeta.')
        return
      }
      if (dueMode === 'fixed') {
        if (
          parsedDueDay === null ||
          !Number.isInteger(parsedDueDay) ||
          parsedDueDay < 1 ||
          parsedDueDay > 31
        ) {
          setError('El día de pago debe estar entre 1 y 31.')
          return
        }
      } else if (parsedGrace === null || parsedGrace < 0 || parsedGrace > 60) {
        setError('Los días de gracia deben estar entre 0 y 60.')
        return
      }
    }

    setSaving(true)
    setError(null)
    try {
      const payload = {
        name: name.trim(),
        type,
        cardholder_name:
          type === 'cash' ? null : cardholderName.trim() || null,
        last_four_digits: type === 'cash' ? null : lastFourDigits || null,
        closing_day: isFinancedPaymentMethod(type) ? parsedClosing : null,
        grace_days: isFinancedPaymentMethod(type) ? parsedGrace ?? 20 : 20,
        grace_days_type: isFinancedPaymentMethod(type) ? graceType : ('natural' as const),
        due_day: isFinancedPaymentMethod(type) && dueMode === 'fixed' ? parsedDueDay : null,
      }
      if (editing) {
        await updatePaymentMethod(editing.id, payload)
      } else {
        await addPaymentMethod(payload)
      }
      notify(editing ? 'Método de pago actualizado' : 'Método de pago agregado')
      modal.current?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async () => {
    if (!editing) return
    if (!window.confirm('¿Eliminar el método de pago? También se eliminarán sus cortes confirmados y sus abonos.')) return
    setSaving(true)
    try {
      await deletePaymentMethod(editing.id)
      notify('Método de pago eliminado')
      modal.current?.()
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <Modal
      ref={modal}
      open
      onClose={onClose}
      title={editing ? 'Editar método de pago' : 'Nuevo método de pago'}
      width={560}
      footer={
        <XStack gap="$md">
          {editing ? (
            <Button title="Eliminar" variant="ghost" onPress={() => void onDelete()} disabled={saving} />
          ) : null}
          <Button title="Guardar" onPress={() => void onSave()} loading={saving} flex={1} />
        </XStack>
      }>
      <YStack gap="$sm">
        <SectionLabel>Nombre</SectionLabel>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Ej. Tarjeta de Crédito"
          aria-label="Nombre del método de pago"
        />
      </YStack>

      <YStack gap="$sm">
        <SectionLabel>Tipo</SectionLabel>
        <XStack gap="$sm" flexWrap="wrap">
          {PAYMENT_TYPE_OPTIONS.map((option) => {
            const active = type === option.key
            const color = typeColor(option.key)
            return (
              <XStack
                key={option.key}
                flex={1}
                flexBasis="45%"
                height={44}
                alignItems="center"
                justifyContent="center"
                gap="$xs"
                borderRadius="$md"
                borderWidth={1}
                cursor="pointer"
                pressStyle={{ opacity: 0.75 }}
                borderColor={active ? color : palette.borderStrong}
                backgroundColor={active ? translucent(color, 9) : '$card'}
                role="button"
                aria-label={`Tipo ${option.label}`}
                aria-pressed={active}
                onPress={() => {
                  setType(option.key)
                  if (!isFinancedPaymentMethod(option.key)) {
                    setClosingDay('')
                    setDueDay('')
                    setDueMode('grace')
                  }
                  if (option.key === 'cash') {
                    setCardholderName('')
                  }
                }}>
                <AppIcon name={getPaymentMethodIcon(option.key)} size={16} color={active ? color : palette.muted} />
                <Text fontSize={13} fontWeight={active ? '700' : '500'} color={active ? '$text' : '$tabIconDefault'}>
                  {option.label}
                </Text>
              </XStack>
            )
          })}
        </XStack>
      </YStack>

      {type === 'departmental' ? (
        <Text fontSize={12} color="$tabIconDefault">
          Conserva sus cortes, pagos y MSI, pero no participa en las recomendaciones.
        </Text>
      ) : null}

      {type !== 'cash' ? (
        <YStack gap="$sm">
          <SectionLabel hint="Opcional">A nombre de</SectionLabel>
          <TextInput
            value={cardholderName}
            onChangeText={setCardholderName}
            placeholder="Ej. Reyner Pérez"
            aria-label="Nombre del titular de la tarjeta"
          />
        </YStack>
      ) : null}

      {type !== 'cash' ? (
        <YStack gap="$sm">
          <SectionLabel hint="Opcional">Últimos cuatro dígitos</SectionLabel>
          <TextInput
            value={lastFourDigits}
            onChangeText={setLastFourDigits}
            placeholder="Ej. 0042"
            inputMode="numeric"
            autoComplete="off"
            aria-label="Últimos cuatro dígitos de la tarjeta"
          />
        </YStack>
      ) : null}

      {isFinancedPaymentMethod(type) ? (
        <>
          <YStack gap="$sm">
            <SectionLabel>Día de corte</SectionLabel>
            <TextInput
              value={closingDay}
              onChangeText={setClosingDay}
              placeholder="15"
              inputMode="numeric"
              aria-label="Día de corte"
            />
          </YStack>

          <YStack gap="$sm">
            <SectionLabel>Fecha de pago</SectionLabel>
            <XStack gap="$sm">
              {(
                [
                  { key: 'grace' as const, label: 'Días de gracia' },
                  { key: 'fixed' as const, label: 'Día fijo del mes' },
                ]
              ).map((option) => {
                const active = dueMode === option.key
                return (
                  <XStack
                    key={option.key}
                    flex={1}
                    height={40}
                    alignItems="center"
                    justifyContent="center"
                    borderRadius="$md"
                    borderWidth={1}
                    borderColor={active ? palette.primary : palette.borderStrong}
                    backgroundColor={active ? translucent(palette.primary, 9) : '$card'}
                    cursor="pointer"
                    pressStyle={{ opacity: 0.75 }}
                    style={{ transition: CSS_TRANSITION }}
                    onPress={() => setDueMode(option.key)}
                    role="button"
                    aria-label={option.label}
                    aria-pressed={active}>
                    <Text
                      fontSize={13}
                      fontWeight="700"
                      color={active ? '$primary' : '$tabIconDefault'}>
                      {option.label}
                    </Text>
                  </XStack>
                )
              })}
            </XStack>
          </YStack>

          {dueMode === 'grace' ? (
            <>
              <YStack gap="$sm">
                <SectionLabel>Días de gracia</SectionLabel>
                <TextInput
                  value={graceDays}
                  onChangeText={setGraceDays}
                  placeholder="20"
                  inputMode="numeric"
                  aria-label="Días de gracia"
                />
              </YStack>

              <YStack gap="$sm">
                <SectionLabel>Tipo de días</SectionLabel>
                <XStack gap="$sm">
                  {(
                    [
                      { key: 'natural' as const, label: 'Naturales' },
                      { key: 'business' as const, label: 'Hábiles' },
                    ]
                  ).map((option) => {
                    const active = graceType === option.key
                    return (
                      <XStack
                        key={option.key}
                        flex={1}
                        height={40}
                        alignItems="center"
                        justifyContent="center"
                        borderRadius="$md"
                        borderWidth={1}
                        borderColor={active ? palette.primary : palette.borderStrong}
                        backgroundColor={active ? translucent(palette.primary, 9) : '$card'}
                        cursor="pointer"
                        pressStyle={{ opacity: 0.75 }}
                        style={{ transition: CSS_TRANSITION }}
                        onPress={() => setGraceType(option.key)}
                        role="button"
                        aria-label={`Días ${option.label}`}
                        aria-pressed={active}>
                        <Text
                          fontSize={13}
                          fontWeight="700"
                          color={active ? '$primary' : '$tabIconDefault'}>
                          {option.label}
                        </Text>
                      </XStack>
                    )
                  })}
                </XStack>
              </YStack>
            </>
          ) : (
            <YStack gap="$sm">
              <SectionLabel>Día de pago</SectionLabel>
              <TextInput
                value={dueDay}
                onChangeText={setDueDay}
                placeholder="9"
                inputMode="numeric"
                aria-label="Día de pago fijo"
              />
            </YStack>
          )}

          <YStack
            gap={4}
            padding="$md"
            borderRadius="$md"
            backgroundColor={translucent(palette.primary, 6)}
            borderWidth={1}
            borderColor={translucent(palette.primary, 20)}>
            <XStack alignItems="center" gap="$xs">
              <AppIcon name="calendar-outline" size={15} color={palette.primary} />
              <Text fontSize={12} fontWeight="800" color="$primary">
                {preview
                  ? `Próximo pago: ${formatDateLabel(toISODate(preview.dueDate))}`
                  : dueMode === 'fixed'
                    ? 'Configura el día de pago fijo'
                    : 'Configura el corte y los días de gracia'}
              </Text>
            </XStack>
            {preview ? (
              <Text fontSize={11} color="$tabIconDefault">
                {preview.mode === 'fixed_day'
                  ? `Se paga el día ${preview.dueDay} de cada mes · fecha exacta, no se recorre`
                  : `${preview.graceDays} días ${graceType === 'business' ? 'hábiles bancarios' : 'naturales'}${preview.adjusted
                    ? ' · ajustado al siguiente día hábil por caer en inhábil'
                    : ''}`}
              </Text>
            ) : null}
          </YStack>
        </>
      ) : null}

      {error ? <FormError>{error}</FormError> : null}
    </Modal>
  )
}
