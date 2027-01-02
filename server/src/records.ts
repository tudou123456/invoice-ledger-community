import { z } from 'zod';
import {
  invoiceInputSchema,
  paymentInputSchema,
  customerInputSchema,
} from '../../shared/contract/schemas.js';
import {
  purchaseInvoiceInputSchema,
  purchasePaymentInputSchema,
  supplierInputSchema,
} from '../../shared/contract/purchaseSchemas.js';
import { type AppContext } from './db/index.js';
import { ApiError, pagination } from './lib/http.js';
import { isValidDate } from './lib/dates.js';
import { documentFilter } from './documentFiles.js';
import { ensureCategoriesExist } from './services/categories.js';
import * as c from './services/customers.js';
import * as s from './purchase/services/suppliers.js';
import * as i from './modules/invoices/service.js';
import * as iq from './modules/invoices/query.js';
import * as pi from './purchase/modules/invoices/service.js';
import * as pq from './purchase/modules/invoices/query.js';
import * as p from './modules/payments/service.js';
import * as pp from './purchase/modules/payments/service.js';

export const resources = [
  'customers',
  'suppliers',
  'invoices',
  'purchase-invoices',
  'payments',
  'purchase-payments',
] as const;
export type Resource = (typeof resources)[number];
export const isPurchase = (key: Resource) => key.startsWith('purchase-') || key === 'suppliers';
export const isParty = (key: Resource) => key === 'customers' || key === 'suppliers';
const name = z.string().trim().min(1).max(200);
const date = z.string().refine(isValidDate, '请填写正确日期');
const amount = z.number().int().positive().max(9999999999999);
const note = z.string().max(1000).nullish();
const categoryId = z.number().int().positive().safe().nullish();
const common = { party: name, note, categoryId };
const party = z
  .object({
    name,
    categoryId,
    taxNo: z.string().max(60).nullish(),
    phone: z.string().max(40).nullish(),
    contact: z.string().max(60).nullish(),
    note,
  })
  .strict();
const invoice = z
  .object({
    ...common,
    invoiceNo: z.string().trim().min(1).max(60),
    tagIds: z.array(z.number().int().positive().safe()).max(50).optional(),
    invoiceCode: z.string().trim().max(60).nullish(),
    issueDate: date,
    invoiceTypeId: z.number().int().min(1).max(3).default(1),
    amountInclTaxCents: amount,
    invoiceStatus: z.enum(['normal', 'red']).default('normal'),
    taxRateBp: z.number().int().min(0).max(10000),
  })
  .strict();
const payment = z
  .object({
    ...common,
    paidAt: date,
    amountCents: amount,
    method: z.enum(['corporate', 'cash', 'acceptance', 'other']),
  })
  .strict();
export function parseInput(key: Resource, body: unknown) {
  return (isParty(key) ? party : key.endsWith('invoices') ? invoice : payment).parse(body);
}
const cents = z
  .string()
  .regex(/^\d{1,13}$/)
  .transform(Number)
  .optional();

function prepareList(ctx: AppContext, key: Resource, query: Record<string, unknown>) {
  const filters = {
    ...pagination(query),
    ...(!isParty(key) && query[isPurchase(key) ? 'supplierId' : 'customerId'] != null
      ? {
          [isPurchase(key) ? 'supplierId' : 'customerId']: z.coerce
            .number()
            .int()
            .positive()
            .safe()
            .parse(query[isPurchase(key) ? 'supplierId' : 'customerId']),
        }
      : {}),
    ...z
      .object({
        keyword: z.string().trim().max(200).optional(),
        categoryId: z.coerce.number().int().nonnegative().safe().optional(),
        tagId: z.coerce.number().int().positive().safe().optional(),
        invoiceTypeId: z.coerce.number().int().positive().safe().optional(),
        dateFrom: date.optional(),
        dateTo: date.optional(),
        status: z.enum(['red', 'normal', 'void']).optional(),
        method: payment.shape.method.optional(),
        minCents: cents,
        maxCents: cents,
        original: z.enum(['pending', 'missing', 'unavailable', 'ready']).optional(),
      })
      .parse(query),
  };
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo)
    throw new ApiError(400, 'DATES', '请检查起止日期');
  if (filters.minCents != null && filters.maxCents != null && filters.minCents > filters.maxCents)
    throw new ApiError(400, 'RANGE', '最低金额不能高于最高金额');
  const refine = documentFilter(ctx, key, filters);
  return (page = filters.page, pageSize = filters.pageSize) => {
    const input = { ...filters, page, pageSize, offset: (page - 1) * pageSize };
    switch (key) {
      case 'customers':
        return c.listCustomers(ctx, input);
      case 'suppliers':
        return s.listSuppliers(ctx, input);
      case 'invoices':
        return iq.listInvoices(ctx, iq.parseListFilters(input), refine);
      case 'purchase-invoices':
        return pq.listPurchaseInvoices(ctx, pq.parsePurchaseListFilters(input), refine);
      case 'payments':
        return p.listPayments(ctx, p.parsePaymentFilters(input), refine);
      case 'purchase-payments':
        return pp.listPurchasePayments(ctx, pp.parsePurchasePaymentFilters(input), refine);
    }
  };
}

