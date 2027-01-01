import {
  type AmountParts,
  calcAmountsFromIncl as calcFromIncl,
  calcAmountsFromExcl as calcFromExcl,
  parseMoneyToCents as parseAmountToCents,
} from '../../shared/money.js';
export { type AmountParts, calcFromIncl, calcFromExcl, parseAmountToCents };

export function createAmountParts(
  mode: 'incl' | 'excl',
  cents: number,
  rateBp: number,
): AmountParts {
  return mode === 'incl' ? calcFromIncl(cents, rateBp) : calcFromExcl(cents, rateBp);
}

export interface InvoiceFaceAmounts {
  amountInclTaxCents: number | null;
  amountExclTaxCents: number | null;
  taxCents: number | null;
  taxRateBp: number;
}

/** 预览和提交共用。原金额或税率变更后，不能再沿用原票税额。 */
export function invoiceFormAmounts(
  mode: 'incl' | 'excl',
  cents: number,
  rateBp: number,
  face?: InvoiceFaceAmounts | null,
) {
  if (
    mode === 'incl' &&
    face &&
    face.taxRateBp === rateBp &&
    face.amountInclTaxCents != null &&
    face.amountExclTaxCents != null &&
    face.taxCents != null &&
    Math.abs(face.amountInclTaxCents) === cents &&
    face.amountExclTaxCents + face.taxCents === face.amountInclTaxCents &&
    Math.abs(face.amountExclTaxCents) + Math.abs(face.taxCents) === cents
  ) {
    return {
      inclCents: cents,
      exclCents: Math.abs(face.amountExclTaxCents),
      taxCents: Math.abs(face.taxCents),
      fromFace: true,
    };
  }
  return { ...createAmountParts(mode, cents, rateBp), fromFace: false };
}

export function formatMoney(cents: number | null | undefined): string {
  return `¥${((cents ?? 0) / 100).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatMoneyNumber(cents: number | null | undefined): string {
  return ((cents ?? 0) / 100).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatMoneyShort(cents: number | null | undefined): string {
  const value = (cents ?? 0) / 100;
  if (Math.abs(value) >= 100000000) return `¥${(value / 100000000).toFixed(2)}亿`;
  if (Math.abs(value) >= 10000) return `¥${(value / 10000).toFixed(1)}万`;
  return `¥${value.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`;
}

export function formatRate(bp: number): string {
  return `${(bp / 100).toFixed(Number.isInteger(bp / 100) ? 0 : 2)}%`;
}

export function formatPercent(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}
