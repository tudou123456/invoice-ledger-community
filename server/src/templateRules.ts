import { z } from 'zod';
import { validatePaymentRule } from '../../shared/paymentRules.js';
const report = z
  .object({
    protocol: z.literal('1.0'),
    kind: z.enum(['original-check', 'unit-report']),
    id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
    version: z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/),
    title: z.string().trim().min(1).max(80),
    author: z.string().trim().min(1).max(80).optional(),
    side: z.enum(['sales', 'purchase']),
    period: z.enum(['current', 'previous', 'all']),
    check: z.enum(['invoice', 'payment']).optional(),
  })
  .strict();
export function readTemplate(data: unknown) {
  if (data && typeof data === 'object' && 'kind' in data && data.kind === 'import-map') {
    return validatePaymentRule(data);
  }
  const result = report.safeParse(data);
  if (!result.success) throw Error('无法识别该模板。请检查类型、版本、期间和业务方向');
  const parsed = result.data;
  if ((parsed.kind === 'original-check') !== !!parsed.check)
    throw Error('仅原件检查模板需要指定检查发票或流水');
  return parsed;
}
export type Template = ReturnType<typeof readTemplate>;
export const targetOf = (t: Template) => (t.kind === 'import-map' ? t.target : t.kind);
export function describeTemplate(t: Template) {
  if (t.kind === 'import-map') {
    const c = t.columns;
    return [
      t.target === 'payments' ? '收款' : '付款',
      '单位 · ' + c.party,
      '日期 · ' + c.paidAt,
      '金额 · ' + c.amountCents,
      '方式 · ' + c.method,
      '备注 · ' + (c.note ?? '不导入'),
      ...Object.entries(t.methodMap).map(
        ([name, value]) =>
          name +
          ' → ' +
          { corporate: '对公转账', cash: '现金', acceptance: '承兑', other: '其他' }[value],
      ),
    ];
  }
  return [
    t.side === 'sales' ? '销售' : '采购',
    { current: '本月', previous: '上月', all: '全部期间' }[t.period],
    t.check ? (t.check === 'invoice' ? '缺发票原件' : '缺流水凭证') : '单位月报',
    t.author ? '作者 · ' + t.author : '本地模板',
  ];
}
