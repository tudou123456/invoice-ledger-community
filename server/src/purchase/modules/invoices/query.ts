import type {
  PurchaseInvoiceDetail,
  PurchaseInvoiceListResult,
  PurchaseInvoiceRecord,
  Tag,
} from '../../../../../shared/types.js';
import type { InvoiceStatus } from '../../../../../shared/types.js';
import type { AppContext } from '../../../db/index.js';
import type { DocumentFilter } from '../../../documentFiles.js';
import { readInvoiceMethod, type InvoiceMethodFilter } from '../../../../../shared/types.js';
import { ApiError, pagination } from '../../../lib/http.js';
import { normalizeDate } from '../../../lib/dates.js';
import { escapeLike, placeholders } from '../../../lib/utils.js';
import { getTagsForEntities } from '../../../services/tags.js';
import { listAttachments } from '../../../services/attachments.js';
import { categoryDescendantIds } from '../../../services/categories.js';

export interface PurchaseInvoiceRow {
  id: number;
  invoice_no: string;
  invoice_code: string | null;
  payment_method: PurchaseInvoiceRecord['paymentMethod'];
  check_code: string | null;
  invoice_type_id: number;
  supplier_id: number | null;
  supplier_name: string;
  supplier_tax_no: string | null;
  category_id: number | null;
  amount_incl_tax_cents: number;
  amount_excl_tax_cents: number;
  tax_rate_bp: number;
  tax_cents: number;
  issue_date: string;
  invoice_status: InvoiceStatus;
  note: string | null;
  created_at: string;
  updated_at: string;
  invoice_type_name: string;
  invoice_type_code: string;
  category_name: string | null;
  attachment_count: number;
}

export const PURCHASE_INVOICE_SELECT = `
  SELECT i.*, t.name AS invoice_type_name, t.code AS invoice_type_code,
    cat.name AS category_name,
    (SELECT COUNT(*) FROM attachments a
      WHERE a.entity_type = 'invoice' AND a.entity_id = i.id AND a.side = 'purchase') AS attachment_count
  FROM purchase_invoices i
  JOIN invoice_types t ON t.id = i.invoice_type_id
  LEFT JOIN categories cat ON cat.id = i.category_id
`;

export function mapPurchaseInvoiceRow(
  row: PurchaseInvoiceRow,
  tags: Tag[] = [],
): PurchaseInvoiceRecord {
  return {
    id: row.id,
    invoiceNo: row.invoice_no,
    invoiceCode: row.invoice_code,
    paymentMethod: row.payment_method,
    checkCode: row.check_code,
    invoiceTypeId: row.invoice_type_id,
    invoiceTypeName: row.invoice_type_name,
    invoiceTypeCode: row.invoice_type_code,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    supplierTaxNo: row.supplier_tax_no,
    categoryId: row.category_id,
    categoryName: row.category_name,
    amountInclTaxCents: row.amount_incl_tax_cents,
    amountExclTaxCents: row.amount_excl_tax_cents,
    taxRateBp: row.tax_rate_bp,
    taxCents: row.tax_cents,
    issueDate: row.issue_date,
    invoiceStatus: row.invoice_status,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    tags,
    attachmentCount: row.attachment_count,
  };
}

export interface PurchaseInvoiceFilters {
  paymentMethod?: InvoiceMethodFilter;
  keyword?: string;
  invoiceTypeId?: number;
  supplierId?: number;
  supplierName?: string;
  categoryId?: number;
  tagId?: number;
  status?: InvoiceStatus;
  dateFrom?: string;
  dateTo?: string;
  page: number;
  pageSize: number;
  sort?: 'issueDateDesc' | 'issueDateAsc' | 'amountDesc' | 'createdDesc';
}

export function buildPurchaseInvoiceWhere(
  ctx: AppContext,
  filters: Omit<PurchaseInvoiceFilters, 'page' | 'pageSize' | 'sort'>,
): { sql: string; params: (string | number)[] } {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filters.paymentMethod === 'unfilled') {
    where.push('i.payment_method IS NULL');
  } else if (filters.paymentMethod) {
    where.push('i.payment_method = ?');
    params.push(filters.paymentMethod);
  }
  if (filters.keyword) {
    const like = `%${escapeLike(filters.keyword)}%`;
    where.push(
      `(i.invoice_no LIKE ? ESCAPE '\\' OR i.invoice_code LIKE ? ESCAPE '\\' OR i.supplier_name LIKE ? ESCAPE '\\' OR i.note LIKE ? ESCAPE '\\')`,
    );
    params.push(like, like, like, like);
  }
  if (filters.invoiceTypeId) {
    where.push('i.invoice_type_id = ?');
    params.push(filters.invoiceTypeId);
  }
  if (filters.supplierId) {
    where.push('i.supplier_id = ?');
    params.push(filters.supplierId);
  }
  if (filters.supplierName) {
    where.push('i.supplier_name = ?');
    params.push(filters.supplierName);
  }
  if (filters.categoryId) {
    const ids = categoryDescendantIds(ctx, filters.categoryId);
    where.push(`i.category_id IN (${placeholders(ids)})`);
    params.push(...ids);
  }
  if (filters.tagId) {
    where.push(
      `EXISTS (SELECT 1 FROM tag_links tl WHERE tl.entity_type = 'purchase_invoice' AND tl.entity_id = i.id AND tl.tag_id = ?)`,
    );
    params.push(filters.tagId);
  }
  if (filters.status) {
    where.push('i.invoice_status = ?');
    params.push(filters.status);
  }
  if (filters.dateFrom) {
    where.push('i.issue_date >= ?');
    params.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    where.push('i.issue_date <= ?');
    params.push(filters.dateTo);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

function netAmountSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status IN ('normal','red') THEN ${p}amount_incl_tax_cents ELSE 0 END), 0)`;
}

function netTaxSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status IN ('normal','red') THEN ${p}tax_cents ELSE 0 END), 0)`;
}

function netCountSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status IN ('normal','red') THEN 1 ELSE 0 END), 0)`;
}

function voidCountSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status = 'void' THEN 1 ELSE 0 END), 0)`;
}

function redCountSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status = 'red' THEN 1 ELSE 0 END), 0)`;
}

export function listPurchaseInvoices(
  ctx: AppContext,
  filters: PurchaseInvoiceFilters,
  refine: DocumentFilter,
): PurchaseInvoiceListResult {
  const where = refine(buildPurchaseInvoiceWhere(ctx, filters));
  const sortMap: Record<string, string> = {
    issueDateDesc: 'i.issue_date DESC, i.id DESC',
    issueDateAsc: 'i.issue_date ASC, i.id ASC',
    amountDesc: 'ABS(i.amount_incl_tax_cents) DESC, i.id DESC',
    createdDesc: 'i.created_at DESC, i.id DESC',
  };
  const orderBy = sortMap[filters.sort ?? 'issueDateDesc'] ?? sortMap.issueDateDesc;
  const totalRow = ctx.db
    .prepare(
      `SELECT COUNT(*) AS total,
        ${netAmountSql('i')} AS amount_cents,
        ${netTaxSql('i')} AS tax_cents,
        ${netCountSql('i')} AS normal_count,
        ${voidCountSql('i')} AS void_count,
        ${redCountSql('i')} AS red_count
       FROM purchase_invoices i
       ${where.sql}`,
    )
    .get(...where.params) as {
    total: number;
    amount_cents: number;
    tax_cents: number;
    normal_count: number;
    void_count: number;
    red_count: number;
  };
  const rows = ctx.db
    .prepare(`${PURCHASE_INVOICE_SELECT} ${where.sql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(
      ...where.params,
      filters.pageSize,
      (filters.page - 1) * filters.pageSize,
    ) as unknown as PurchaseInvoiceRow[];
  const tagMap = getTagsForEntities(
    ctx,
    'purchase_invoice',
    rows.map((row) => row.id),
  );
  // 没有状态筛选时已算过全部分类，有效张数包含红冲，扣掉后就是正常张数。
  let summaryRow = {
    total: totalRow.total,
    normal_count: totalRow.normal_count - totalRow.red_count,
    red_count: totalRow.red_count,
    void_count: totalRow.void_count,
  };
  if (filters.status) {
    const summaryWhere = refine(buildPurchaseInvoiceWhere(ctx, { ...filters, status: undefined }));
    summaryRow = ctx.db
      .prepare(
        `SELECT COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN i.invoice_status = 'normal' THEN 1 ELSE 0 END), 0) AS normal_count,
        ${voidCountSql('i')} AS void_count,
        ${redCountSql('i')} AS red_count
       FROM purchase_invoices i
       ${summaryWhere.sql}`,
      )
      .get(...summaryWhere.params) as typeof summaryRow;
  }
  return {
    items: rows.map((row) => mapPurchaseInvoiceRow(row, tagMap.get(row.id) ?? [])),
    total: totalRow.total,
    page: filters.page,
    pageSize: filters.pageSize,
    summary: {
      all: summaryRow.total,
      normal: summaryRow.normal_count,
      void: summaryRow.void_count,
      red: summaryRow.red_count,
    },
    totals: {
      amountCents: totalRow.amount_cents,
      taxCents: totalRow.tax_cents,
      normalCount: totalRow.normal_count,
      voidCount: totalRow.void_count,
      redCount: totalRow.red_count,
    },
  };
}

export function getPurchaseInvoiceRow(ctx: AppContext, id: number): PurchaseInvoiceRow {
  const row = ctx.db.prepare(`${PURCHASE_INVOICE_SELECT} WHERE i.id = ?`).get(id) as unknown as
    PurchaseInvoiceRow | undefined;
  if (!row) throw new ApiError(404, 'PURCHASE_INVOICE_NOT_FOUND', '采购发票不存在');
  return row;
}

export function getPurchaseInvoiceDetail(ctx: AppContext, id: number): PurchaseInvoiceDetail {
  const row = getPurchaseInvoiceRow(ctx, id);
  const tags = getTagsForEntities(ctx, 'purchase_invoice', [id]).get(id) ?? [];
  return {
    ...mapPurchaseInvoiceRow(row, tags),
    attachments: listAttachments(ctx, 'invoice', id, 'purchase'),
  };
}

export function parsePurchaseListFilters(query: Record<string, unknown>): PurchaseInvoiceFilters {
  const { page, pageSize } = pagination(query);
  const numberOrUndefined = (value: unknown): number | undefined => {
    const num = Number(value);
    return Number.isInteger(num) && num > 0 ? num : undefined;
  };
  return {
    keyword:
      typeof query.keyword === 'string' && query.keyword.trim() ? query.keyword.trim() : undefined,
    invoiceTypeId: numberOrUndefined(query.invoiceTypeId),
    paymentMethod: readInvoiceMethod(query.paymentMethod),
    supplierId: numberOrUndefined(query.supplierId),
    supplierName:
      typeof query.supplierName === 'string' && query.supplierName.trim()
        ? query.supplierName.trim()
        : undefined,
    categoryId: numberOrUndefined(query.categoryId),
    tagId: numberOrUndefined(query.tagId),
    status: (query.status as InvoiceStatus) || undefined,
    dateFrom: normalizeDate(query.dateFrom) ?? undefined,
    dateTo: normalizeDate(query.dateTo) ?? undefined,
    page,
    pageSize,
    sort: (query.sort as PurchaseInvoiceFilters['sort']) || 'issueDateDesc',
  };
}
