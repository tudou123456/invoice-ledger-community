export interface AmountParts {
  inclCents: number;
  exclCents: number;
  taxCents: number;
}

/** 从十进制文本按第三位小数四舍五入，避免 1.005 * 100 变成 100.499…，红冲与正票对称。 */
export function parseMoneyToCents(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    if (Math.abs(value) < 0.005) return 0;
  } else if (typeof value !== 'string') return null;
  const text = typeof value === 'string' ? value.replace(/[¥￥,，\s]/g, '') : String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const fraction = match[3] ?? '';
  const cents =
    Number(match[2] + fraction.slice(0, 2).padEnd(2, '0')) + (fraction[2] >= '5' ? 1 : 0);
  if (!Number.isSafeInteger(cents)) return null;
  return match[1] && cents ? -cents : cents;
}

/** 用于已校验的数值参数。无效值不得静默记成 0。 */
export function yuanToCents(value: number): number {
  return parseMoneyToCents(value) ?? Number.NaN;
}

export function calcAmountsFromIncl(inclCents: number, rateBp: number): AmountParts {
  const exclCents =
    Math.sign(inclCents) * Math.round((Math.abs(inclCents) * 10000) / (10000 + rateBp));
  return { inclCents, exclCents, taxCents: inclCents - exclCents };
}

export function calcAmountsFromExcl(exclCents: number, rateBp: number): AmountParts {
  const taxCents = Math.sign(exclCents) * Math.round((Math.abs(exclCents) * rateBp) / 10000) || 0;
  return { inclCents: exclCents + taxCents, exclCents, taxCents };
}
