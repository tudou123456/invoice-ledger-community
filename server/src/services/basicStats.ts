import type { AppContext } from '../db/index.js';
import { escapeLike, placeholders } from '../lib/utils.js';
import { categoryDescendantIds } from './categories.js';

export interface BasicStats {
  invoiceCents: number;
  paidCents: number;
}
function totals(ctx: AppContext, ids: number[], purchase: boolean) {
  const result = new Map<number, BasicStats>();
  if (!ids.length) return result;
  const prefix = purchase ? 'purchase_' : '',
    key = purchase ? 'supplier_id' : 'customer_id';
  const slots = placeholders(ids);
  const rows = ctx.db
    .prepare(
      `
    SELECT party, SUM(billed) AS billed, SUM(paid) AS paid FROM (
      SELECT ${key} AS party, amount_incl_tax_cents AS billed, 0 AS paid FROM ${prefix}invoices
        WHERE invoice_status!='void' AND ${key} IN (${slots})
      UNION ALL
      SELECT ${key},0,amount_cents FROM ${prefix}payments WHERE ${key} IN (${slots})
    ) GROUP BY party`,
    )
    .all(...ids, ...ids);
  for (const row of rows)
    result.set(Number(row.party), {
      invoiceCents: Number(row.billed),
      paidCents: Number(row.paid),
    });
  return result;
}
export const customerStats = (ctx: AppContext, ids: number[]) => totals(ctx, ids, false);
export const supplierStats = (ctx: AppContext, ids: number[]) => totals(ctx, ids, true);

// Keep the same name, tax number, contact and phone search as both directory lists.
export function directoryFilter(keyword?: string) {
  if (!keyword) return { sql: '1', params: [] };
  const like = '%' + escapeLike(keyword) + '%';
  const fields = ['name', 'tax_no', 'contact', 'phone'];
  return {
    sql: '(' + fields.map((field) => `p.${field} LIKE ? ESCAPE '\\'`).join(' OR ') + ')',
    params: fields.map(() => like),
  };
}

export function directoryScope(ctx: AppContext, keyword?: string, categoryId?: number) {
  const filter = directoryFilter(keyword);
  if (categoryId === 0) filter.sql += ' AND p.category_id IS NULL';
  else if (categoryId) {
    filter.sql += ' AND p.category_id IN (SELECT value FROM json_each(?))';
    filter.params.push(JSON.stringify(categoryDescendantIds(ctx, categoryId)));
  }
  return filter;
}
export function directoryTotals(
  ctx: AppContext,
  purchase: boolean,
  keyword?: string,
  categoryId?: number,
) {
  const { sql, params } = directoryScope(ctx, keyword, categoryId);
  const prefix = purchase ? 'purchase_' : '',
    key = purchase ? 'supplier_id' : 'customer_id';
  const row = ctx.db
    .prepare(
      `WITH matched AS (SELECT p.id FROM ${purchase ? 'suppliers' : 'customers'} p WHERE ${sql})
    SELECT (SELECT COALESCE(SUM(amount_incl_tax_cents),0) FROM ${prefix}invoices
      JOIN matched m ON ${key}=m.id WHERE invoice_status!='void') AS invoiceCents,
      (SELECT COALESCE(SUM(amount_cents),0) FROM ${prefix}payments JOIN matched m ON ${key}=m.id) AS paidCents`,
    )
    .get(...params)!;
  return { invoiceCents: Number(row.invoiceCents), paidCents: Number(row.paidCents) };
}
