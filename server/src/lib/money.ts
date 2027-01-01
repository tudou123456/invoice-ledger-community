import { type AmountParts, calcAmountsFromIncl } from '../../../shared/money.js';
export type {AmountParts};

export function resolveInvoiceAmounts(
  inclCents: number,
  rateBp: number,
  faceExclCents?: number | null,
  faceTaxCents?: number | null,
): AmountParts {
  if (
    faceExclCents !== undefined &&
    faceExclCents !== null &&
    faceTaxCents !== undefined &&
    faceTaxCents !== null &&
    Number.isInteger(faceExclCents) &&
    Number.isInteger(faceTaxCents) &&
    faceExclCents >= 0 &&
    faceTaxCents >= 0 &&
    faceExclCents + faceTaxCents === inclCents
  ) {
    return { inclCents, exclCents: faceExclCents, taxCents: faceTaxCents };
  }
  return calcAmountsFromIncl(inclCents, rateBp);
}
