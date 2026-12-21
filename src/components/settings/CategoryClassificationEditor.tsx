import { useFeedback } from '@/hooks/useFeedback'
import { useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'

import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { FormError, SectionLabel, TextInput } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { useData } from '@/hooks/useData'
import type { CategoryClassification, CategoryClassificationGroup } from '@/types'
import { createUuid } from '@/utils/createUuid'

const newGroup = (): CategoryClassificationGroup => ({ id: createUuid(), name: '', category_ids: [] })

export function CategoryClassificationEditor({ classification, onClose }: {
  classification: CategoryClassification | null
  onClose: () => void
}) {
  const { categories, saveCategoryClassification, deleteCategoryClassification } = useData()
  const [name, setName] = useState(classification?.name ?? '')
  const [groups, setGroups] = useState(() => classification?.groups.length ? classification.groups : [newGroup()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const assignedIds = new Set(groups.flatMap((group) => group.category_ids))
  const options = categories.filter((category) => category.type === 'expense' || assignedIds.has(category.id)).map((category) => ({
    id: category.id, label: category.name, icon: category.icon, color: category.color,
    hint: category.archived ? 'Archivada' : undefined,
  }))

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
    <Modal open onClose={onClose} title={classification ? 'Editar clasificación' : 'Nueva clasificación'} width={620}
      footer={<XStack gap="$sm">
        {classification ? <Button title="Eliminar" variant="ghost" disabled={saving} onPress={() => {
          if (window.confirm('¿Eliminar esta clasificación y sus asignaciones?')) {
            void submit('Clasificación eliminada', () => deleteCategoryClassification(classification.id))
          }
        }} /> : null}
        <Button title="Guardar" flex={1} loading={saving} disabled={!name.trim() || groups.some((group) => !group.name.trim())}
          onPress={() => void submit('Clasificación guardada', () => saveCategoryClassification({
            id: classification?.id ?? createUuid(), name: name.trim(), groups,
          }))} />
      </XStack>}>
      <YStack gap="$xs">
        <SectionLabel>Nombre</SectionLabel>
        <TextInput value={name} onChangeText={setName} aria-label="Nombre de la clasificación" placeholder="Ej. Presupuesto 50/30/20" />
      </YStack>
      <YStack gap="$sm">
        <SectionLabel>Grupos</SectionLabel>
        <Text fontSize={12} color="$textSecondary">
          Si eliges una categoría asignada a otro grupo de esta clasificación, se mueve al grupo actual.
        </Text>
        {groups.map((group, index) => (
          <Card key={group.id} gap="$sm">
            <XStack alignItems="center" gap="$sm">
              <TextInput flex={1} minWidth={0} value={group.name} placeholder="Ej. Esenciales"
                aria-label={`Nombre del grupo ${index + 1}`}
                onChangeText={(value) => setGroups((current) => current.map((entry) =>
                  entry.id === group.id ? { ...entry, name: value } : entry))} />
              {groups.length > 1 ? <Button title="Quitar grupo" variant="ghost" size="sm"
                onPress={() => setGroups((current) => current.filter((entry) => entry.id !== group.id))} /> : null}
            </XStack>
            <SearchSelect multiple ariaLabel={`Categorías del grupo ${index + 1}`}
              placeholder="Asignar categorías" options={options} value={group.category_ids}
              onChange={(ids) => {
                const selectedIds = new Set(ids)
                setGroups((current) => current.map((entry) => ({
                  ...entry,
                  category_ids: entry.id === group.id ? ids : entry.category_ids.filter((id) => !selectedIds.has(id)),
                })))
              }} />
          </Card>
        ))}
        <Button title="Agregar grupo" variant="secondary" onPress={() => setGroups((current) => [...current, newGroup()])} />
      </YStack>
      {error ? <FormError>{error}</FormError> : null}
    </Modal>
  )
}
