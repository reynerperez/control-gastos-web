import { useFeedback } from '@/hooks/useFeedback'
import { palette } from '@/constants/webTheme'
import { useRef, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { FormError, SectionLabel, TextInput } from '@/components/ui/Field'
import { AppIcon, ICON_OPTIONS } from '@/components/ui/Icon'
import { Modal, type ModalHandle } from '@/components/ui/Modal'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { CategoryAppearance } from './CategoryAppearance'
import { COLOR_OPTIONS } from '@/constants/settings'
import { useData } from '@/hooks/useData'
import { Category, TransactionType } from '@/types'

type Props = {
  /** Categoría a editar (null si se está creando) */
  editing: Category | null
  /** Tipo de la categoría nueva (null si se está editando) */
  creating: TransactionType | null
  initialGroupId?: string
  onClose: () => void
}

/**
 * CategoryEditorModal — alta/edición/borrado de una categoría.
 * Se monta con `key` desde la pantalla, así el estado inicial es correcto.
 */
export function CategoryEditorModal({ editing, creating, initialGroupId, onClose }: Props) {
  const notify = useFeedback()
  const modal = useRef<ModalHandle>(null)
  const { addCategory, updateCategory, deleteCategory, categoryGroups } = useData()

  const [name, setName] = useState(editing?.short_name ?? editing?.name ?? '')
  const [icon, setIcon] = useState(editing?.icon ?? ICON_OPTIONS[0])
  const [color, setColor] = useState(editing?.color ?? COLOR_OPTIONS[0])
  const [groupId, setGroupId] = useState<string | null>(editing?.group_id ?? initialGroupId ?? null)
  const selectedGroup = categoryGroups.find((group) => group.id === groupId)
  const [requiresBreakdown, setRequiresBreakdown] = useState(editing?.requires_breakdown ?? false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const type: TransactionType = editing?.type ?? creating ?? 'expense'

  const onSave = async () => {
    if (!name.trim()) {
      setError('Escribe un nombre para la categoría.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const label = name.trim()
      const input = {
        name: selectedGroup ? `${selectedGroup.name} · ${label}` : label,
        short_name: selectedGroup ? label : null,
        group_id: selectedGroup?.id ?? null,
        icon: selectedGroup?.icon ?? icon,
        color: selectedGroup?.color ?? color,
        requires_breakdown: requiresBreakdown,
      }
      if (editing) await updateCategory(editing.id, input)
      else await addCategory({ ...input, type })
      notify(editing ? 'Categoría actualizada' : 'Categoría creada')
      modal.current?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async () => {
    if (!editing) return
    if (
      !window.confirm('Los movimientos asociados quedarán sin categoría. ¿Eliminar la categoría?')
    ) {
      return
    }
    setSaving(true)
    try {
      await deleteCategory(editing.id)
      notify('Categoría eliminada')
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
      title={editing ? 'Editar categoría' : 'Nueva categoría'}
      subtitle={type === 'expense' ? 'Categoría de gastos' : 'Categoría de ingresos'}
      width={560}
      footer={
        <XStack gap="$md">
          {editing ? (
            <Button title="Eliminar" variant="ghost" onPress={() => void onDelete()} disabled={saving} />
          ) : null}
          <Button title="Guardar" onPress={() => void onSave()} loading={saving} flex={1} />
        </XStack>
      }>
      <YStack alignItems="center" paddingVertical="$sm">
        <CategoryIcon icon={selectedGroup?.icon ?? icon} color={selectedGroup?.color ?? color} size={56} />
      </YStack>

      <YStack gap="$sm">
        <SectionLabel>Nombre</SectionLabel>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Nombre de la categoría"
          aria-label="Nombre de la categoría"
        />
      </YStack>

      {categoryGroups.length > 0 && (type === 'expense' || editing?.group_id) ? (
        <YStack gap="$sm">
          <SectionLabel>Grupo de categorías</SectionLabel>
          <SearchSelect
            ariaLabel="Grupo de la categoría"
            value={groupId}
            options={[{ id: 'standalone', label: 'Sin grupo' }, ...categoryGroups.map((group) => ({
              id: group.id, label: group.name, icon: group.icon, color: group.color,
            }))]}
            placeholder="Sin grupo"
            onChange={(id) => setGroupId(id === 'standalone' ? null : id)}
          />
        </YStack>
      ) : null}
      {editing?.archived ? (
        <Button
          title="Reactivar categoría"
          variant="secondary"
          disabled={saving}
          onPress={async () => {
            setSaving(true)
            setError(null)
            try {
              await updateCategory(editing.id, { archived: false })
              modal.current?.()
            } catch (e) {
              setError((e as Error).message)
            } finally {
              setSaving(false)
            }
          }}
        />
      ) : null}
      {selectedGroup ? null : <CategoryAppearance icon={icon} color={color} onIcon={setIcon} onColor={setColor} />}

      {type === 'expense' ? (
        <XStack
          alignItems="center"
          gap="$md"
          paddingVertical="$sm"
          cursor="pointer"
          pressStyle={{ opacity: 0.7 }}
          onPress={() => setRequiresBreakdown((value) => !value)}>
          <AppIcon
            name={requiresBreakdown ? 'checkbox' : 'square-outline'}
            size={22}
            color={requiresBreakdown ? palette.primary : palette.muted}
          />
          <YStack flex={1}>
            <Text fontSize={15} fontWeight="600" color="$text">
              Requiere desglose
            </Text>
            <Text fontSize={12} color="$tabIconDefault">
              Preselecciona el desglose al elegir esta categoría
            </Text>
          </YStack>
        </XStack>
      ) : null}

      {error ? <FormError>{error}</FormError> : null}
    </Modal>
  )
}
