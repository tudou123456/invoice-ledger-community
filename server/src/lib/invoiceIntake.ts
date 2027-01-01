import type { InvoiceInput } from '../../../shared/contract/schemas.js';
import { resolveInvoiceAmounts } from './money.js';

export function intakeAmounts(
  input: Pick<InvoiceInput, 'amountInclTaxCents' | 'taxRateBp' | 'amountExclTaxCents' | 'taxCents'>,
  _side: 'sales' | 'purchase',
  _party: { name: string },
  _date: string,
  _status: 'normal' | 'red',
) {
  return resolveInvoiceAmounts(
    input.amountInclTaxCents,
    input.taxRateBp,
    input.amountExclTaxCents,
    input.taxCents,
  );
}
