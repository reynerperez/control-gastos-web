import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Text, YStack } from 'tamagui'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/Field'
import { Modal, type ModalHandle } from '@/components/ui/Modal'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { usePeriod } from '@/contexts/PeriodContext'
import { formatCurrency } from '@/utils/format'
import { buildMovementExport, movementCsv, movementWorkbook, type ExportSource } from '@/utils/movementExport'

type Props = ExportSource & { open: boolean; onClose: () => void; total: number; summary: string; filters: string[] }

export function MovementExportModal({ open, onClose, total, summary, filters, ...source }: Props) {
  const { label, bounds } = usePeriod()
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const host = open ? document.getElementById('sheet-root') : null
  const modal = useRef<ModalHandle>(null)

  async function download() {
    setBusy(true)
    setError(false)
    try {
      const data = buildMovementExport(source)
      const blob = format === 'csv'
        ? new Blob([movementCsv(data)], { type: 'text/csv;charset=utf-8' })
        : new Blob([await movementWorkbook(data)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      const range = [bounds.start, bounds.end].filter(Boolean).join('_') || 'historial'
      link.download = 'movimientos-' + (source.periods ? 'cortes-' : '') + range + '.' + format
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      modal.current?.()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return host && createPortal(
    <Modal ref={modal} open={open} onClose={() => { setError(false); onClose() }} title="Exportar movimientos"
      subtitle={label + (source.periods ? ' · Por corte' : ' · Por mes')}
      footer={<Button icon="download-outline" title={format === 'xlsx' ? 'Descargar Excel' : 'Descargar CSV'}
        loading={busy} onPress={() => void download()} />}>
      <YStack gap="$md">
        <Text color="$text" fontWeight="700">{summary} · {formatCurrency(total)}</Text>
        <Text color="$textSecondary">{filters.length ? filters.join(' · ') : 'Sin filtros adicionales'}</Text>
        <SegmentedControl label="Formato de archivo" size="md" value={format}
          options={[{ key: 'xlsx', label: 'Excel (.xlsx)' }, { key: 'csv', label: 'CSV' }] as const}
          onChange={value => { if (!busy) setFormat(value) }} />
        <Text color="$textSecondary">
          Cada pago y parcialidad tiene su propia fila. Suma «Impacto en balance» para obtener el total de la vista.
        </Text>
        <Text color="$textSecondary">
          {format === 'xlsx'
            ? 'Si hay artículos, la hoja Desglose los muestra una vez por operación.'
            : 'La columna Artículos de la operación incluye el detalle completo del ticket.'}
        </Text>
        {error && <FormError>No se pudo generar el archivo. Intenta de nuevo o selecciona un periodo más corto.</FormError>}
      </YStack>
    </Modal>,
    host
  )
}
