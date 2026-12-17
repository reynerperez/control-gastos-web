import { palette } from '@/constants/webTheme'
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Text, XStack, YStack } from 'tamagui'

import { CategoryGroupEditor } from '@/components/settings/CategoryGroupEditor'
import { CategoryClassificationEditor } from '@/components/settings/CategoryClassificationEditor'
import { CategoryEditorModal } from '@/components/settings/CategoryEditorModal'
import { BackLink } from '@/components/ui/BackLink'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { AppIcon } from '@/components/ui/Icon'
import { CSS_TRANSITION } from '@/constants/ui'
import { useData } from '@/hooks/useData'
import { Category, CategoryClassification, CategoryGroup, TransactionType } from '@/types'

/**
 * Categorías — pantalla propia (antes dentro de Ajustes).
 * Lista las categorías de gasto/ingreso y permite crear, editar y borrar.
 */
export default function CategoriesScreen() {
  const navigate = useNavigate()
  const { categories, categoryGroups, categoryClassifications } = useData()
  const [groupEditor, setGroupEditor] = useState<{ item: CategoryGroup | null } | null>(null)
  const [classificationEditor, setClassificationEditor] = useState<{ item: CategoryClassification | null } | null>(null)
  const [editor, setEditor] = useState<{
    editing: Category | null
    creating: TransactionType | null
    initialGroupId?: string
  } | null>(null)
  const sheetHost = editor || groupEditor || classificationEditor ? document.getElementById('sheet-root') : null

  const expenseCategories = categories.filter((category) => category.type === 'expense' && !category.archived)
  const incomeCategories = categories.filter((category) => category.type === 'income' && !category.archived)
  const archivedCategories = categories.filter((category) => category.archived)

  const open = (editing: Category | null, creating: TransactionType | null, initialGroupId?: string) =>
    setEditor({ editing, creating, initialGroupId })

  return (
    <YStack gap="$lg">
      <BackLink onPress={() => navigate('/ajustes')} />

      <YStack role="region" aria-label="Categorías de gastos" gap="$sm">
        <XStack gap="$sm" alignItems="center" justifyContent="space-between" flexWrap="wrap">
          <Text fontSize={16} fontWeight="800" color="$text">Categorías de gastos</Text>
          <Button title="Agregar grupo" variant="secondary" size="sm" onPress={() => setGroupEditor({ item: null })} />
        </XStack>
        {categoryGroups.map((group) => (
          <CategoryGroupCard
            key={group.id}
            group={group}
            items={expenseCategories.filter((category) => category.group_id === group.id)}
            addLabel={`Añadir categoría a ${group.name}`}
            onEditGroup={() => setGroupEditor({ item: group })}
            onEditCategory={(category) => open(category, null)}
            onAddCategory={() => open(null, 'expense', group.id)}
          />
        ))}
        <CategoryGroupCard
          items={expenseCategories.filter((category) => !category.group_id)}
          addLabel="Añadir categoría de gastos a Otras"
          onEditCategory={(category) => open(category, null)}
          onAddCategory={() => open(null, 'expense')}
        />
      </YStack>

      <YStack role="region" aria-label="Categorías de ingresos" gap="$sm">
        <Text fontSize={16} fontWeight="800" color="$text">Categorías de ingresos</Text>
        <Card noPadding>
          {incomeCategories.map((category) => (
            <CategoryRow key={category.id} category={category} onPress={() => open(category, null)} />
          ))}
          <AddCategoryRow label="Añadir categoría de ingresos" divided={incomeCategories.length > 0}
            onPress={() => open(null, 'income')} />
        </Card>
      </YStack>

      <SettingsList title="Clasificaciones" addLabel="Nueva clasificación"
        onAdd={() => setClassificationEditor({ item: null })}>
        {categoryClassifications.map((classification) => (
          <SettingsRow key={classification.id} label={classification.name}
            onPress={() => setClassificationEditor({ item: classification })} />
        ))}
      </SettingsList>

      {archivedCategories.length > 0 ? (
        <YStack gap="$sm">
          <Text fontSize={16} fontWeight="800" color="$text">Categorías archivadas</Text>
          <Card gap="$xs" noPadding>
            {archivedCategories.map((category) => (
              <CategoryRow key={category.id} category={category} onPress={() => open(category, null)} />
            ))}
          </Card>
        </YStack>
      ) : null}

      {sheetHost ? createPortal(
        <>
          {groupEditor ? <CategoryGroupEditor group={groupEditor.item} onClose={() => setGroupEditor(null)} /> : null}
          {classificationEditor ? (
            <CategoryClassificationEditor classification={classificationEditor.item}
              onClose={() => setClassificationEditor(null)} />
          ) : null}
          {editor ? (
            <CategoryEditorModal
              key={editor.editing?.id ?? editor.creating}
              editing={editor.editing}
              creating={editor.creating}
              initialGroupId={editor.initialGroupId}
              onClose={() => setEditor(null)} />
          ) : null}
        </>,
        sheetHost,
      ) : null}
    </YStack>
  )
}

