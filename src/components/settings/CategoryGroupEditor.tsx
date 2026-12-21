import { useFeedback } from '@/hooks/useFeedback'
import { useState } from 'react'
import { XStack, YStack } from 'tamagui'

import { CategoryAppearance } from '@/components/settings/CategoryAppearance'
import { Button } from '@/components/ui/Button'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { FormError, SectionLabel, TextInput } from '@/components/ui/Field'
import { ICON_OPTIONS } from '@/components/ui/Icon'
import { Modal } from '@/components/ui/Modal'
import { COLOR_OPTIONS } from '@/constants/settings'
import { useData } from '@/hooks/useData'
import type { CategoryGroup } from '@/types'

export function CategoryGroupEditor({ group, onClose }: { group: CategoryGroup | null; onClose: () => void }) {
  const { saveCategoryGroup, deleteCategoryGroup } = useData()
  const [name, setName] = useState(group?.name ?? '')
  const [icon, setIcon] = useState(group?.icon ?? ICON_OPTIONS[0])
  const [color, setColor] = useState(group?.color ?? COLOR_OPTIONS[0])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const notify = useFeedback()
  const submit = async (message: string, action: () => Promise<void>) => {
    setSaving(true)
    setError(null)
    try {
      await action()
      notify(message)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={group ? 'Editar grupo de categorías' : 'Nuevo grupo de categorías'} width={560}
      footer={<XStack gap="$sm">
        {group ? <Button title="Eliminar" variant="ghost" disabled={saving} onPress={() => {
          if (window.confirm('Las categorías de este grupo conservarán su etiqueta y apariencia. ¿Eliminar el grupo?')) {
            void submit('Grupo eliminado', () => deleteCategoryGroup(group.id))
          }
        }} /> : null}
        <Button title="Guardar" flex={1} disabled={!name.trim()} loading={saving}
          onPress={() => void submit('Grupo guardado', () => saveCategoryGroup(group?.id ?? null, { name: name.trim(), icon, color }))} />
      </XStack>}>
      <YStack alignItems="center">
        <CategoryIcon icon={icon} color={color} size={48} />
      </YStack>
      <YStack gap="$xs">
        <SectionLabel>Nombre</SectionLabel>
        <TextInput value={name} onChangeText={setName} aria-label="Nombre del grupo de categorías" />
      </YStack>
      <CategoryAppearance icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
      {error ? <FormError>{error}</FormError> : null}
    </Modal>
  )
}