export function list(ctx: AppContext, key: Resource, query: Record<string, unknown>) {
  return prepareList(ctx, key, query)();
}

// Read all pages with the same file checks and filters as the screen.
export function* exportRows(
  ctx: AppContext,
  key: Resource,
  query: Record<string, unknown>,
  limit: number,
) {
  const read = prepareList(ctx, key, query);
  for (let page = 1; ; page++) {
    const { items, total } = read(page, 200);
    if (total > limit) throw new ApiError(400, 'LIMIT', `请筛选至 ${limit} 条以内再导出`);
    yield* items;
    if (page * 200 >= total) break;
  }
}
export function detail(ctx: AppContext, key: Resource, id: number) {
  const f = {
    customers: c.getCustomer,
    suppliers: s.getSupplier,
    invoices: iq.getInvoiceDetail,
    'purchase-invoices': pq.getPurchaseInvoiceDetail,
    payments: p.getPayment,
    'purchase-payments': pp.getPurchasePayment,
  };
  return f[key](ctx, id);
}
export function save(ctx: AppContext, key: Resource, body: unknown, id?: number, file?: number) {
  const parsed = parseInput(key, body);
  if (parsed.categoryId) ensureCategoriesExist(ctx, [parsed.categoryId]);
  if ('tagIds' in parsed && parsed.tagIds?.length) {
    const ids = [...new Set(parsed.tagIds)];
    const count = ctx.db
      .prepare('SELECT COUNT(*) AS n FROM tags WHERE id IN (SELECT value FROM json_each(?))')
      .get(JSON.stringify(ids));
    if (count?.n !== ids.length) throw new ApiError(400, 'TAG', '所选标签已不存在，请重新选择');
  }
  if (key === 'customers') {
    const input = customerInputSchema.parse(parsed);
    return id ? c.updateCustomer(ctx, id, input) : c.createCustomer(ctx, input);
  }
  if (key === 'suppliers') {
    const input = supplierInputSchema.parse(parsed);
    return id ? s.updateSupplier(ctx, id, input) : s.createSupplier(ctx, input);
  }
  if (key === 'invoices' || key === 'purchase-invoices') {
    const { party, ...rest } = parsed as z.infer<typeof invoice>;
    const values = { ...rest, attachmentIds: file ? [file] : undefined };
    if (key === 'invoices') {
      const input = invoiceInputSchema.parse({ ...values, customerName: party });
      return id ? i.updateInvoice(ctx, id, input) : i.createInvoice(ctx, input);
    }
    const input = purchaseInvoiceInputSchema.parse({ ...values, supplierName: party });
    return id ? pi.updatePurchaseInvoice(ctx, id, input) : pi.createPurchaseInvoice(ctx, input);
  }
  const { party: unit, ...rest } = parsed as z.infer<typeof payment>;
  const values = { ...rest, attachmentId: file };
  if (key === 'payments') {
    const input = paymentInputSchema.parse({ ...values, customerName: unit });
    return id ? p.updatePayment(ctx, id, input) : p.createPayment(ctx, input);
  }
  const input = purchasePaymentInputSchema.parse({
    ...values,
    supplierId: null,
    supplierName: unit,
  });
  return id ? pp.updatePurchasePayment(ctx, id, input) : pp.createPurchasePayment(ctx, input);
}

export function remove(ctx: AppContext, key: Resource, id: number) {
  const f = {
    customers: c.deleteCustomer,
    suppliers: s.deleteSupplier,
    invoices: i.voidInvoice,
    'purchase-invoices': pi.voidPurchaseInvoice,
    payments: p.deletePayment,
    'purchase-payments': pp.deletePurchasePayment,
  };
  return f[key](ctx, id);
}
export function audit(ctx: AppContext, userId: number, action: string, id: number) {
  ctx.db
    .prepare('INSERT INTO audit(user_id,action,record_id,created_at) VALUES(?,?,?,?)')
    .run(userId, action, id, ctx.now().toISOString());
}
