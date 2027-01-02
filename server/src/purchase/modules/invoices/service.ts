import type { PurchaseInvoiceDetail } from '../../../../../shared/types.js';
import type { PurchaseInvoiceInput } from '../../../../../shared/contract/purchaseSchemas.js';
import type { AppContext } from '../../../db/index.js';
import { withTransaction } from '../../../db/index.js';
import { ApiError } from '../../../lib/http.js';
import { normalizeDate, nowStamp } from '../../../lib/dates.js';
import { intakeAmounts } from '../../../lib/invoiceIntake.js';
import { bindAttachments, deleteAttachmentsForEntity } from '../../../services/attachments.js';
import { ensureCategoriesExist } from '../../../services/categories.js';
import { getInvoiceType } from '../../../services/invoiceTypes.js';
import { setEntityTags } from '../../../services/tags.js';
import { resolveSupplier } from '../../services/suppliers.js';
import { getPurchaseInvoiceDetail, getPurchaseInvoiceRow } from './query.js';
import { retainedAmounts } from '../../../modules/invoices/edit.js';

function findDuplicateInvoice(
  ctx: AppContext,
  invoiceNo: string,
  invoiceCode: string | null,
  excludeId?: number,
): { id: number } | undefined {
  if (invoiceCode) {
    return ctx.db
      .prepare(
        'SELECT id FROM purchase_invoices WHERE invoice_no = ? AND invoice_code = ? AND id <> ?',
      )
      .get(invoiceNo, invoiceCode, excludeId ?? 0) as { id: number } | undefined;
  }
  return ctx.db
    .prepare(
      "SELECT id FROM purchase_invoices WHERE invoice_no = ? AND (invoice_code IS NULL OR invoice_code = '') AND id <> ?",
    )
    .get(invoiceNo, excludeId ?? 0) as { id: number } | undefined;
}

interface NormalizedInput {
  supplierId: number | null;
  supplierName: string;
  supplierTaxNo: string | null;
  categoryId: number | null;
  amounts: { inclCents: number; exclCents: number; taxCents: number };
  invoiceStatus: 'normal' | 'red';
}

function normalizeInput(
  ctx: AppContext,
  input: PurchaseInvoiceInput,
  currentId?: number,
  currentStatus?: 'normal' | 'red',
): NormalizedInput {
  const invoiceNo = input.invoiceNo.trim();
  if (!invoiceNo) throw new ApiError(400, 'INVOICE_NO_REQUIRED', '发票号码不能为空');
  getInvoiceType(ctx, input.invoiceTypeId);
  const issueDate = normalizeDate(input.issueDate);
  if (!issueDate) throw new ApiError(400, 'INVALID_ISSUE_DATE', '开票日期格式不正确');
  if (!Number.isInteger(input.taxRateBp) || input.taxRateBp < 0) {
    throw new ApiError(400, 'INVALID_TAX_RATE', '税率不正确');
  }
  // 编辑时没传状态就保留原状态，避免红冲票被静默改成蓝票。
  const invoiceStatus: 'normal' | 'red' = input.invoiceStatus ?? currentStatus ?? 'normal';
  if (!Number.isInteger(input.amountInclTaxCents) || input.amountInclTaxCents <= 0) {
    throw new ApiError(400, 'INVALID_AMOUNT', '发票金额必须大于 0');
  }

  const supplier = resolveSupplier(
    ctx,
    {
      supplierId: input.supplierId ?? null,
      supplierName: input.supplierName,
      supplierTaxNo: input.supplierTaxNo,
    },
    { createIfMissing: Boolean(!input.supplierId) },
  );

  const categoryId = input.categoryId ?? null;
  if (categoryId) ensureCategoriesExist(ctx, [categoryId]);

  const positive = intakeAmounts(input, 'purchase', supplier, issueDate, invoiceStatus);
  const sign = invoiceStatus === 'red' ? -1 : 1;
  const amounts = {
    inclCents: positive.inclCents * sign,
    exclCents: positive.exclCents * sign,
    taxCents: positive.taxCents * sign,
  };

  const duplicate = findDuplicateInvoice(
    ctx,
    invoiceNo,
    input.invoiceCode?.trim() || null,
    currentId,
  );
  if (duplicate) {
    throw new ApiError(
      409,
      'DUPLICATE_INVOICE',
      '相同发票号码和发票代码已存在，不能重复登记；请修改发票号码，或对原发票做红冲',
      { duplicateId: duplicate.id },
    );
  }

  return {
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierTaxNo: supplier.taxNo,
    categoryId,
    amounts,
    invoiceStatus,
  };
}

