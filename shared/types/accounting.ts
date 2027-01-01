import type { PaymentMethod } from './common.js';

export const PROOF_METHODS: Record<PaymentMethod, string> = {
  cash: '现金',
  acceptance: '承兑',
  corporate: '对公转账',
  other: '其他',
};

export type InvoiceMethodFilter = PaymentMethod | 'unfilled';

export function readInvoiceMethod(value: unknown): InvoiceMethodFilter | undefined {
  return typeof value === 'string' && (value === 'unfilled' || Object.hasOwn(PROOF_METHODS, value))
    ? (value as InvoiceMethodFilter)
    : undefined;
}
