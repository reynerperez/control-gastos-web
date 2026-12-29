import type { ReactNode } from 'react'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { AppIcon } from '@/components/ui/Icon'
import { palette } from '@/constants/webTheme'
import type { Category } from '@/types'
import { formatCurrency, formatDateLabel } from '@/utils/format'
import { MovementCategoryBadge } from './MovementSummary'
import './statement.css'

type Categories = Pick<Category, 'id' | 'name' | 'icon' | 'color'>[]
const money = (cents: number) => formatCurrency(cents / 100)
const arrow = <AppIcon name="arrow-forward" color="currentColor" size={18} />

type Movement = {
  date: string
  amount_cents: number
  description: string | null
  category_id?: string | null
  category_name: string | null
}

export function MovementComparison({ children, merchant, before, proposed, categories, afterLabel = 'Después' }: {
  children?: ReactNode
  merchant: string
  before: Movement
  proposed: Movement
  categories: Categories
  afterLabel?: string
}) {
  const changes = {
    Importe: before.amount_cents !== proposed.amount_cents,
    Fecha: before.date !== proposed.date,
    Concepto: before.description !== proposed.description,
    Categoría: before.category_id !== proposed.category_id || before.category_name !== proposed.category_name,
  }
  const fields = Object.entries(changes).filter(([, changed]) => changed).map(([name]) => name)
  function side(value: Movement, after: boolean) {
    const category = categories.find(c => value.category_id ? c.id === value.category_id : c.name === value.category_name)
    const color = category?.color || palette.muted
    const label = value.category_name || 'Sin categoría'
    return <div className="comparison-side">
      <strong>{after ? afterLabel : 'Antes'}</strong>
      <div className="comparison-movement">
        <CategoryIcon icon={category?.icon || 'pricetag'} color={color} size={32} />
        <b>{merchant}</b>
        <strong data-changed={after && changes.Importe}>{money(value.amount_cents)}</strong>
        <span data-changed={after && changes.Concepto}>{value.description || 'Sin concepto'}</span>
        <div data-changed={after && changes.Categoría}>
          {changes.Categoría ? label : <MovementCategoryBadge color={color} label={label} />}
        </div>
        <time dateTime={value.date} data-changed={after && changes.Fecha}>{formatDateLabel(value.date)}</time>
      </div>
    </div>
  }
  return <div className="movement-comparison">
    <div className="comparison-heading">
      {children}
      {fields.length > 0 && <span>{fields.join(' · ')}</span>}
    </div>
    <div className="comparison-pair">
      {side(before, false)}
      {arrow}
      {side(proposed, true)}
    </div>
  </div>
}
