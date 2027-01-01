import type { InvoiceType } from '../../../shared/types.js';

import type { AppContext } from '../db/index.js';

import { ApiError } from '../lib/http.js';

interface InvoiceTypeRow {
  id: number;
  code: string;
  name: string;
  group_name: string;
  default_rate_bp: number;
  sort: number;
  usage_count?: number;
}

export function mapInvoiceType(row: InvoiceTypeRow): InvoiceType {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    groupName: row.group_name,
    defaultRateBp: row.default_rate_bp,
    sort: row.sort,
    ...(row.usage_count === undefined ? {} : { usageCount: row.usage_count }),
  };
}

export function listInvoiceTypes(
  ctx: AppContext,
  side: 'sales' | 'purchase' = 'sales',
): InvoiceType[] {
  const usageSql =
    side === 'purchase'
      ? '(SELECT COUNT(*) FROM purchase_invoices i WHERE i.invoice_type_id = t.id)'
      : '(SELECT COUNT(*) FROM invoices i WHERE i.invoice_type_id = t.id)';
  const rows = ctx.db
    .prepare(
      `SELECT t.*, ${usageSql} AS usage_count
       FROM invoice_types t
       ORDER BY t.sort, t.id`,
    )
    .all() as unknown as InvoiceTypeRow[];
  return rows.map(mapInvoiceType);
}

export function getInvoiceType(ctx: AppContext, id: number): InvoiceType {
  const row = ctx.db.prepare('SELECT * FROM invoice_types WHERE id = ?').get(id) as unknown as
    InvoiceTypeRow | undefined;
  if (!row) throw new ApiError(404, 'INVOICE_TYPE_NOT_FOUND', '发票类型不存在');
  return mapInvoiceType(row);
}
