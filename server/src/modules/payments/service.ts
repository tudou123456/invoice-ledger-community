import type {
  Attachment,
  PaymentKind,
  PaymentListResult,
  PaymentMethod,
  PaymentRecord,
} from '../../../../shared/types.js';
import type { PaymentInput } from '../../../../shared/contract/schemas.js';
import type { AppContext } from '../../db/index.js';
import type { DocumentFilter } from '../../documentFiles.js';
import { withTransaction } from '../../db/index.js';
import { ApiError, pagination } from '../../lib/http.js';
import { normalizeDate, nowStamp } from '../../lib/dates.js';
import { escapeLike } from '../../lib/utils.js';
import {
  bindSingleAttachment,
  deleteAttachmentsForEntity,
  getAttachment,
  getAttachmentsById,
  getAttachmentRow,
} from '../../services/attachments.js';
import { resolveCustomer } from '../../services/customers.js';

interface PaymentRow {
  category_id: number | null;
  category_name: string | null;
  id: number;
  customer_id: number | null;
  customer_name: string;
  amount_cents: number;
  method: PaymentMethod;
  kind: PaymentKind;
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

function mapPayment(row: PaymentRow, attachment: Attachment | null): PaymentRecord {
  return {
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name,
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
  FROM payments p LEFT JOIN categories cat ON cat.id=p.category_id
`;

export interface PaymentFilters {
  unassignedName?: string;
  keyword?: string;
  method?: PaymentMethod;
  kind?: PaymentKind;
  dateFrom?: string;
  dateTo?: string;
  customerId?: number;
  page: number;
  pageSize: number;
}
export function buildPaymentWhere(filters: PaymentFilters): {
  sql: string;
  params: (string | number)[];
} {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filters.keyword) {
    const like = `%${escapeLike(filters.keyword)}%`;
    where.push(
      `(p.customer_name LIKE ? ESCAPE '\\' OR p.note LIKE ? ESCAPE '\\'
        OR p.bill_no LIKE ? ESCAPE '\\' OR p.bill_drawer LIKE ? ESCAPE '\\'
        OR p.bill_payee LIKE ? ESCAPE '\\')`,
    );
    params.push(like, like, like, like, like);
  }
  if (filters.unassignedName) {
    where.push('p.customer_id IS NULL AND p.customer_name = ?');
    params.push(filters.unassignedName);
  }
  if (filters.customerId) {
    where.push('p.customer_id = ?');
    params.push(filters.customerId);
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

export function parsePaymentFilters(query: Record<string, unknown>): PaymentFilters {
  const { page, pageSize } = pagination(query);
  const method = ['cash', 'acceptance', 'corporate', 'other'].includes(String(query.method))
    ? (query.method as PaymentMethod)
    : undefined;
  const kind = ['receipt', 'advance'].includes(String(query.kind))
    ? (query.kind as PaymentKind)
    : undefined;
  const customerId = Number(query.customerId);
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
    customerId: Number.isInteger(customerId) && customerId > 0 ? customerId : undefined,
    page,
    pageSize,
  };
}

export function listPayments(
  ctx: AppContext,
  filters: PaymentFilters,
  refine: DocumentFilter,
): PaymentListResult {
  const where = refine(buildPaymentWhere(filters));
  const totalRow = ctx.db
    .prepare(
      `SELECT COUNT(*) AS count, COALESCE(SUM(p.amount_cents), 0) AS amount_cents
       FROM payments p ${where.sql}`,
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

export function getPayment(ctx: AppContext, id: number): PaymentRecord {
  const row = ctx.db.prepare(`${PAYMENT_SELECT} WHERE p.id = ?`).get(id) as unknown as
    PaymentRow | undefined;
  if (!row) throw new ApiError(404, 'PAYMENT_NOT_FOUND', '收款记录不存在');
  return mapPayment(row, row.attachment_id ? getAttachment(ctx, row.attachment_id) : null);
}

function resolvePaymentTarget(
  ctx: AppContext,
  input: PaymentInput,
): { customer: ReturnType<typeof resolveCustomer> } {
  return {
    customer: resolveCustomer(
      ctx,
      { customerId: input.customerId, customerName: input.customerName },
      { createIfMissing: true },
    ),
  };
}

export function createPayment(
  ctx: AppContext,
  input: PaymentInput,
  inferBillPayee = true,
): PaymentRecord {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new ApiError(400, 'PAYMENT_AMOUNT_INVALID', '收款金额必须是大于 0 的数字');
  }
  if (!['cash', 'acceptance', 'corporate', 'other'].includes(input.method)) {
    throw new ApiError(400, 'PAYMENT_METHOD_INVALID', '收款方式不正确');
  }
  const kind = input.kind ?? 'receipt';
  if (!['receipt', 'advance'].includes(kind)) {
    throw new ApiError(400, 'PAYMENT_KIND_INVALID', '收款类型不正确');
  }
  const paidAt = normalizeDate(input.paidAt);
  if (!paidAt) {
    throw new ApiError(400, 'PAYMENT_DATE_INVALID', '收款日期格式不正确');
  }
  const billNo = input.method === 'acceptance' ? (input.billNo?.trim() ?? null) || null : null;
  const billType = billNo ? (input.billType?.trim() ?? null) || null : null;
  const billIssueDate = billNo ? normalizeDate(input.billIssueDate) : null;
  const billDueDate = billNo ? normalizeDate(input.billDueDate) : null;
  const billDrawer = billNo ? (input.billDrawer?.trim() ?? null) || null : null;
  return withTransaction(ctx, () => {
    const { customer } = resolvePaymentTarget(ctx, input);
    // 票面收款人和记账客户保持一致；接口只传客户名时不再留下空的收款人
    const billPayee = billNo
      ? input.billPayee?.trim() || (inferBillPayee ? customer.name : null)
      : null;

    let attachmentId: number | null = null;
    if (input.attachmentId) {
      const attachment = getAttachmentRow(ctx, input.attachmentId);
      if (attachment.entity_type !== 'temp') {
        throw new ApiError(
          400,
          'PAYMENT_ATTACHMENT_INVALID',
          '该附件已绑定其他单据，不能重复用作收款凭证；可留空不绑定凭证，或重新上传收款截图',
        );
      }
    }

    const result = ctx.db
      .prepare(
        `INSERT INTO payments (
          customer_id, customer_name, amount_cents, method, kind, paid_at, note,
          bill_no, bill_type, bill_issue_date, bill_due_date, bill_drawer, bill_payee,
          attachment_id, created_at, category_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        customer.id,
        customer.name,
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
      const bound = bindSingleAttachment(ctx, input.attachmentId, 'payment', paymentId);
      attachmentId = bound.id;
      ctx.db
        .prepare('UPDATE payments SET attachment_id = ? WHERE id = ?')
        .run(attachmentId, paymentId);
    }
    return getPayment(ctx, paymentId);
  });
}