export function createPurchaseInvoice(
  ctx: AppContext,
  input: PurchaseInvoiceInput,
): PurchaseInvoiceDetail {
  return withTransaction(ctx, () => {
    const normalized = normalizeInput(ctx, input);
    const stamp = nowStamp(ctx.now());
    const issueDate = normalizeDate(input.issueDate)!;
    const result = ctx.db
      .prepare(
        `INSERT INTO purchase_invoices (
        invoice_no, invoice_code, check_code, invoice_type_id, supplier_id, supplier_name, supplier_tax_no,
        category_id, amount_incl_tax_cents, amount_excl_tax_cents, tax_rate_bp, tax_cents,
        issue_date, invoice_status, payment_method, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.invoiceNo.trim(),
        input.invoiceCode?.trim() || null,
        input.checkCode?.trim() || null,
        input.invoiceTypeId,
        normalized.supplierId,
        normalized.supplierName,
        normalized.supplierTaxNo,
        normalized.categoryId,
        normalized.amounts.inclCents,
        normalized.amounts.exclCents,
        input.taxRateBp,
        normalized.amounts.taxCents,
        issueDate,
        normalized.invoiceStatus,
        input.paymentMethod ?? null,
        input.note ?? null,
        stamp,
        stamp,
      );
    const id = Number(result.lastInsertRowid);
    bindAttachments(ctx, input.attachmentIds, 'invoice', id, 'purchase');
    if (input.tagIds) setEntityTags(ctx, 'purchase_invoice', id, input.tagIds);
    return getPurchaseInvoiceDetail(ctx, id);
  });
}

export function updatePurchaseInvoice(
  ctx: AppContext,
  id: number,
  input: PurchaseInvoiceInput,
): PurchaseInvoiceDetail {
  return withTransaction(ctx, () => {
    const current = getPurchaseInvoiceRow(ctx, id);
    if (current.invoice_status === 'void') {
      throw new ApiError(409, 'INVOICE_VOIDED', '已作废的发票不能编辑');
    }
    const normalized = normalizeInput(ctx, input, id, current.invoice_status);
    if (input.categoryId === undefined) normalized.categoryId = current.category_id;
    const retained = retainedAmounts(input, current, normalized.invoiceStatus);
    if (retained) {
      normalized.amounts = retained;
    }
    const stamp = nowStamp(ctx.now());
    const issueDate = normalizeDate(input.issueDate)!;
    ctx.db
      .prepare(
        `UPDATE purchase_invoices SET invoice_no = ?, invoice_code = ?, check_code = ?, invoice_type_id = ?,
          supplier_id = ?, supplier_name = ?, supplier_tax_no = ?, category_id = ?,
          amount_incl_tax_cents = ?, amount_excl_tax_cents = ?, tax_rate_bp = ?, tax_cents = ?,
          issue_date = ?, invoice_status = ?,
          payment_method = ?, note = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.invoiceNo.trim(),
        input.invoiceCode?.trim() || null,
        input.checkCode?.trim() || null,
        input.invoiceTypeId,
        normalized.supplierId,
        normalized.supplierName,
        normalized.supplierTaxNo,
        normalized.categoryId,
        normalized.amounts.inclCents,
        normalized.amounts.exclCents,
        input.taxRateBp,
        normalized.amounts.taxCents,
        issueDate,
        normalized.invoiceStatus,
        input.paymentMethod === undefined ? current.payment_method : input.paymentMethod,
        input.note ?? null,
        stamp,
        id,
      );
    bindAttachments(ctx, input.attachmentIds, 'invoice', id, 'purchase');
    if (input.tagIds) setEntityTags(ctx, 'purchase_invoice', id, input.tagIds);
    return getPurchaseInvoiceDetail(ctx, id);
  });
}

export function voidPurchaseInvoice(ctx: AppContext, id: number): PurchaseInvoiceDetail {
  const row = getPurchaseInvoiceRow(ctx, id);
  if (row.invoice_status === 'void') {
    return getPurchaseInvoiceDetail(ctx, id);
  }
  ctx.db
    .prepare("UPDATE purchase_invoices SET invoice_status = 'void', updated_at = ? WHERE id = ?")
    .run(nowStamp(ctx.now()), id);
  return getPurchaseInvoiceDetail(ctx, id);
}

export function deletePurchaseInvoice(ctx: AppContext, id: number): void {
  withTransaction(ctx, () => {
    getPurchaseInvoiceRow(ctx, id);
    deleteAttachmentsForEntity(ctx, 'invoice', id, 'purchase');
    ctx.db
      .prepare('DELETE FROM tag_links WHERE entity_type = ? AND entity_id = ?')
      .run('purchase_invoice', id);
    ctx.db.prepare('DELETE FROM purchase_invoices WHERE id = ?').run(id);
  });
}
