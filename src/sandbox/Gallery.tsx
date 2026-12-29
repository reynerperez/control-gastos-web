import { StatementExample } from './StatementExample'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '@/components/layout/Sidebar'
import { MovementFilterOptions } from '@/components/filters/MovementFilterOptions'
import { PeriodPickerModal } from '@/components/modals/PeriodPickerModal'
import { ActionsMenu } from '@/components/ui/ActionsMenu'
import { MonthSelector } from '@/components/ui/MonthSelector'
import { FiltersProvider } from '@/contexts/FiltersContext'
import { PeriodProvider } from '@/contexts/PeriodContext'
import { ActionRow } from '@/components/ui/ActionRow'
import { PaymentStatus } from '@/components/commitments/PaymentStatus'
import { Metric } from '@/components/ui/Metric'
import { useFeedback } from '@/hooks/useFeedback'
import { HistoryEntry } from '@/components/commitments/HistoryEntry'
import { PaymentPeriodSummary } from '@/components/commitments/PaymentPeriodSummary'
import { AssistedAction } from '@/components/ui/AssistedAction'
import { lazy, Suspense, useState } from 'react'
import type { ChartView } from './Charts'
import { Text, Theme, XStack, YStack } from 'tamagui'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { CollapsibleGroup } from '@/components/ui/CollapsibleGroup'
import { DateField } from '@/components/ui/DateField'
import { DonutChart } from '@/components/ui/DonutChart'
import { FormError, MultilineInput, SectionLabel, TextInput } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { SidePeek } from '@/components/ui/SidePeek'
import { useMobileSheet } from '@/hooks/useMobileSheet'
import { TYPO } from '@/constants/ui'
import { palettes } from '@/constants/webTheme'
import { Overview } from './Overview'
import { formatCurrency, toISODate } from '@/utils/format'
import { methodsByTheme, modes, type Page, type Scheme } from './catalog'
import { Foundations } from './Foundations'

const Charts = lazy(() => import('./Charts').then(module => ({ default: module.Charts })))

const variants = { primary: 'Guardar', secondary: 'Cancelar', ghost: 'Ver detalle', danger: 'Eliminar' } as const
const sizes = [{ key: 'sm', label: 'Pequeño' }, { key: 'md', label: 'Normal' }] as const
const states = [
  { key: 'ready', label: 'Activo' }, { key: 'busy', label: 'Cargando' }, { key: 'disabled', label: 'Inactivo' },
] as const
const surfaces = { form: 'Formulario adaptable', confirm: 'Diálogo centrado', panel: 'Panel lateral' }
const periods = [
  { label: 'Pago anterior vencido', amount: 1350, hint: 'Venció el 6 nov 2026', late: true },
  { label: 'Consumo en curso', amount: 283 },
]
type Surface = keyof typeof surfaces
type Overlay = { scheme: Scheme; kind: Surface }

function ExampleOverlay({ overlay, close }: { overlay: Overlay; close: () => void }) {
  const mobile = useMobileSheet()
  const [value, setValue] = useState('1250.00')
  const { scheme, kind } = overlay
  const title = surfaces[kind]
  const body = kind === 'confirm'
    ? <Text color="$text">¿Descartar los cambios de este ejemplo?</Text>
    : <YStack gap="$sm">
        <SectionLabel>Importe de prueba</SectionLabel>
        <TextInput aria-label="Importe de prueba" inputMode="decimal" value={value} onChangeText={setValue} />
        <Text color="$textSecondary" fontSize={13}>El importe se descarta al cerrar.</Text>
      </YStack>
  const footer = <XStack gap="$sm" flexWrap="wrap" justifyContent="flex-end">
    <Button title="Cancelar" variant="ghost" onPress={close} />
    <Button title={kind === 'confirm' ? 'Descartar' : 'Listo'} variant={kind === 'confirm' ? 'danger' : 'primary'} onPress={close} />
  </XStack>
  return <Theme name={scheme}>
    {kind === 'panel'
      ? <SidePeek title={title} onClose={close} footer={footer}>{body}</SidePeek>
      : <Modal open className={mobile ? undefined : 'lab-floating'} centered={kind === 'confirm'} title={title} onClose={close} footer={footer}>{body}</Modal>}
  </Theme>
}