export function deletePayment(ctx: AppContext, id: number): void {
  getPayment(ctx, id);
  withTransaction(ctx, () => {
    deleteAttachmentsForEntity(ctx, 'payment', id);
    ctx.db.prepare('DELETE FROM payments WHERE id = ?').run(id);
  });
}

export function updatePayment(ctx: AppContext, id: number, input: PaymentInput): PaymentRecord {
  const current = getPayment(ctx, id);
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new ApiError(400, 'PAYMENT_AMOUNT_INVALID', '收款金额必须是大于 0 的数字');
  }
  if (!['cash', 'acceptance', 'corporate', 'other'].includes(input.method)) {
    throw new ApiError(400, 'PAYMENT_METHOD_INVALID', '收款方式不正确');
  }
  const kind = input.kind ?? current.kind;
  if (!['receipt', 'advance'].includes(kind)) {
    throw new ApiError(400, 'PAYMENT_KIND_INVALID', '收款类型不正确');
  }
  const paidAt = normalizeDate(input.paidAt);
  if (!paidAt) {
    throw new ApiError(400, 'PAYMENT_DATE_INVALID', '收款日期格式不正确');
  }
  const billNo = input.method === 'acceptance' ? (input.billNo?.trim() ?? null) || null : null;
  const billType = billNo ? (input.billType?.trim() ?? null) || null : null;
  const billIssueDate = billNo ? normalizeDate(input.billIssueDate) : null;
  const billDueDate = billNo ? normalizeDate(input.billDueDate) : null;
  const billDrawer = billNo ? (input.billDrawer?.trim() ?? null) || null : null;
  return withTransaction(ctx, () => {
    const { customer } = resolvePaymentTarget(ctx, input);
    const billPayee = billNo
      ? input.billPayee?.trim() ||
        (current.billNo === billNo && !current.billPayee ? null : customer.name)
      : null;

    let attachmentId = current.attachment?.id ?? null;
    if (input.attachmentId && input.attachmentId !== attachmentId) {
      const attachment = getAttachmentRow(ctx, input.attachmentId);
      if (attachment.entity_type !== 'temp') {
        throw new ApiError(
          400,
          'PAYMENT_ATTACHMENT_INVALID',
          '该附件已绑定其他单据，不能重复用作收款凭证；可留空不绑定凭证，或重新上传收款截图',
        );
      }
      const bound = bindSingleAttachment(ctx, input.attachmentId, 'payment', id);
      attachmentId = bound.id;
    }

    ctx.db
      .prepare(
        `UPDATE payments SET
          customer_id = ?, customer_name = ?, amount_cents = ?, method = ?, kind = ?, paid_at = ?,
          note = ?, bill_no = ?, bill_type = ?, bill_issue_date = ?, bill_due_date = ?,
          bill_drawer = ?, bill_payee = ?, attachment_id = ?, category_id = ?
         WHERE id = ?`,
      )
      .run(
        customer.id,
        customer.name,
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
    return getPayment(ctx, id);
  });
}
