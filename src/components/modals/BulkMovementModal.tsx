import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Text, XStack } from 'tamagui'
import { Button } from '@/components/ui/Button'
import { AppIcon } from '@/components/ui/Icon'
import { useData } from '@/hooks/useData'
import { useFeedback } from '@/hooks/useFeedback'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { getPaymentMethodColor } from '@/constants/webTheme'
import { createUuid } from '@/utils/createUuid'
import { formatCurrency, toISODate } from '@/utils/format'
import { formatPaymentMethodName, getPaymentMethodIcon, getPaymentMethodLabel } from '@/utils/paymentMethod'
import { Modal } from '@/components/ui/Modal'
import { amountInCents } from './OperationPaymentsEditor'
import { startColumnFill } from './columnFill'
import './bulkMovement.css'

type Row = {
  id: string
  date: string
  concept: string
  merchant: string
  amount: string
  category: string
  method: string
  note: string
}

function newRow(previous?: Row): Row {
  return {
    id: createUuid(), date: previous?.date ?? toISODate(new Date()),
    method: previous?.method ?? '',
    concept: '', merchant: '', amount: '', category: '', note: '',
  }
}

export function BulkMovementModal({ onClose }: { onClose: () => void }) {
  const { categories, paymentMethods, addMovements } = useData()
  const notify = useFeedback()
  const [rows, setRows] = useState(() => [newRow()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [marked, setMarked] = useState(new Set<string>())
  const focusingError = useRef(false)
  const table = useRef<HTMLTableElement>(null)
  const cancelFill = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => cancelFill.current?.(), [])

  // Las listas de opciones se comparten entre filas y no cambian al teclear.
  const active = useMemo(() => categories.filter(c => c.type === 'expense' && !c.archived), [categories])
  const categoryOptions = useMemo(() => [
    { id: '', label: 'Sin categoría' },
    ...active.map(c => ({
      id: c.id, label: c.name, icon: c.icon, color: c.color,
      hint: c.requires_breakdown ? 'Desglose pendiente' : undefined,
    })),
  ], [active])
  const methodOptions = useMemo(() => paymentMethods.map(m => ({
    id: m.id, label: formatPaymentMethodName(m), icon: getPaymentMethodIcon(m.type),
    color: getPaymentMethodColor(m.type), hint: getPaymentMethodLabel(m.type),
  })), [paymentMethods])

  const entries = rows.map(row => {
    const cents = amountInCents(row.amount)
    const category = active.find(c => c.id === row.category)
    const issues: Partial<Record<keyof Row, boolean>> = {
      amount: (!Number.isSafeInteger(cents) || cents <= 0),
      concept: !row.concept.trim() && !row.merchant.trim(),
      category: !!row.category && !category,
      method: !paymentMethods.some(m => m.id === row.method),
      date: !/^\d{4}-\d{2}-\d{2}$/.test(row.date),
    }
    return { row, cents, category, issues }
  })
  function clearMark(id: string) {
    if (focusingError.current || !marked.has(id)) return
    setMarked(previous => {
      const next = new Set(previous)
      next.delete(id)
      return next
    })
  }
  const total = formatCurrency(entries.reduce((sum, entry) =>
    !entry.issues.amount ? sum + entry.cents : sum, 0) / 100)
  const dirty = rows.some(row => row.concept || row.merchant || row.amount || row.category || row.note)

  function update(next: Row[]) {
    setError('')
    setRows(next)
  }

  function advance(index: number) {
    if (index === rows.length) update([...rows, newRow(rows.at(-1))])
    requestAnimationFrame(() => table.current?.tBodies[0].rows[index]?.querySelector('input')?.focus())
  }

  async function save() {
    if (saving) return
    const errors = entries.flatMap(({ row, issues }) =>
      Object.entries(issues).filter(([, invalid]) => invalid).map(([key]) => row.id + key))
    setMarked(new Set(errors))
    if (errors.length) {
      requestAnimationFrame(() => {
        focusingError.current = true
        table.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
        focusingError.current = false
      })
      return
    }
    setSaving(true)
    setError('')
    try {
      await addMovements(entries.map(({ row, cents, category }) => ({
        id: row.id, date: row.date, type: 'expense', amount: cents / 100,
        description: row.concept.trim() || null, merchant: row.merchant.trim() || null,
        note: row.note.trim() || null, payment_method_id: row.method,
        category_id: category?.id ?? null,
        breakdown_status: category?.requires_breakdown ? 'pending' : 'not_required',
      })))
      notify(rows.length === 1 ? 'Gasto guardado' : `${rows.length} gastos guardados`)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron guardar los gastos.')
      setSaving(false)
    }
  }

  function close() {
    if (!saving && (!dirty || window.confirm('¿Descartar los gastos sin guardar?'))) onClose()
  }

  return (
    <Modal open centered width={1240} title="Agregar gastos en lote" onClose={close}
      initialFocus="tbody input"
      subtitle="Tab cambia de celda. Enter avanza de fila. Arrastra el círculo hacia arriba o abajo para copiar el valor."
      footer={
        <XStack gap="$md" alignItems="center" flexWrap="wrap">
          <Text color="$expense" fontWeight="600">Total de gastos {total}</Text>
          <XStack flex={1} />
          <Button title="Cancelar" variant="ghost" onPress={close} disabled={saving} />
          <Button title={rows.length === 1 ? 'Guardar 1 gasto' : `Guardar ${rows.length} gastos`}
            loading={saving} disabled={!paymentMethods.length} onPress={save} />
        </XStack>
      }>
      <div className="bulk-scroll">
        <table ref={table} className="bulk-movements" aria-label="Nuevos gastos">
          <thead><tr>
            {['#', 'Monto', 'Comercio', 'Concepto', 'Categoría', 'Método de pago', 'Fecha', 'Notas', ''].map(label =>
              <th key={label} scope="col">{label}</th>)}
          </tr></thead>
          <tbody inert={saving}>
            {entries.map(({ row, issues }, index) => {
              const number = index + 1
              const change = (patch: Partial<Row>) => update(rows.map(r => r === row ? { ...row, ...patch } : r))
              const cell = (key: Exclude<keyof Row, 'id'>, label: string, control: ReactNode) => (
                <td onFocusCapture={() => clearMark(row.id + key)}
                  onPointerDownCapture={event => {
                    if (!(event.target as Element).closest('.bulk-fill')) clearMark(row.id + key)
                  }}>
                  {control}
                  {rows.length > 1 && (
                    <button type="button" className="bulk-fill" tabIndex={-1}
                      aria-label={`Copiar ${label}, fila ${number}`} title="Arrastra para copiar en esta columna"
                      onPointerDown={event => {
                        const cancel = startColumnFill(event, (first, last) => {
                          setError('')
                          setRows(current => current.map((target, i) => i >= first && i <= last && i !== index
                            ? { ...target, [key]: row[key] } : target))
                        })
                        if (cancel) cancelFill.current = cancel
                      }} />
                  )}
                </td>
              )
              const input = (key: 'amount' | 'merchant' | 'concept' | 'date' | 'note', label: string,
                props?: Pick<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'placeholder' | 'inputMode'>) =>
                cell(key, label, <input {...props} value={row[key]} aria-label={`${label}, fila ${number}`}
                  aria-invalid={marked.has(row.id + key) && !!issues[key]} onChange={event => { clearMark(row.id + key); change({ [key]: event.target.value }) }} />)
              return (
                <tr key={row.id} onKeyDown={event => {
                  if (event.key === 'Enter' && !event.defaultPrevented && !event.nativeEvent.isComposing &&
                      event.target instanceof HTMLInputElement && event.currentTarget.contains(event.target)) {
                    event.preventDefault()
                    advance(number)
                  }
                }}>
                  <th scope="row">{number}</th>
                  {input('amount', 'Monto', { inputMode: 'decimal', placeholder: '0.00' })}
                  {input('merchant', 'Comercio', { placeholder: 'Comercio' })}
                  {input('concept', 'Concepto', { placeholder: 'Concepto' })}
                  {cell('category', 'Categoría',
                    <SearchSelect variant="inline" ariaLabel={`Categoría, fila ${number}`} leadingIcon="pricetag"
                      placeholder="Sin categoría" searchPlaceholder="Buscar categoría…" emptyMessage="Sin resultados."
                      invalid={marked.has(row.id + 'category') && !!issues.category} options={categoryOptions} value={row.category || null}
                      onChange={id => change({ category: id ?? '' })} />
                  )}
                  {cell('method', 'Método de pago',
                    <SearchSelect variant="inline" ariaLabel={`Método de pago, fila ${number}`} leadingIcon="card-outline"
                      placeholder="Seleccionar…" searchPlaceholder="Buscar método…" emptyMessage="Sin resultados."
                      invalid={marked.has(row.id + 'method') && !!issues.method} options={methodOptions} value={row.method || null}
                      onChange={id => change({ method: id ?? '' })} />
                  )}
                  {input('date', 'Fecha', { type: 'date' })}
                  {input('note', 'Notas')}
                  <td><button type="button" className="bulk-delete" aria-label={`Eliminar fila ${number}`}
                    onClick={() => update(rows.length === 1 ? [newRow()] : rows.filter(r => r !== row))}>
                    <AppIcon name="trash-outline" size={16} color="currentColor" />
                  </button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <XStack alignItems="center" gap="$md">
        <Button title="Agregar fila" icon="add" variant="secondary" size="sm" disabled={saving}
          onPress={() => advance(rows.length)} />
        {!paymentMethods.length ? <Text color="$expense">Agrega un método de pago en Ajustes para continuar.</Text>
          : !!error && <Text role="alert" color="$expense">{error}</Text>}
      </XStack>
    </Modal>
  )
}
