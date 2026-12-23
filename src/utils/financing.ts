import type { PaymentMethodType } from '@/types';

/** Tarjetas con corte y pago diferido, incluidas las departamentales. */
export function isFinancedPaymentMethod(
  type: PaymentMethodType | null | undefined
): boolean {
  return type === 'credit' || type === 'departmental';
}