export function Gallery({ page, mode }: { page: Page; mode: keyof typeof modes }) {
  const [picker, setPicker] = useState<Scheme | null>(null)
  const [chart, setChart] = useState<ChartView>('pace')
  const [showValues, setShowValues] = useState(false)
  const [slice, setSlice] = useState(-1)
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const [size, setSize] = useState<'sm' | 'md'>('md')
  const [state, setState] = useState<typeof states[number]['key']>('ready')
  const [action, setAction] = useState('')
  const [amount, setAmount] = useState('1250.00')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(() => toISODate(new Date()))
  const [method, setMethod] = useState<string | null>('credit')
  const [expanded, setExpanded] = useState(true)
  const [long, setLong] = useState(false)
  const [progress, setProgress] = useState(65)
  const [day, setDay] = useState<number | null>(null)
  const notify = useFeedback()
  const [installment, setInstallment] = useState<'partial' | 'all'>('partial')
  const [credited, setCredited] = useState(1200)
  const [paid, setPaid] = useState(false)
  const themes: Scheme[] = mode === 'both' ? ['light', 'dark'] : [mode]
  const invalid = !/^\d+(\.\d{0,2})?$/.test(amount) || Number(amount) <= 0

  function example(scheme: Scheme) {
    const colors = palettes[scheme]
    const methods = methodsByTheme(scheme)
    switch (page) {
      case 'navegacion':
        return <>
          <div className="lab-caption">En escritorio, usa el icono de panel junto a la marca para alternar entre iconos y etiquetas. Ajustes sigue disponible al pie.</div>
          <div className="lab-sidebar">
            <Sidebar name="Ana López" email="ana@example.com" collapsed={!expanded} onToggle={() => setExpanded(!expanded)} />
          </div>
        </>
      case 'interacciones': {
        const total = 3600
        const settled = credited === total
        return <>
          <div className="balance-summary metric-pair">
            <Metric label="Pagado" amount={credited} tone="income" icon="checkmark-circle" />
            <Metric label="Pendiente" amount={total - credited} tone="budget" icon="wallet" />
          </div>
          <Card className="lab-card" gap="$md">
            <XStack alignItems="center" justifyContent="space-between" gap="$sm">
              <Text {...TYPO.cardTitle} color="$text">Tarjeta · •••• 4521</Text>
              <Text key={credited} className="ui-pulse" color={settled ? '$income' : '$tint'} fontWeight="700">
                {Math.round(100 * credited / total)}%
              </Text>
            </XStack>
            <XStack alignItems="center" justifyContent="flex-end" gap="$xs">
              <PaymentStatus confirmed open={false} overdue={false} minimumRemaining={null} settled={settled} paid={credited} />
            </XStack>
            <ProgressBar progress={credited / total} color={settled ? colors.incomeAccent : colors.brand} />
            <SegmentedControl label="Importe del abono" value={installment} onChange={setInstallment}
              options={[{ key: 'partial', label: 'Abonar $600' }, { key: 'all', label: 'Liquidar' }]} />
            <Button title={settled ? 'Corte liquidado' : 'Simular pago'} disabled={settled}
              onPress={() => {
                const next = installment === 'all' ? total : Math.min(total, credited + 600)
                setCredited(next)
                notify(next === total ? 'Simulación · Corte liquidado' : 'Simulación · Abono registrado')
              }} />
          </Card>
          <Card className="lab-card" noPadding>
            <ActionRow icon="card" iconColor={colors.credit} title="Detalle del corte"
              subtitle="Consulta el saldo y los abonos" expanded={expanded} onPress={() => setExpanded(!expanded)} />
            {expanded && <YStack className="ui-reveal" padding="$md" gap="$xs">
              <Text color="$text">Importe del corte · {formatCurrency(total)}</Text>
              <Text color="$textSecondary">Abonos registrados · {formatCurrency(credited)}</Text>
            </YStack>}
          </Card>
          <div className="lab-caption">Pasa el cursor sobre el estado, enfócalo con Tab o tócalo para leer la ayuda. Restablecer devuelve el saldo inicial.</div>
        </>
      }
      case 'inicio':
        return <Overview scheme={scheme} paid={paid} onPay={() => setPaid(!paid)} day={day} onDay={setDay} />
      case 'botones':
        return <>
          <div className="lab-controls" data-size={size}>
            <SegmentedControl label="Tamaño" options={sizes} value={size} onChange={setSize} />
            <SegmentedControl label="Estado" options={states} value={state} onChange={setState} />
          </div>
          <Card className="lab-card" gap="$lg">
            {(Object.keys(variants) as (keyof typeof variants)[]).map(variant => (
              <XStack key={variant} gap="$sm" flexWrap="wrap" alignItems="center" justifyContent="space-between">
                <code>{variant}</code>
                <Button variant={variant} size={size} loading={state === 'busy'} disabled={state === 'disabled'}
                  title={variants[variant]} onPress={() => setAction(variants[variant])} />
              </XStack>
            ))}
          </Card>
          <Card className="lab-card" gap="$md">
            <SectionLabel>Captura asistida</SectionLabel>
            <Text {...TYPO.caption} color="$textSecondary">
              Ofrece una forma opcional de completar el formulario. Usa un icono y un verbo.
              El tamaño es fijo y el área táctil crece a 44 px en móvil.
            </Text>
            <XStack gap="$sm" flexWrap="wrap">
              <AssistedAction icon="receipt-outline" title="Escanear ticket" disabled={state !== 'ready'}
                onPress={() => setAction('Escanear ticket')} />
              <AssistedAction icon="mic-outline" title="Dictar movimiento" disabled={state !== 'ready'}
                onPress={() => setAction('Dictar movimiento')} />
            </XStack>
            <Text {...TYPO.caption} color="$textSecondary">
              Al guardar, ambos accesos se deshabilitan. Aquí se simulan sin cámara ni micrófono.
            </Text>
          </Card>
          <div className="lab-caption" role="status">{action ? 'Última acción · ' + action : 'Prueba con Tab, Enter o la barra espaciadora.'}</div>
        </>
      case 'campos':
        return <YStack gap="$md">
          <SectionLabel>Importe</SectionLabel>
          <TextInput aria-label="Importe" value={amount} inputMode="decimal" error={invalid} onChangeText={setAmount} />
          {invalid && <FormError>Escribe un importe mayor a cero con hasta dos decimales.</FormError>}
          <SectionLabel>Método de pago</SectionLabel>
          <SearchSelect ariaLabel="Método de pago" options={methods} value={method} onChange={setMethod} />
          <SectionLabel>Fecha</SectionLabel>
          <DateField ariaLabel="Fecha" value={date} onChange={setDate} />
          <SectionLabel>Nota</SectionLabel>
          <MultilineInput aria-label="Nota" placeholder="Añade una nota" value={note} onChangeText={setNote} />
          <SectionLabel>Campo deshabilitado</SectionLabel>
          <TextInput aria-label="Moneda" disabled value="MXN" />
        </YStack>
      case 'periodos':
        return <>
          <SectionLabel>Periodo compartido</SectionLabel>
          <MonthSelector onOpenPicker={() => setPicker(scheme)} />
          <Text {...TYPO.caption} color="$textSecondary">
            Usa las flechas para cambiar de mes. Pulsa el centro para elegir un año, un rango o todo el historial.
          </Text>
          <Card className="lab-card" gap="$md">
            <MovementFilterOptions />
            <Text {...TYPO.caption} color="$textSecondary">
              El desglose solo aplica a gastos. Al elegir Ingresos se desactiva el filtro Pendientes.
            </Text>
          </Card>
          <XStack alignItems="center" justifyContent="space-between" gap="$sm">
            <Text {...TYPO.cardTitle} color="$text">Acciones de movimientos</Text>
            <ActionsMenu label="Acciones de movimientos" actions={[
              { title: 'Exportar', icon: 'download-outline', subtitle: 'Sin movimientos para exportar', disabled: true, onPress: () => {} },
              { title: 'Duplicados', icon: 'copy-outline', subtitle: 'Comparar coincidencias', onPress: () => setAction('Duplicados') },
              { title: 'Papelera', icon: 'trash-outline', subtitle: 'Recuperar movimientos', onPress: () => setAction('Papelera') },
            ]} />
          </XStack>
          <Text {...TYPO.caption} color="$textSecondary" role="status">
            {action ? 'Acción simulada · ' + action : 'En escritorio usa ↑ y ↓ para recorrer las acciones disponibles. En móvil se abre una hoja inferior.'}
          </Text>
        </>
      case 'tarjetas':
        return <>
          <label className="lab-check"><input type="checkbox" checked={long} onChange={event => setLong(event.target.checked)} />Contenido largo</label>
          <Card className="lab-card" gap="$sm">
            <SectionLabel>Saldo disponible</SectionLabel>
            <Text {...TYPO.amountLarge} color="$text" style={{ overflowWrap: 'anywhere' }}>{formatCurrency(long ? 123456789.15 : 2840)}</Text>
            <Text color="$textSecondary">{long ? 'Cuenta compartida para los gastos y servicios del hogar' : 'Cuenta personal'}</Text>
          </Card>
          <Card className="lab-card" gap="$xs">
            <SectionLabel>Pagos de tarjeta</SectionLabel>
            {periods.map(item => <PaymentPeriodSummary key={item.label} {...item} />)}
          </Card>
          <SectionLabel>Historial de cortes</SectionLabel>
          <Card className="lab-card payment-history" noPadding overflow="hidden">
            <HistoryEntry dates="2 oct – 1 nov 2026" amount={long ? 123456789.15 : 1350}
              status="Vencido · 6 nov 2026" tone="late">
              <Text color="$textSecondary">Mínimo restante · {formatCurrency(150)}</Text>
            </HistoryEntry>
            <HistoryEntry dates="2 sep – 1 oct 2026" amount={825} status="Total pagado" tone="paid">
              <Text color="$textSecondary">Pago del 5 oct 2026 · {formatCurrency(825)}</Text>
            </HistoryEntry>
          </Card>
          <Text fontSize={13} color="$textSecondary">
            Despliega un corte para consultar sus abonos. Las fechas, el estado y el importe permanecen visibles.
          </Text>
          <CollapsibleGroup title="Movimientos" countLabel="2" expanded={expanded} onToggle={() => setExpanded(!expanded)}>
            <YStack padding="$md" gap="$md">
              {[['Supermercado', '−$850.00'], ['Cafetería', '−$95.00']].map(([name, total]) =>
                <XStack key={name} flexWrap="wrap" gap="$sm" justifyContent="space-between">
                  <Text color="$text">{name}</Text><Text color="$expense">{total}</Text>
                </XStack>)}
            </YStack>
          </CollapsibleGroup>
        </>
      case 'conciliacion':
        return <StatementExample />
      case 'graficas':
        return <Suspense fallback={<Text color="$textSecondary">Cargando gráficas…</Text>}>
          <Charts scheme={scheme} view={chart} select={setChart} expanded={showValues} toggle={() => setShowValues(!showValues)} />
        </Suspense>
      case 'indicadores': {
        const data = [
          { label: 'Comida', value: progress * 6, color: colors.primary },
          { label: 'Transporte', value: progress * 4, color: colors.warning },
        ]
        const selected = data[slice]
        return <>
          <label className="lab-slider">Presupuesto utilizado · {progress}%
            <input type="range" min="0" max="125" value={progress} onChange={event => {
              const value = Number(event.target.value)
              setProgress(value)
              if (!value) setSlice(-1)
            }} />
          </label>
          <Card className="lab-card" gap="$lg" alignItems="center">
            <DonutChart size={160} strokeWidth={18} data={data} activeIndex={slice}
              centerLabel={selected?.label ?? 'Total de gastos'} centerValue={formatCurrency(selected?.value ?? progress * 10)}
              onSelect={index => setSlice(index === slice ? -1 : index)} />
            <Text {...TYPO.caption} color="$textSecondary">
              {progress ? 'Selecciona un segmento para ver su importe. Vuelve a pulsarlo para ver el total.' : 'Sin gastos registrados'}
            </Text>
            <ProgressBar progress={progress / 100} color={colors.primary} />
            <Text color={progress > 100 ? '$expense' : '$textSecondary'}>{progress > 100 ? 'Presupuesto excedido' : 'Dentro del presupuesto'}</Text>
          </Card>
        </>
      }
      case 'superficies':
        return <Card className="lab-card" gap="$md">
          {(Object.keys(surfaces) as Surface[]).map(kind => <Button key={kind} variant={kind === 'form' ? 'primary' : 'secondary'}
            title={surfaces[kind]} onPress={() => setOverlay({ scheme, kind })} />)}
          <Text color="$textSecondary" fontSize={13}>Prueba Escape, el botón de cierre o un toque fuera del panel.</Text>
        </Card>
      default:
        return <Foundations page={page} scheme={scheme} />
    }
  }

  const gallery = <>
    <div className="lab-grid" data-page={page}>
      {themes.map(scheme => (
        <div className="lab-column" key={scheme}>
          <Theme name={scheme}>
            <section aria-label={'Tema ' + modes[scheme].toLowerCase()} className="lab-preview" data-theme={scheme} style={{ colorScheme: scheme }}>
              <div className="lab-preview-title"><span><i className="lab-disc" data-mode={scheme} />{modes[scheme]}</span>
                <a href="#colores" aria-label="Ver paleta">{(['primary', 'income', 'expense', 'credit', 'debit'] as const).map(key =>
                  <i key={key} style={{ background: palettes[scheme][key] }} />)}</a></div>
              {example(scheme)}
            </section>
          </Theme>
        </div>
      ))}
    </div>
    {picker && <Theme name={picker}><PeriodPickerModal onClose={() => setPicker(null)} /></Theme>}
    {overlay && <ExampleOverlay overlay={overlay} close={() => setOverlay(null)} />}
  </>

  if (page === 'navegacion') return <MemoryRouter>{gallery}</MemoryRouter>
  return page === 'periodos'
    ? <PeriodProvider><FiltersProvider>{gallery}</FiltersProvider></PeriodProvider>
    : gallery
}
