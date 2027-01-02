import type {
  Attachment,
  PurchasePaymentKind,
  PurchasePaymentListResult,
  PurchasePaymentRecord,
} from '../../../../../shared/types.js';
import type { PaymentMethod } from '../../../../../shared/types.js';
import type { PurchasePaymentInput } from '../../../../../shared/contract/purchaseSchemas.js';
import type { AppContext } from '../../../db/index.js';
import type { DocumentFilter } from '../../../documentFiles.js';
import { withTransaction } from '../../../db/index.js';
import { ApiError, pagination } from '../../../lib/http.js';
import { normalizeDate, nowStamp } from '../../../lib/dates.js';
import { escapeLike } from '../../../lib/utils.js';
import {
  bindSingleAttachment,
  deleteAttachmentsForEntity,
  getAttachment,
  getAttachmentsById,
  getAttachmentRow,
} from '../../../services/attachments.js';
import { resolveSupplier } from '../../services/suppliers.js';

interface PaymentRow {
  category_id: number | null;
  category_name: string | null;
  id: number;
  supplier_id: number | null;
  supplier_name: string;
  amount_cents: number;
  method: PaymentMethod;
  kind: PurchasePaymentKind;
  paid_at: string;
  note: string | null;
  attachment_id: number | null;
  bill_no: string | null;
  bill_type: string | null;
  bill_issue_date: string | null;
  bill_due_date: string | null;
  bill_drawer: string | null;
  bill_payee: string | null;
  created_at: string;
}

function mapPayment(row: PaymentRow, attachment: Attachment | null): PurchasePaymentRecord {
  return {
    id: row.id,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    amountCents: row.amount_cents,
    method: row.method,
    kind: row.kind,
    paidAt: row.paid_at,
    categoryId: row.category_id,
    categoryName: row.category_name,
    note: row.note,
    attachment,
    billNo: row.bill_no,
    billType: row.bill_type,
    billIssueDate: row.bill_issue_date,
    billDueDate: row.bill_due_date,
    billDrawer: row.bill_drawer,
    billPayee: row.bill_payee,
    createdAt: row.created_at,
  };
}

const PAYMENT_SELECT = `
  SELECT p.*, cat.name AS category_name
  FROM purchase_payments p LEFT JOIN categories cat ON cat.id=p.category_id
`;

export interface PurchasePaymentFilters {
  unassignedName?: string;
  keyword?: string;
  method?: PaymentMethod;
  kind?: PurchasePaymentKind;
  dateFrom?: string;
  dateTo?: string;
  supplierId?: number;
  page: number;
  pageSize: number;
}

