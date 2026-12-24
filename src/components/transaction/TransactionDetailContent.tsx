import { palette } from '@/constants/webTheme'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Text, XStack, YStack } from 'tamagui'

import { TransactionDetailBody } from '@/components/transaction/TransactionDetailBody'
import { TransactionEditActions } from '@/components/transaction/TransactionEditActions'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/Field'
import { Card } from '@/components/ui/Card'
import { IconButton } from '@/components/ui/CategoryIcon'
import { AppIcon } from '@/components/ui/Icon'
import { SidePeek } from '@/components/ui/SidePeek'
import { useData } from '@/hooks/useData'
import { useModals } from '@/contexts/ModalsContext'
import { movementPath } from '@/utils/movementLinks'
import { useTransactionEdit } from '@/hooks/useTransactionEdit'

type Props = {
  transactionId: string
  /** `page` = ruta completa; `peek` = panel lateral sobre la pantalla actual */
  variant: 'page' | 'peek'
  onClose?: () => void
  /** Controla la animación del peek; la página siempre está abierta. */
  open?: boolean
}

/**
 * Detalle de un movimiento, compartido por la página completa
 * (`/movimientos/:id`) y por el side peek de la misma pestaña.
 *
 * El estado de edición vive aquí para que el candado del header del peek y la
 * barra Guardar/Descartar usen el mismo borrador.
 */
export function TransactionDetailContent({
  transactionId,
  variant,
  onClose,
  open = true,
}: Props) {
  const navigate = useNavigate()
  const isPeek = variant === 'peek'
  const { transactions, deleteTransaction, loading, historyError } = useData()
  const transaction = transactions.find((item) => item.id === transactionId)
  const edit = useTransactionEdit(transaction)
  const { openTransactionForm } = useModals()
  const { search } = useLocation()
  const unlock = edit.unlock
  const split = (transaction?.operation?.transactions.length ?? 0) > 1

  // Consumir la intención una sola vez. Los valores siempre salen de la operación vigente.
  useEffect(() => {
    if (isPeek || search !== '?editar=1' || !transaction || loading || historyError) return
    // El formulario de pagos usa flushSync y debe abrirse fuera del ciclo de React.
    const frame = requestAnimationFrame(() => {
      if (split) openTransactionForm(transaction.id)
      else unlock()
      navigate(movementPath(transaction.id), { replace: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [isPeek, search, transaction, loading, historyError, split, openTransactionForm, unlock, navigate])

  const cancelEdit = edit.cancel
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Al terminar la animación de cierre el peek sigue montado (para no
  // desmontarlo a mitad del slide), así que aquí se vuelve a bloquear.
  useEffect(() => {
    if (!open) cancelEdit()
  }, [open, cancelEdit])

  const close = () => {
    if (isPeek) onClose?.()
    else navigate('/movimientos')
  }

  const discardAndClose = () => {
    if (edit.saving) return
    if (edit.unlocked && edit.dirty) {
      if (!window.confirm('¿Descartar los cambios sin guardar?')) return
      edit.cancel()
    }
    close()
  }

  const toggleLock = () => {
    if (edit.saving) return

    if (!edit.unlocked) {
      edit.unlock()
      return
    }

    if (edit.dirty) {
      if (!window.confirm('¿Descartar los cambios sin guardar?')) return
      edit.cancel()
      return
    }

    edit.cancel()
  }

  const onDelete = async () => {
    if (!transaction || edit.saving || deleting) return
    if (
      !window.confirm(
        transaction.breakdown_status === 'not_required'
          ? '¿Eliminar la operación y todos sus pagos? Puedes recuperarla desde la papelera de Movimientos.'
          : '¿Eliminar la operación, su desglose y todos sus pagos? Puedes recuperarla desde la papelera de Movimientos.'
      )
    ) {
      return
    }
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteTransaction(transaction.id, transaction.operation?.version)
      close()
    } catch (cause) {
      setDeleteError((cause as Error).message)
    } finally {
      setDeleting(false)
    }
  }

  const openInNewTab = () => {
    window.open(
      window.location.origin + movementPath(transactionId),
      '_blank',
      'noopener,noreferrer'
    )
  }

  if (!isPeek && !transaction && loading) {
    return <Text color="$tabIconDefault">Cargando movimiento…</Text>
  }
  if (!transaction) {
    const missing = (
      <Card>
        <YStack alignItems="center" gap="$md" padding="$xl">
          <AppIcon name="alert-circle-outline" size={44} color={palette.muted} />
          <Text color="$tabIconDefault" textAlign="center">
            Movimiento no encontrado. Puede que ya se haya eliminado.
          </Text>
          <Button
            title={isPeek ? 'Cerrar' : 'Volver a Movimientos'}
            onPress={close}
          />
        </YStack>
      </Card>
    )

    if (isPeek) {
      return (
        <SidePeek
          open={open}
          onClose={close}
          title="Detalle del movimiento">
          {missing}
        </SidePeek>
      )
    }

    return missing
  }

  const lockButton = split ? (
    <IconButton icon="create-outline" onPress={() => openTransactionForm(transaction.id)} ariaLabel="Editar operación y pagos" />
  ) : (
    <IconButton
      icon={edit.unlocked ? 'lock-open' : 'lock-closed'}
      color={edit.unlocked ? palette.primary : palette.text}
      onPress={toggleLock}
      ariaLabel={edit.unlocked ? 'Bloquear edición' : 'Desbloquear edición'}
    />
  )

  const deleteButton = (
    <IconButton
      icon="trash-outline"
      danger
      onPress={() => void onDelete()}
      ariaLabel="Eliminar movimiento"
    />
  )

  if (isPeek) {
    return (
      <SidePeek
        open={open}
        onClose={discardAndClose}
        onEscape={() => {
          if (edit.saving) return
          if (edit.unlocked) {
            if (edit.dirty) {
              if (!window.confirm('¿Descartar los cambios sin guardar?')) return
            }
            edit.cancel()
            return
          }
          discardAndClose()
        }}
        title="Detalle del movimiento"
        headerActions={
          <>
            {lockButton}
            <IconButton
              icon="open-outline"
              onPress={openInNewTab}
              ariaLabel="Abrir en otra pestaña"
            />
            {deleteButton}
          </>
        }
        footer={
          edit.unlocked ? <TransactionEditActions edit={edit} /> : undefined
        }>
        {deleteError ? <FormError>{deleteError}</FormError> : null}
        <TransactionDetailBody transaction={transaction} edit={edit} />
      </SidePeek>
    )
  }

  return (
    <YStack gap="$lg">
      <XStack alignItems="center" justifyContent="space-between" gap="$md">
        <Button
          title="← Volver"
          variant="secondary"
          size="sm"
          onPress={discardAndClose}
        />
        <XStack gap="$xs">
          {lockButton}
          {deleteButton}
        </XStack>
      </XStack>

      {deleteError ? <FormError>{deleteError}</FormError> : null}
        <TransactionDetailBody transaction={transaction} edit={edit} />

      {edit.unlocked ? (
        <YStack
          position="sticky"
          bottom={0}
          zIndex={10}
          paddingTop="$sm"
          backgroundColor="$background">
          <TransactionEditActions edit={edit} />
        </YStack>
      ) : null}
    </YStack>
  )
}
