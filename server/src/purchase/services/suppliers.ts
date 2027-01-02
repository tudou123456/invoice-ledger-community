import type { ListResult, Supplier } from '../../../../shared/types.js';
import type { AppContext } from '../../db/index.js';
import { ApiError } from '../../lib/http.js';
import { nowStamp } from '../../lib/dates.js';
import { escapeLike, placeholders } from '../../lib/utils.js';
import { categoryDescendantIds } from '../../services/categories.js';
import {
  supplierStats as loadStats,
  type BasicStats as SupplierStats,
} from '../../services/basicStats.js';

interface SupplierRow {
  id: number;
  name: string;
  short_name: string | null;
  tax_no: string | null;
  contact: string | null;
  agent: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  legal_person: string | null;
  bank_name: string | null;
  bank_account: string | null;
  zip: string | null;
  default_item_name: string | null;
  default_item_model: string | null;
  category_id: number | null;
  category_name?: string | null;
  source: string;
  external_id: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplierInput {
  name: string;
  shortName?: string | null;
  taxNo?: string | null;
  contact?: string | null;
  agent?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  legalPerson?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  zip?: string | null;
  defaultItemName?: string | null;
  defaultItemModel?: string | null;
  categoryId?: number | null;
  source?: string;
  externalId?: string | null;
  note?: string | null;
}

function mapSupplier(row: SupplierRow, stats?: SupplierStats): Supplier {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name,
    taxNo: row.tax_no,
    contact: row.contact,
    agent: row.agent,
    phone: row.phone,
    email: row.email,
    address: row.address,
    legalPerson: row.legal_person,
    bankName: row.bank_name,
    bankAccount: row.bank_account,
    zip: row.zip,
    defaultItemName: row.default_item_name,
    defaultItemModel: row.default_item_model,
    categoryId: row.category_id,
    categoryName: row.category_name ?? null,
    source: row.source,
    externalId: row.external_id,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(stats ?? {}),
  };
}

export interface SupplierFilters {
  keyword?: string;
  categoryId?: number;
  page: number;
  pageSize: number;
}