function CategoryGroupCard({ group, items, addLabel, onEditGroup, onEditCategory, onAddCategory }: {
  group?: CategoryGroup
  items: Category[]
  addLabel: string
  onEditGroup?: () => void
  onEditCategory: (category: Category) => void
  onAddCategory: () => void
}) {
  const name = group?.name ?? 'Otras'

  return (
    <Card role="group" aria-label={name} noPadding>
      <XStack gap="$md" padding="$md" alignItems="center" borderBottomWidth={1} borderBottomColor="$border">
        <CategoryIcon icon={group?.icon ?? 'pricetag'} color={group?.color ?? palette.muted} size={34} />
        <Text flex={1} minWidth={0} fontWeight="800" color="$text">{name}</Text>
        {onEditGroup ? (
          <Button title="Editar" ariaLabel={`Editar grupo ${name}`} variant="ghost" size="sm" onPress={onEditGroup} />
        ) : null}
      </XStack>
      {items.map((category) => (
        <CategoryRow key={category.id} category={category} grouped={!!group} onPress={() => onEditCategory(category)} />
      ))}
      <AddCategoryRow label={addLabel} divided={items.length > 0} onPress={onAddCategory} />
    </Card>
  )
}

function AddCategoryRow({ label, divided, onPress }: { label: string; divided: boolean; onPress: () => void }) {
  return (
    <YStack paddingHorizontal="$md" paddingVertical="$xs" borderTopWidth={divided ? 1 : 0} borderTopColor="$border">
      <Button title="+ Añadir categoría" ariaLabel={label} variant="ghost" size="sm" onPress={onPress} />
    </YStack>
  )
}

function CategoryRow({ category, grouped, onPress }: { category: Category; grouped?: boolean; onPress: () => void }) {
  return (
    <XStack
      alignItems="center"
      gap="$md"
      paddingHorizontal="$md"
      paddingVertical="$sm"
      cursor="pointer"
      style={{ transition: CSS_TRANSITION }}
      hoverStyle={{ backgroundColor: '$surfaceHover' }}
      pressStyle={{ opacity: 0.85 }}
      onPress={onPress}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        const key = (event as unknown as { key?: string }).key
        if (key !== 'Enter' && key !== ' ') return
        event.preventDefault()
        onPress()
      }}
      aria-label={`Editar categoría ${category.name}`}>
      {grouped ? null : <CategoryIcon icon={category.icon} color={category.color} size={36} />}
      <YStack flex={1} minWidth={0}>
        <Text fontSize={15} fontWeight="600" color="$text">{grouped ? category.short_name ?? category.name : category.name}</Text>
        {category.requires_breakdown ? (
          <Text fontSize={11} fontWeight="700" color={palette.warningText}>Desglose por defecto</Text>
        ) : null}
      </YStack>
      <AppIcon name="chevron-forward" size={18} color={palette.muted} />
    </XStack>
  )
}

function SettingsList({ title, addLabel, onAdd, children }: {
  title: string; addLabel: string; onAdd: () => void; children: ReactNode[]
}) {
  return (
    <YStack gap="$sm">
      <XStack gap="$sm" alignItems="center" justifyContent="space-between" flexWrap="wrap">
        <Text fontSize={16} fontWeight="800" color="$text">{title}</Text>
        <Button title={addLabel} variant="secondary" size="sm" onPress={onAdd} />
      </XStack>
      {children.length > 0 ? <Card noPadding>{children}</Card> : null}
    </YStack>
  )
}

function SettingsRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <XStack gap="$md" alignItems="center" padding="$md" cursor="pointer" role="button"
      aria-label={`Editar ${label}`} onPress={onPress} hoverStyle={{ backgroundColor: '$surfaceHover' }}>
      <Text flex={1} color="$text">{label}</Text>
      <AppIcon name="chevron-forward" size={18} color={palette.muted} />
    </XStack>
  )
}
