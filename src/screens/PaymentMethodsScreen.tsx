import { getPaymentMethodColor } from '@/constants/webTheme'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Text, XStack, YStack } from 'tamagui'

import { formatPaymentMethodName, getPaymentMethodIcon, getPaymentMethodLabel } from '@/utils/paymentMethod'
import { PaymentMethodEditorModal } from '@/components/settings/PaymentMethodEditorModal'
import { BackLink } from '@/components/ui/BackLink'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { ActionRow } from '@/components/ui/ActionRow'
import { useData } from '@/hooks/useData'
import { PaymentMethod } from '@/types'
import { formatCreditPaymentSchedule } from '@/utils/paymentSchedule'

const typeLabel = (method: PaymentMethod) => {
  if (method.type === 'cash') return 'Efectivo'
  const holder = method.cardholder_name
    ? ` · A nombre de ${method.cardholder_name}`
    : ''
  if (method.type === 'debit') return `Débito${holder}`
  return `${getPaymentMethodLabel(method.type)} · ${formatCreditPaymentSchedule(method)}${holder}`
}

/**
 * Métodos de pago — pantalla propia (antes dentro de Ajustes).
 * Lista los métodos y permite crear, editar y borrar.
 */
export default function PaymentMethodsScreen() {
  const navigate = useNavigate()
  const { paymentMethods } = useData()
  const [editing, setEditing] = useState<PaymentMethod | null | undefined>(undefined)

  const sheetHost = editing !== undefined ? document.getElementById('sheet-root') : null

  return (
    <YStack gap="$lg">
      <BackLink onPress={() => navigate('/ajustes')} />

      <YStack gap="$sm">
        <XStack justifyContent="space-between" alignItems="center">
          <Text fontSize={16} fontWeight="800" color="$text">
            Métodos de pago
          </Text>
          <Button title="Agregar" ariaLabel="Agregar método de pago" icon="add"
            size="sm" variant="secondary" onPress={() => setEditing(null)} />
        </XStack>

        <Card gap={0} noPadding>
          {paymentMethods.length === 0 ? (
            <Text fontSize={14} color="$tabIconDefault" padding="$lg">
              Sin métodos de pago todavía.
            </Text>
          ) : (
            paymentMethods.map((method) => (
              <ActionRow key={method.id} title={formatPaymentMethodName(method)}
                subtitle={typeLabel(method)} icon={getPaymentMethodIcon(method.type)}
                iconColor={getPaymentMethodColor(method.type)}
                ariaLabel={`Editar ${formatPaymentMethodName(method)}`} onPress={() => setEditing(method)} />
            ))
          )}
        </Card>
      </YStack>

      {editing !== undefined && sheetHost ? createPortal(
        <PaymentMethodEditorModal
          key={editing?.id ?? 'nuevo'}
          editing={editing}
          onClose={() => setEditing(undefined)}
        />,
        sheetHost
      ) : null}
    </YStack>
  )
}
