import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Spinner, Text, XStack, YStack } from 'tamagui'

import { BorderedChip } from '@/components/ui/BorderedStack'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/Field'
import { AppIcon } from '@/components/ui/Icon'
import { Modal, type ModalHandle } from '@/components/ui/Modal'
import { focusOutline } from '@/constants/ui'
import { useData, type ReceiptScan } from '@/hooks/useData'
import { useMobileSheet } from '@/hooks/useMobileSheet'

const maxImageBytes = 2 * 1024 * 1024

async function prepareImage(url: string) {
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    throw new Error('El navegador no pudo abrir la foto. Prueba con una imagen JPEG o PNG.')
  }

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('No se pudo preparar la foto.')

  for (const maxSide of [2400, 1800, 1300]) {
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (jpeg?.type === 'image/jpeg' && jpeg.size <= maxImageBytes) return jpeg
  }

  throw new Error('La foto supera el límite de 2 MB. Prueba con otra imagen.')
}

type Props = {
  disabled: boolean
  onResult: (result: ReceiptScan) => string
}

export function ReceiptScanner({ disabled, onResult }: Props) {
  const { scanReceipt } = useData()
  const mobile = useMobileSheet()
  const trigger = useRef<HTMLElement>(null)
  const sheet = useRef<ModalHandle>(null)
  const request = useRef<AbortController | null>(null)
  const restoreFocus = useRef(false)
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [phase, setPhase] = useState<'preparing' | 'scanning' | null>(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const host = open ? document.getElementById('sheet-root') : null

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  useEffect(() => () => request.current?.abort(), [])

  useLayoutEffect(() => {
    if (open || !restoreFocus.current) return
    restoreFocus.current = false
    trigger.current?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (disabled) request.current?.abort()
  }, [disabled])

  const selectImage = (selected?: File) => {
    if (!selected || request.current || disabled) return
    if (selected.type && !selected.type.startsWith('image/')) {
      setError('Selecciona una imagen del ticket.')
      return
    }
    setPreview(null)
    setFile(selected)
    setError('')
  }

  const finishSheet = () => {
    request.current?.abort()
    request.current = null
    setPhase(null)
    setFile(null)
    setPreview(null)
    setError('')
    setDragging(false)
    restoreFocus.current = true
    setOpen(false)
  }

  const analyze = async () => {
    if (!preview || request.current || disabled) return
    const controller = new AbortController()
    request.current = controller
    setPhase('preparing')
    setError('')
    try {
      const image = await prepareImage(preview)
      controller.signal.throwIfAborted()
      setPhase('scanning')
      const result = await scanReceipt(image, controller.signal)
      if (controller.signal.aborted) return
      sheet.current?.(() => {
        setStatus(onResult(result))
        finishSheet()
      })
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'No se pudo analizar el ticket.')
      }
    } finally {
      if (request.current === controller) {
        request.current = null
        setPhase(null)
      }
    }
  }

  return (
    <YStack gap="$sm" alignItems="center" paddingTop="$lg" borderTopWidth={1} borderTopColor="$border">
      <BorderedChip ref={(node) => { trigger.current = node instanceof HTMLElement ? node : null }}
        className="receipt-scan-trigger" size="sm" role="button" aria-label="Escanear ticket"
        aria-haspopup="dialog" aria-expanded={open}
        borderColor="$primary"
        aria-disabled={disabled} tabIndex={disabled ? -1 : 0} opacity={disabled ? 0.48 : 1}
        cursor={disabled ? 'not-allowed' : 'pointer'} focusVisibleStyle={focusOutline}
        hoverStyle={disabled ? undefined : { backgroundColor: '$surfaceHover' }}
        pressStyle={disabled ? undefined : { opacity: 0.8 }}
        onPress={() => { if (!disabled) setOpen(true) }}
        onKeyDown={(event) => {
          const key = (event as unknown as { key?: string }).key
          if (!disabled && (key === 'Enter' || key === ' ')) {
            event.preventDefault()
            setOpen(true)
          }
        }}>
        <Text color="$primary" display="flex"><AppIcon name="receipt-outline" size={16} /></Text>
        <Text color="$primary" fontSize={13} fontWeight="700">Escanear ticket</Text>
      </BorderedChip>
      {host ? createPortal(
        <Modal ref={sheet} open onClose={finishSheet} title="Escanear ticket" width={480}
          className="receipt-scan-sheet" initialFocus={mobile ? undefined : '.receipt-file-input'}
          footer={<Button title="Procesar" disabled={!preview || !!phase || disabled} onPress={() => void analyze()} />}>
          <YStack position="relative" gap="$sm" alignItems="center" justifyContent="center"
            minHeight="$11" padding="$lg" borderWidth={1} borderStyle="dashed" borderRadius="$lg"
            borderColor={dragging ? '$primary' : '$borderStrong'} backgroundColor={dragging ? '$surfaceHover' : '$background'}
            focusWithinStyle={focusOutline}
            onDragOver={(event) => {
              event.preventDefault()
              event.dataTransfer.dropEffect = phase || disabled ? 'none' : 'copy'
              if (!phase && !disabled) setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragging(false)
              selectImage(event.dataTransfer.files[0])
            }}>
            {preview
              ? <img src={preview} alt="Vista previa del ticket" style={{ maxWidth: '100%', maxHeight: 'min(40dvh, 18rem)', objectFit: 'contain' }} />
              : <AppIcon name="receipt-outline" size={28} />}
            <Text color="$text" fontSize={14} fontWeight="700">{preview ? 'Cambiar foto' : 'Tomar o elegir foto'}</Text>
            {!preview && !mobile ? <Text color="$tabIconDefault" fontSize={13}>También puedes arrastrar una imagen aquí.</Text> : null}
            <input className="receipt-file-input" type="file" accept="image/*"
              aria-label={preview ? 'Cambiar foto' : 'Tomar o elegir foto'} disabled={!!phase || disabled}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: phase ? 'default' : 'pointer' }}
              onChange={(event) => {
                const selected = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                selectImage(selected)
              }} />
          </YStack>
          {phase ? (
            <XStack gap="$sm" alignItems="center" role="status">
              <Spinner size="small" color="$primary" />
              <Text color="$text" fontSize={13}>{phase === 'preparing' ? 'Preparando foto…' : 'Leyendo ticket…'}</Text>
            </XStack>
          ) : null}
          {error ? <div role="alert"><FormError>{error}</FormError></div> : null}
        </Modal>,
        host
      ) : null}
      {status ? <Text color="$text" fontSize={13} role="status">{status}</Text> : null}
    </YStack>
  )
}
