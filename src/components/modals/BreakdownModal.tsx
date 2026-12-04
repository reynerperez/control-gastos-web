import { useEffect, useMemo, useRef, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { FormError, SectionLabel, TextInput } from '@/components/ui/Field'
import { AppIcon } from '@/components/ui/Icon'
import { Modal, type ModalHandle } from '@/components/ui/Modal'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { SearchSelect, type SelectOption } from '@/components/ui/SearchSelect'
import { palette } from '@/constants/theme'
import { useData } from '@/hooks/useData'
import { BreakdownItemInput, PastPurchaseSuggestion } from '@/types'
import { formatCurrency } from '@/utils/format'
import { getTransactionLabel } from '@/utils/text'

import { ReceiptControl } from './ReceiptControl'

export type ScannedBreakdownItem = BreakdownItemInput & { categorySuggested: boolean }

type DraftItem = {
  key: string
  description: string
  category_id: string | null
  amount: number
  amountText?: string
  amountSuggested?: boolean
  categorySuggested?: boolean
}

let uid = 0
const nextKey = () => `item-${Date.now()}-${uid++}`

const MERCHANT_SUGGESTIONS = [
  { icon: 'cart', label: 'Walmart' },
  { icon: 'storefront-outline', label: 'OXXO' },
  { icon: 'cart', label: 'Tianguis' },
  { icon: 'storefront-outline', label: 'Amazon' },
  { icon: 'car', label: 'Gasolinera' },
  { icon: 'cafe', label: 'Restaurante' },
]

/**
 * Desglose de ticket — misma lógica que `app/breakdown-modal.tsx`:
 * reparte el total cobrado en ítems por categoría, con autocompletado de
 * compras pasadas y cierre rápido del saldo restante.
 */
export function BreakdownModal({
  open,
  transactionId,
  scannedItems,
  onClose,
}: {
  open: boolean
  transactionId?: string
  scannedItems?: ScannedBreakdownItem[]
  onClose: () => void
}) {
  if (!open || !transactionId) return null
  return <BreakdownDialog key={transactionId} transactionId={transactionId} scannedItems={scannedItems} onClose={onClose} />
}

function BreakdownDialog({ transactionId, scannedItems, onClose }: { transactionId: string; scannedItems?: ScannedBreakdownItem[]; onClose: () => void }) {
  const modal = useRef<ModalHandle>(null)
  const { transactions, categories, saveBreakdown, searchPastDetails } = useData()
  const editing = transactions.find((item) => item.id === transactionId || item.operation_id === transactionId)

  const operation = editing?.operation
  const expectedVersion = useRef(operation?.version)
  const availableCategories = useMemo(
    () => categories.filter((category) => category.type === editing?.type &&
      (!category.archived || editing?.details?.some((detail) => detail.category_id === category.id))),
    [categories, editing?.type, editing?.details]
  )

  const categoryOptions = useMemo<SelectOption[]>(
    () =>
      availableCategories.map((category) => ({
        id: category.id,
        label: category.name,
        icon: category.icon,
        color: category.color,
      })),
    [availableCategories]
  )

  const details = editing?.details ?? []
  const primaryDetail = details[0]

  /** ¿La transacción está sin desglosar? (1 detail placeholder con el total) */
  const isUnbroken =
    editing?.breakdown_status === 'pending' &&
    details.length === 1 &&
    Math.abs(details[0].unit_price * details[0].quantity - (operation?.amount ?? editing.amount)) < 0.01

  const [items, setItems] = useState<DraftItem[]>(() =>
    scannedItems?.map(item => ({
      key: nextKey(), description: item.description ?? '', category_id: item.category_id,
      amount: item.amount, amountText: item.amount > 0 ? String(item.amount) : '',
      amountSuggested: item.amount > 0, categorySuggested: item.categorySuggested,
    })) ?? (isUnbroken
      ? []
      : details.map((detail) => ({
          key: nextKey(),
          description: detail.description ?? '',
          category_id: detail.category_id,
          amount: detail.unit_price * detail.quantity,
        })))
  )
  const [merchant, setMerchant] = useState(editing?.merchant ?? '')
  const [concepto, setConcepto] = useState('')
  const [categoryId, setCategoryId] = useState<string | null>(() => {
    const preferred = availableCategories.find((category) => category.name === (editing?.type === 'income' ? 'Salario' : 'Despensa'))
    return details[0]?.category_id ?? preferred?.id ?? availableCategories[0]?.id ?? null
  })
  const [amountText, setAmountText] = useState('')
  const [suggestions, setSuggestions] = useState<PastPurchaseSuggestion[]>([])
  const [quickCatId, setQuickCatId] = useState<string | null>(() => {
    const preferred = availableCategories.find((category) => category.name === (editing?.type === 'income' ? 'Salario' : 'Despensa'))
    return details[0]?.category_id ?? preferred?.id ?? availableCategories[0]?.id ?? null
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const total = operation?.amount ?? editing?.amount ?? 0
  const assigned = useMemo(() => items.reduce((sum, item) => sum + item.amount, 0), [items])
  const remaining = Math.round((total - assigned) * 100) / 100
  const pct = total > 0 ? assigned / total : 0
  const isOver = remaining < 0
  const isComplete = remaining === 0

  // Autocompletado de compras pasadas (debounce 250ms)
  useEffect(() => {
    const query = concepto.trim()
    if (query.length < 2) {
      setSuggestions([])
      return
    }
    const timer = setTimeout(async () => {
      const results = await searchPastDetails(query, transactionId)
      setSuggestions(results.filter((result) => !result.category || result.category.type === editing?.type))
    }, 250)
    return () => clearTimeout(timer)
  }, [concepto, searchPastDetails, transactionId, editing?.type])

  if (!editing) {
    return (
      <Modal open onClose={onClose} title="Desglose">
        <Text fontSize={14} color="$textSecondary">
          La operación ya no está disponible.
        </Text>
      </Modal>
    )
  }

  const { label } = getTransactionLabel(editing, editing.note || 'Movimiento')
  const storeIcon = primaryDetail?.category?.icon ?? 'cart'
  const storeColor = primaryDetail?.category?.color ?? palette.primary

  const addItem = () => {
    setError(null)
    const amount = parseFloat(amountText.replace(',', '.'))
    if (!amount || amount <= 0) {
      setError('Monto inválido: ingresa un monto mayor a cero.')
      return
    }
    if (!categoryId) {
      setError('Selecciona una categoría para el ítem.')
      return
    }
    const category = categories.find((item) => item.id === categoryId)
    setItems((previous) => [
      ...previous,
      {
        key: nextKey(),
        description: concepto.trim() || category?.name || 'Ítem',
        category_id: categoryId,
        amount,
      },
    ])
    setConcepto('')
    setAmountText('')
    setSuggestions([])
  }

  const removeItem = (key: string) => setItems((previous) => previous.filter((item) => item.key !== key))

  /** Cierre rápido: asigna el residuo completo a una categoría */
  const quickClose = () => {
    if (remaining <= 0 || !quickCatId) return
    const category = categories.find((item) => item.id === quickCatId)
    setItems((previous) => [
      ...previous,
      {
        key: nextKey(),
        description: category?.name ?? 'Resto',
        category_id: quickCatId,
        amount: Math.round(remaining * 100) / 100,
      },
    ])
  }

  const hasInvalidItems = items.some(item => !Number.isFinite(item.amount) || item.amount <= 0)
  const canFinalize = !hasInvalidItems && (editing.type === 'income' || merchant.trim().length > 0) && items.length > 0 && isComplete

  const save = async (finalize: boolean) => {
    setError(null)
    if (finalize && editing.type === 'expense' && !merchant.trim()) {
      setError('Indica el nombre del comercio para finalizar el desglose.')
      return
    }
    setSaving(true)
    try {
      const complete = finalize
      await saveBreakdown(
        editing.id,
        items.map((item) => ({
          description: item.description || null,
          category_id: item.category_id,
          amount: item.amount,
        })),
        complete,
        {
          // Si el usuario borra todos los ítems, se restaura el placeholder
          description: primaryDetail?.description ?? editing.note ?? null,
          category_id: primaryDetail?.category_id ?? null,
          amount: total,
        },
        merchant.trim() || null,
        undefined,
        expectedVersion.current
      )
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
      title={editing?.type === 'income' ? 'Desglosar ingreso' : 'Desglosar ticket'}
      subtitle={operation ? operation.transactions.map((charge) =>
        `${charge.payment_method?.name ?? 'Pago'} ${formatCurrency(charge.amount)}`).join(' · ')
        : 'Reparte el total en conceptos por categoría'}
      width={760}
      footer={
        <YStack gap="$sm">
          {isOver ? (
            <XStack
              alignItems="flex-start"
              gap="$sm"
              padding="$md"
              borderRadius="$md"
              borderWidth={1}
              backgroundColor={palette.warning + '18'}
              borderColor={palette.warning + '44'}>
              <AppIcon name="information-circle" size={18} color={palette.warning} />
              <Text flex={1} fontSize={13} lineHeight={18} color="$text">
                La suma de los productos ({formatCurrency(assigned)}) supera el total registrado (
                {formatCurrency(total)}). Corrige los importes de los conceptos para cuadrar con el total de la operación.
              </Text>
            </XStack>
          ) : !isComplete ? (
            <Text fontSize={13} textAlign="center" color="$tabIconDefault">
              Faltan {formatCurrency(remaining)} por asignar
            </Text>
          ) : null}

          <XStack gap="$md" flexWrap="wrap">
            <Button
              title="Guardar borrador"
              variant="secondary"
              onPress={() => void save(false)}
              disabled={saving || items.length === 0 || isOver || hasInvalidItems}
            />
            <Button
              title="Finalizar desglose"
              onPress={() => void save(true)}
              disabled={!canFinalize}
              loading={saving}
              flex={1}
            />
          </XStack>
        </YStack>
      }>
      {/* Establecimiento */}
      <Card>
        <XStack alignItems="center" gap="$md">
          <CategoryIcon icon={storeIcon} color={storeColor} size={44} />
          <YStack flex={1} minWidth={0}>
            <Text fontSize={16} fontWeight="800" color="$text" numberOfLines={1}>
              {label}
            </Text>
            <Text fontSize={12} color="$tabIconDefault">
              {operation && operation.transactions.length > 1 ? `${operation.transactions.length} medios de pago` : editing.payment_method?.name ?? 'Sin método de pago'} ·{' '}
              {editing.details?.length ?? 0} ítems actuales
            </Text>
          </YStack>
          <YStack alignItems="flex-end">
            <Text fontSize={12} color="$tabIconDefault">
              {editing.type === 'income' ? 'Total recibido' : 'Total de la compra'}
            </Text>
            <Text fontSize={18} fontWeight="800" color="$text">
              {formatCurrency(total)}
            </Text>
          </YStack>
        </XStack>
      </Card>

      {/* Comercio (obligatorio para finalizar) */}
      <YStack gap="$sm">
        <XStack alignItems="center" justifyContent="space-between">
          <SectionLabel>{editing.type === 'income' ? 'Origen del ingreso (opcional)' : 'Comercio / Tienda *'}</SectionLabel>
          {editing.type === 'expense' && !merchant.trim() ? (
            <Text fontSize={11} fontWeight="700" color="$warning">
              Requerido para finalizar
            </Text>
          ) : null}
        </XStack>
        <TextInput
          value={merchant}
          onChangeText={setMerchant}
          placeholder={editing.type === 'income' ? 'Ej. Mi empresa' : 'Ej. Walmart, OXXO, Amazon'}
          borderColor={editing.type === 'expense' && !merchant.trim() ? palette.warning + '66' : undefined}
          aria-label="Comercio"
        />
        <XStack display={editing.type === 'income' ? 'none' : 'flex'} flexWrap="wrap" gap="$sm">
          {MERCHANT_SUGGESTIONS.map((suggestion) => {
            const active = merchant === suggestion.label
            return (
              <XStack
                key={suggestion.label}
                alignItems="center"
                gap="$xs"
                paddingHorizontal="$md"
                paddingVertical="$sm"
                borderRadius="$full"
                borderWidth={1}
                cursor="pointer"
                pressStyle={{ opacity: 0.7 }}
                backgroundColor={active ? palette.primary + '18' : '$background'}
                borderColor={active ? palette.primary : palette.borderStrong}
                onPress={() => setMerchant(suggestion.label)}>
                <AppIcon
                  name={suggestion.icon}
                  size={14}
                  color={active ? palette.primary : '#8A8A8A'}
                />
                <Text fontSize={13} fontWeight={active ? '700' : '500'} color={active ? '$primary' : '$textSecondary'}>
                  {suggestion.label}
                </Text>
              </XStack>
            )
          })}
        </XStack>
      </YStack>

      {/* Estado del desglose */}
      <Card gap="$md">
        <XStack alignItems="center" justifyContent="space-between">
          <Text
            fontSize={14}
            fontWeight="800"
            color={isOver ? '$expense' : isComplete ? '$income' : '$warning'}>
            {isOver
              ? `Sobran ${formatCurrency(-remaining)} en el desglose`
              : isComplete
                ? 'Por asignar: $0.00 (100%)'
                : `Por asignar: ${formatCurrency(remaining)}`}
          </Text>
          <Text fontSize={14} fontWeight="800" color="$tabIconDefault">
            {Math.round(pct * 100)}%
          </Text>
        </XStack>
        <ProgressBar
          progress={Math.min(pct, 1)}
          color={isOver ? palette.warning : isComplete ? '#849e77' : palette.warning}
          height={10}
        />
      </Card>

      {/* Agregar ítem */}
      <SectionLabel>Agregar ítem específico</SectionLabel>
      <Card gap="$md">
        <YStack gap="$sm">
          <Text fontSize={13} fontWeight="600" color="$textSecondary">
            Concepto
          </Text>
          <TextInput
            value={concepto}
            onChangeText={setConcepto}
            placeholder="Ej. Colágeno hidrolizado, Arena de gato…"
            aria-label="Concepto del ítem"
          />
          {suggestions.length > 0 ? (
            <YStack borderRadius="$md" borderWidth={1} borderColor="$border" backgroundColor="$background" overflow="hidden">
              {suggestions.map((suggestion) => (
                <XStack
                  key={suggestion.description}
                  alignItems="center"
                  gap="$sm"
                  paddingHorizontal="$md"
                  paddingVertical="$sm"
                  cursor="pointer"
                  hoverStyle={{ backgroundColor: '$card' }}
                  pressStyle={{ opacity: 0.7 }}
                  onPress={() => {
                    setConcepto(suggestion.description)
                    if (suggestion.category_id) setCategoryId(suggestion.category_id)
                    if (suggestion.unit_price > 0) setAmountText(String(suggestion.unit_price))
                    setSuggestions([])
                  }}>
                  <AppIcon
                    name={suggestion.category?.icon ?? 'pricetag'}
                    size={16}
                    color={suggestion.category?.color ?? palette.muted}
                  />
                  <Text flex={1} fontSize={14} color="$text" numberOfLines={1}>
                    {suggestion.description}
                  </Text>
                  <Text fontSize={13} fontWeight="600" color="$tabIconDefault">
                    {formatCurrency(suggestion.unit_price)}
                  </Text>
                </XStack>
              ))}
            </YStack>
          ) : null}
        </YStack>

        <YStack gap="$sm">
          <Text fontSize={13} fontWeight="600" color="$textSecondary">
            Categoría
          </Text>
          <SearchSelect
            ariaLabel="Categoría del ítem"
            leadingIcon="pricetag"
            placeholder="Sin categoría"
            searchPlaceholder="Buscar categoría…"
            emptyMessage="Sin categorías."
            options={categoryOptions}
            value={categoryId}
            onChange={(id) => setCategoryId(id)}
          />
        </YStack>

        <YStack gap="$sm">
          <Text fontSize={13} fontWeight="600" color="$textSecondary">
            Monto ($)
          </Text>
          <TextInput
            value={amountText}
            onChangeText={setAmountText}
            placeholder="0.00"
            inputMode="decimal"
            aria-label="Monto del ítem"
          />
          {remaining > 0 ? (
            <XStack
              alignSelf="flex-start"
              alignItems="center"
              gap="$xs"
              paddingHorizontal="$md"
              paddingVertical="$sm"
              borderRadius="$full"
              borderWidth={1}
              borderColor={palette.primary + '55'}
              backgroundColor={palette.primary + '12'}
              cursor="pointer"
              pressStyle={{ opacity: 0.7 }}
              onPress={() => setAmountText(String(Math.round(remaining * 100) / 100))}>
              <AppIcon name="return-down-back" size={15} color={palette.primary} />
              <Text fontSize={13} fontWeight="700" color="$primary">
                Usar el resto: {formatCurrency(remaining)}
              </Text>
            </XStack>
          ) : null}
        </YStack>

        <Button title="Agregar ítem" variant="secondary" onPress={addItem} />
      </Card>

      {/* Ítems agregados */}
      {items.length > 0 ? (
        <>
          <SectionLabel>Ítems desglosados ({items.length})</SectionLabel>
          <YStack gap="$sm">
            {items.map((item) => {
              const category = categories.find((entry) => entry.id === item.category_id)
              return (
                <XStack
                  key={item.key}
                  alignItems="center"
                  gap="$md"
                  padding="$md"
                  borderRadius="$md"
                  borderWidth={1}
                  borderColor="$border"
                  backgroundColor="$card">
                  <CategoryIcon
                    icon={category?.icon ?? 'pricetag'}
                    color={category?.color ?? palette.muted}
                    size={36}
                  />
                  <YStack flex={1} minWidth={0}>
                    <Text fontSize={14} fontWeight="700" color="$text" numberOfLines={1}>
                      {item.description || category?.name || 'Ítem'}
                    </Text>
                    {item.amountText !== undefined ? (
                      <ReceiptControl selector suggested={item.categorySuggested}>
                        <SearchSelect variant={item.categorySuggested ? "default" : "inline"} ariaLabel={`Categoría de ${item.description}`} options={categoryOptions}
                          placeholder="Sin categoría" value={item.category_id} onChange={(category_id) => {
                            setItems(previous => previous.map(row => row.key === item.key ? { ...row, category_id, categorySuggested: false } : row))
                          }} />
                      </ReceiptControl>
                    ) : <Text fontSize={12} color="$tabIconDefault">{category?.name ?? 'Sin categoría'}</Text>}
                  </YStack>
                  {item.amountText !== undefined ? (
                    <ReceiptControl suggested={item.amountSuggested}>
                      <TextInput width={95} value={item.amountText} inputMode="decimal" placeholder="0.00"
                        aria-label={`Importe de ${item.description}`} onChangeText={(value) => {
                          const normalized = value.trim().replace(',', '.')
                          const amount = /^\d+(\.\d{0,2})?$/.test(normalized) ? Number(normalized) : 0
                          setItems(previous => previous.map(row => row.key === item.key ? { ...row, amountText: value, amount, amountSuggested: false } : row))
                        }} />
                    </ReceiptControl>
                  ) : <Text fontSize={15} fontWeight="700" color="$text">{formatCurrency(item.amount)}</Text>}
                  <XStack
                    cursor="pointer"
                    pressStyle={{ opacity: 0.6 }}
                    onPress={() => removeItem(item.key)}
                    aria-label="Quitar ítem"
                    role="button">
                    <AppIcon name="close-circle" size={22} color={palette.expense} />
                  </XStack>
                </XStack>
              )
            })}
          </YStack>
        </>
      ) : null}

      {/* Cierre rápido */}
      {remaining > 0 ? (
        <Card borderColor={palette.primary + '44'} gap="$sm">
          <XStack alignItems="center" gap="$xs">
            <AppIcon name="flash" size={18} color={palette.warning} />
            <Text fontSize={15} fontWeight="800" color="$text">
              Cierre rápido
            </Text>
          </XStack>
          <Text fontSize={13} color="$tabIconDefault">
            ¿El resto fue de una sola categoría?
          </Text>
          <SearchSelect
            ariaLabel="Categoría del resto"
            leadingIcon="pricetag"
            placeholder="Elige una categoría"
            searchPlaceholder="Buscar categoría…"
            emptyMessage="Sin categorías."
            options={categoryOptions}
            value={quickCatId}
            onChange={(id) => setQuickCatId(id)}
          />
          <Button
            title={`Asignar ${formatCurrency(remaining)} a "${
              categories.find((entry) => entry.id === quickCatId)?.name ?? 'categoría'
            }"`}
            onPress={quickClose}
            disabled={!quickCatId}
          />
        </Card>
      ) : null}

      {error ? <FormError>{error}</FormError> : null}
    </Modal>
  )
}