export function listSuppliers(ctx: AppContext, filters: SupplierFilters): ListResult<Supplier> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filters.keyword) {
    const like = `%${escapeLike(filters.keyword)}%`;
    where.push(
      `(s.name LIKE ? ESCAPE '\\' OR s.tax_no LIKE ? ESCAPE '\\' OR s.contact LIKE ? ESCAPE '\\' OR s.phone LIKE ? ESCAPE '\\')`,
    );
    params.push(like, like, like, like);
  }
  if (filters.categoryId === 0) where.push('s.category_id IS NULL');
  else if (filters.categoryId) {
    const ids = categoryDescendantIds(ctx, filters.categoryId);
    where.push(`s.category_id IN (${placeholders(ids)})`);
    params.push(...ids);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const countRow = ctx.db
    .prepare(`SELECT COUNT(*) AS count FROM suppliers s ${whereSql}`)
    .get(...params) as { count: number };
  const rows = ctx.db
    .prepare(
      `SELECT s.*, cat.name AS category_name
       FROM suppliers s LEFT JOIN categories cat ON cat.id = s.category_id
       ${whereSql}
       ORDER BY s.updated_at DESC, s.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(
      ...params,
      filters.pageSize,
      (filters.page - 1) * filters.pageSize,
    ) as unknown as SupplierRow[];
  const stats = loadStats(
    ctx,
    rows.map((row) => row.id),
  );
  return {
    items: rows.map((row) => mapSupplier(row, stats.get(row.id))),
    total: countRow.count,
    page: filters.page,
    pageSize: filters.pageSize,
  };
}

export function getSupplier(ctx: AppContext, id: number): Supplier {
  const row = ctx.db
    .prepare(
      `SELECT s.*, cat.name AS category_name
       FROM suppliers s LEFT JOIN categories cat ON cat.id = s.category_id
       WHERE s.id = ?`,
    )
    .get(id) as unknown as SupplierRow | undefined;
  if (!row) throw new ApiError(404, 'SUPPLIER_NOT_FOUND', '供应商不存在');
  return mapSupplier(row, loadStats(ctx, [id]).get(id));
}

export function createSupplier(ctx: AppContext, input: SupplierInput): Supplier {
  const name = input.name.trim();
  if (!name) throw new ApiError(400, 'SUPPLIER_NAME_REQUIRED', '供应商名称不能为空');
  const existing = ctx.db.prepare('SELECT id FROM suppliers WHERE name = ?').get(name);
  if (existing) {
    throw new ApiError(409, 'SUPPLIER_NAME_EXISTS', '同名供应商已存在');
  }
  const stamp = nowStamp(ctx.now());
  const result = ctx.db
    .prepare(
      `INSERT INTO suppliers (
        name, short_name, tax_no, contact, agent, phone, email, address, legal_person,
        bank_name, bank_account, zip, default_item_name, default_item_model, category_id,
        source, external_id, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      name,
      input.shortName ?? null,
      input.taxNo ?? null,
      input.contact ?? null,
      input.agent ?? null,
      input.phone ?? null,
      input.email ?? null,
      input.address ?? null,
      input.legalPerson ?? null,
      input.bankName ?? null,
      input.bankAccount ?? null,
      input.zip ?? null,
      input.defaultItemName ?? null,
      input.defaultItemModel ?? null,
      input.categoryId ?? null,
      input.source ?? 'manual',
      input.externalId ?? null,
      input.note ?? null,
      stamp,
      stamp,
    );
  return getSupplier(ctx, Number(result.lastInsertRowid));
}

export function updateSupplier(ctx: AppContext, id: number, input: SupplierInput): Supplier {
  const current = getSupplier(ctx, id);
  const name = input.name.trim();
  if (!name) throw new ApiError(400, 'SUPPLIER_NAME_REQUIRED', '供应商名称不能为空');
  const duplicate = ctx.db
    .prepare('SELECT id FROM suppliers WHERE name = ? AND id <> ?')
    .get(name, id);
  if (duplicate) throw new ApiError(409, 'SUPPLIER_NAME_EXISTS', '同名供应商已存在');
  ctx.db
    .prepare(
      `UPDATE suppliers SET name = ?, short_name = ?, tax_no = ?, contact = ?, agent = ?,
        phone = ?, email = ?, address = ?, legal_person = ?, bank_name = ?, bank_account = ?,
        zip = ?, default_item_name = ?, default_item_model = ?, category_id = ?, source = ?,
        external_id = ?, note = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      name,
      input.shortName === undefined ? current.shortName : input.shortName,
      input.taxNo === undefined ? current.taxNo : input.taxNo,
      input.contact === undefined ? current.contact : input.contact,
      input.agent === undefined ? current.agent : input.agent,
      input.phone === undefined ? current.phone : input.phone,
      input.email === undefined ? current.email : input.email,
      input.address === undefined ? current.address : input.address,
      input.legalPerson === undefined ? current.legalPerson : input.legalPerson,
      input.bankName === undefined ? current.bankName : input.bankName,
      input.bankAccount === undefined ? current.bankAccount : input.bankAccount,
      input.zip === undefined ? current.zip : input.zip,
      input.defaultItemName === undefined ? current.defaultItemName : input.defaultItemName,
      input.defaultItemModel === undefined ? current.defaultItemModel : input.defaultItemModel,
      input.categoryId === undefined ? current.categoryId : input.categoryId,
      input.source ?? current.source,
      input.externalId === undefined ? current.externalId : input.externalId,
      input.note === undefined ? current.note : input.note,
      nowStamp(ctx.now()),
      id,
    );
  return getSupplier(ctx, id);
}

export function deleteSupplier(ctx: AppContext, id: number): void {
  getSupplier(ctx, id);
  const invoices = ctx.db
    .prepare('SELECT COUNT(*) AS count FROM purchase_invoices WHERE supplier_id = ?')
    .get(id) as { count: number };
  const payments = ctx.db
    .prepare('SELECT COUNT(*) AS count FROM purchase_payments WHERE supplier_id = ?')
    .get(id) as { count: number };
  if (invoices.count + payments.count > 0) {
    const blocking = [
      invoices.count > 0 ? `${invoices.count} 张发票` : '',
      payments.count > 0 ? `${payments.count} 笔付款` : '',
    ]
      .filter(Boolean)
      .join('、');
    throw new ApiError(
      409,
      'SUPPLIER_IN_USE',
      `该供应商还有 ${blocking}，不能删除；请先处理这些记录，或只保留档案。`,
    );
  }
  ctx.db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
}

export interface ResolveSupplierInput {
  supplierId?: number | null;
  supplierName?: string;
  supplierTaxNo?: string | null;
  source?: string;
  externalId?: string | null;
}

export function resolveSupplier(
  ctx: AppContext,
  input: ResolveSupplierInput,
  options: { createIfMissing?: boolean } = {},
): Supplier {
  if (input.supplierId) {
    return getSupplier(ctx, input.supplierId);
  }
  const name = (input.supplierName ?? '').trim();
  if (!name) {
    throw new ApiError(400, 'SUPPLIER_REQUIRED', '请选择或填写供应商名称');
  }
  const existing = ctx.db.prepare('SELECT id FROM suppliers WHERE name = ?').get(name) as
    { id: number } | undefined;
  if (existing) {
    const supplier = getSupplier(ctx, existing.id);
    if (!supplier.taxNo && input.supplierTaxNo) {
      ctx.db
        .prepare('UPDATE suppliers SET tax_no = ?, updated_at = ? WHERE id = ?')
        .run(input.supplierTaxNo, nowStamp(ctx.now()), supplier.id);
      return getSupplier(ctx, supplier.id);
    }
    return supplier;
  }
  if (options.createIfMissing === false) {
    throw new ApiError(400, 'SUPPLIER_NOT_FOUND', `供应商“${name}”不存在`);
  }
  return createSupplier(ctx, {
    name,
    taxNo: input.supplierTaxNo ?? null,
    source: input.source ?? 'manual',
    externalId: input.externalId ?? null,
  });
}