export function buildWhere(filters: PurchasePaymentFilters): {
  sql: string;
  params: (string | number)[];
} {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filters.keyword) {
    const like = `%${escapeLike(filters.keyword)}%`;
    where.push(
      `(p.supplier_name LIKE ? ESCAPE '\\' OR p.note LIKE ? ESCAPE '\\'
        OR p.bill_no LIKE ? ESCAPE '\\' OR p.bill_drawer LIKE ? ESCAPE '\\'
        OR p.bill_payee LIKE ? ESCAPE '\\')`,
    );
    params.push(like, like, like, like, like);
  }
  if (filters.unassignedName) {
    where.push('p.supplier_id IS NULL AND p.supplier_name = ?');
    params.push(filters.unassignedName);
  }
  if (filters.supplierId) {
    where.push('p.supplier_id = ?');
    params.push(filters.supplierId);
  }
  if (filters.method) {
    where.push('p.method = ?');
    params.push(filters.method);
  }
  if (filters.kind) {
    where.push('p.kind = ?');
    params.push(filters.kind);
  }
  if (filters.dateFrom) {
    where.push('p.paid_at >= ?');
    params.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    where.push('p.paid_at <= ?');
    params.push(filters.dateTo);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export function parsePurchasePaymentFilters(
  query: Record<string, unknown>,
): PurchasePaymentFilters {
  const { page, pageSize } = pagination(query);
  const method = ['cash', 'acceptance', 'corporate', 'other'].includes(String(query.method))
    ? (query.method as PaymentMethod)
    : undefined;
  const kind = ['payment', 'advance'].includes(String(query.kind))
    ? (query.kind as PurchasePaymentKind)
    : undefined;
  const supplierId = Number(query.supplierId);
  return {
    keyword:
      typeof query.keyword === 'string' && query.keyword.trim() ? query.keyword.trim() : undefined,
    method,
    kind,
    dateFrom: normalizeDate(query.dateFrom) ?? undefined,
    dateTo: normalizeDate(query.dateTo) ?? undefined,
    unassignedName:
      typeof query.unassignedName === 'string'
        ? query.unassignedName.trim() || undefined
        : undefined,
    supplierId: Number.isInteger(supplierId) && supplierId > 0 ? supplierId : undefined,
    page,
    pageSize,
  };
}

export function listPurchasePayments(
  ctx: AppContext,
  filters: PurchasePaymentFilters,
  refine: DocumentFilter,
): PurchasePaymentListResult {
  const where = refine(buildWhere(filters));
  const totalRow = ctx.db
    .prepare(
      `SELECT COUNT(*) AS count, COALESCE(SUM(p.amount_cents), 0) AS amount_cents
       FROM purchase_payments p ${where.sql}`,
    )
    .get(...where.params) as { count: number; amount_cents: number };
  const rows = ctx.db
    .prepare(
      `${PAYMENT_SELECT} ${where.sql}
       ORDER BY p.paid_at DESC, p.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(
      ...where.params,
      filters.pageSize,
      (filters.page - 1) * filters.pageSize,
    ) as unknown as PaymentRow[];
  const files = getAttachmentsById(
    ctx,
    rows.map((row) => row.attachment_id),
  );
  return {
    items: rows.map((row) =>
      mapPayment(row, row.attachment_id ? (files.get(row.attachment_id) ?? null) : null),
    ),
    total: totalRow.count,
    page: filters.page,
    pageSize: filters.pageSize,
    totals: { amountCents: totalRow.amount_cents, count: totalRow.count },
  };
}

export function getPurchasePayment(ctx: AppContext, id: number): PurchasePaymentRecord {
  const row = ctx.db.prepare(`${PAYMENT_SELECT} WHERE p.id = ?`).get(id) as unknown as
    PaymentRow | undefined;
  if (!row) throw new ApiError(404, 'PURCHASE_PAYMENT_NOT_FOUND', '付款记录不存在');
  return mapPayment(row, row.attachment_id ? getAttachment(ctx, row.attachment_id) : null);
}

function resolvePurchasePaymentSupplier(
  ctx: AppContext,
  input: PurchasePaymentInput,
): { supplier: ReturnType<typeof resolveSupplier> } {
  return {
    supplier: resolveSupplier(
      ctx,
      { supplierId: input.supplierId, supplierName: input.supplierName },
      { createIfMissing: true },
    ),
  };
}

export function createPurchasePayment(
  ctx: AppContext,
  input: PurchasePaymentInput,
  inferBillPayee = true,
): PurchasePaymentRecord {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new ApiError(400, 'PAYMENT_AMOUNT_INVALID', '付款金额必须是大于 0 的数字');
  }
  if (!['cash', 'acceptance', 'corporate', 'other'].includes(input.method)) {
    throw new ApiError(400, 'PAYMENT_METHOD_INVALID', '付款方式不正确');
  }
  const kind = input.kind ?? 'payment';
  if (!['payment', 'advance'].includes(kind)) {
    throw new ApiError(400, 'PAYMENT_KIND_INVALID', '付款类型不正确');
  }
  const paidAt = normalizeDate(input.paidAt);
  if (!paidAt) {
    throw new ApiError(400, 'PAYMENT_DATE_INVALID', '付款日期格式不正确');
  }
  const billNo = input.method === 'acceptance' ? (input.billNo?.trim() ?? null) || null : null;
  const billType = billNo ? (input.billType?.trim() ?? null) || null : null;
  const billIssueDate = billNo ? normalizeDate(input.billIssueDate) : null;
  const billDueDate = billNo ? normalizeDate(input.billDueDate) : null;
  const billDrawer = billNo ? (input.billDrawer?.trim() ?? null) || null : null;
  return withTransaction(ctx, () => {
    const { supplier } = resolvePurchasePaymentSupplier(ctx, input);
    // 出账时票面收款人就是供应商；接口只传供应商名时不再留下空的收款人
    const billPayee = billNo
      ? input.billPayee?.trim() || (inferBillPayee ? supplier.name : null)
      : null;

    let attachmentId: number | null = null;
    if (input.attachmentId) {
      const attachment = getAttachmentRow(ctx, input.attachmentId);
      if (attachment.entity_type !== 'temp') {
        throw new ApiError(
          400,
          'PAYMENT_ATTACHMENT_INVALID',
          '该附件已绑定其他单据，不能重复用作付款凭证；可留空不绑定凭证，或重新上传付款截图',
        );
      }
    }

    const result = ctx.db
      .prepare(
        `INSERT INTO purchase_payments (
          supplier_id, supplier_name, amount_cents, method, kind, paid_at, note,
          bill_no, bill_type, bill_issue_date, bill_due_date, bill_drawer, bill_payee,
          attachment_id, created_at, category_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        supplier.id,
        supplier.name,
        input.amountCents,
        input.method,
        kind,
        paidAt,
        input.note ?? null,
        billNo,
        billType,
        billIssueDate,
        billDueDate,
        billDrawer,
        billPayee,
        nowStamp(ctx.now()),
        input.categoryId ?? null,
      );
    const paymentId = Number(result.lastInsertRowid);
    if (input.attachmentId) {
      const bound = bindSingleAttachment(ctx, input.attachmentId, 'payment', paymentId, 'purchase');
      attachmentId = bound.id;
      ctx.db
        .prepare('UPDATE purchase_payments SET attachment_id = ? WHERE id = ?')
        .run(attachmentId, paymentId);
    }
    return getPurchasePayment(ctx, paymentId);
  });
}

