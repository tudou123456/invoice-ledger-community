import type { InvoiceInput } from '../../../../shared/contract/schemas.js';
import type { AmountParts } from '../../lib/money.js';
import type { InvoiceRow } from './query.js';

export type InvoiceFace = Pick<
  InvoiceRow,
  | 'invoice_no'
  | 'invoice_code'
  | 'check_code'
  | 'invoice_type_id'
  | 'issue_date'
  | 'invoice_status'
  | 'amount_incl_tax_cents'
  | 'amount_excl_tax_cents'
  | 'tax_cents'
  | 'tax_rate_bp'
>;

/** 只改备注等字段时保留整票税额。切换红蓝票时三项一起换符号，不能按税率重算尾差。 */
export function retainedAmounts(
  input: Pick<InvoiceInput, 'amountInclTaxCents' | 'amountExclTaxCents' | 'taxCents' | 'taxRateBp'>,
  current: InvoiceFace,
  status: 'normal' | 'red',
): AmountParts | null {
  if (
    input.amountExclTaxCents !== undefined ||
    input.taxCents !== undefined ||
    input.amountInclTaxCents !== Math.abs(current.amount_incl_tax_cents) ||
    input.taxRateBp !== current.tax_rate_bp
  )
    return null;
  const wasNegative = current.amount_incl_tax_cents < 0;
  const sign = (status === 'red') === wasNegative ? 1 : -1;
  return {
    inclCents: sign * current.amount_incl_tax_cents,
    exclCents: sign * current.amount_excl_tax_cents,
    taxCents: sign * current.tax_cents,
  };
}