export function updatePurchasePayment(
  ctx: AppContext,
  id: number,
  input: PurchasePaymentInput,
): PurchasePaymentRecord {
  const current = getPurchasePayment(ctx, id);
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new ApiError(400, 'PAYMENT_AMOUNT_INVALID', '付款金额必须是大于 0 的数字');
  }
  if (!['cash', 'acceptance', 'corporate', 'other'].includes(input.method)) {
    throw new ApiError(400, 'PAYMENT_METHOD_INVALID', '付款方式不正确');
  }
  const kind = input.kind ?? current.kind;
  if (!['payment', 'advance'].includes(kind)) {
    throw new ApiError(400, 'PAYMENT_KIND_INVALID', '付款类型不正确');
  }
  const paidAt = normalizeDate(input.paidAt);
  if (!paidAt) {
    throw new ApiError(400, 'PAYMENT_DATE_INVALID', '付款日期格式不正确');
  }
  const billNo = input.method === 'acceptance' ? (input.billNo?.trim() ?? null) || null : null;
  const billType = billNo ? (input.billType?.trim() ?? null) || null : null;
  const billIssueDate = billNo ? normalizeDate(input.billIssueDate) : null;
  const billDueDate = billNo ? normalizeDate(input.billDueDate) : null;
  const billDrawer = billNo ? (input.billDrawer?.trim() ?? null) || null : null;
  // 显式传 null 且带名称表示改按名称重新定位供应商。
  // 用 ?? 会把 null 换回原供应商 ID，resolveSupplier 又优先认 ID，结果永远改不动。
  const keepSupplier =
    input.supplierId === undefined || (input.supplierId === null && !input.supplierName?.trim());
  const merged: PurchasePaymentInput = {
    supplierId: keepSupplier ? current.supplierId : input.supplierId,
    supplierName: input.supplierName ?? current.supplierName,
    amountCents: input.amountCents,
    method: input.method,
    kind,
    paidAt,
    note: input.note ?? null,
    attachmentId: input.attachmentId ?? null,
    billNo,
    billType,
    billIssueDate,
    billDueDate,
    billDrawer,
    billPayee: input.billPayee ?? null,
  };
  return withTransaction(ctx, () => {
    const { supplier } = resolvePurchasePaymentSupplier(ctx, merged);
    const billPayee = billNo
      ? input.billPayee?.trim() ||
        (current.billNo === billNo && !current.billPayee ? null : supplier.name)
      : null;

    let attachmentId = current.attachment?.id ?? null;
    if (input.attachmentId && input.attachmentId !== attachmentId) {
      const attachment = getAttachmentRow(ctx, input.attachmentId);
      if (attachment.entity_type !== 'temp') {
        throw new ApiError(
          400,
          'PAYMENT_ATTACHMENT_INVALID',
          '该附件已绑定其他单据，不能重复用作付款凭证；可留空不绑定凭证，或重新上传付款截图',
        );
      }
      const bound = bindSingleAttachment(ctx, input.attachmentId, 'payment', id, 'purchase');
      attachmentId = bound.id;
    }

    ctx.db
      .prepare(
        `UPDATE purchase_payments SET
          supplier_id = ?, supplier_name = ?, amount_cents = ?, method = ?, kind = ?, paid_at = ?,
          note = ?, bill_no = ?, bill_type = ?, bill_issue_date = ?, bill_due_date = ?,
          bill_drawer = ?, bill_payee = ?, attachment_id = ?, category_id = ?
         WHERE id = ?`,
      )
      .run(
        supplier.id,
        supplier.name,
        input.amountCents,
        input.method,
        kind,
        paidAt,
        input.note ?? null,
        billNo,
        billType,
        billIssueDate,
        billDueDate,
        billDrawer,
        billPayee,
        attachmentId,
        input.categoryId === undefined ? current.categoryId : input.categoryId,
        id,
      );
    return getPurchasePayment(ctx, id);
  });
}

export function deletePurchasePayment(ctx: AppContext, id: number): void {
  getPurchasePayment(ctx, id);
  withTransaction(ctx, () => {
    deleteAttachmentsForEntity(ctx, 'payment', id, 'purchase');
    ctx.db.prepare('DELETE FROM purchase_payments WHERE id = ?').run(id);
  });
}
