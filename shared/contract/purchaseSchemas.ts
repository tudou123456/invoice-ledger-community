import { z } from 'zod';

export const supplierInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  shortName: z.string().trim().max(40).nullish(),
  taxNo: z.string().trim().max(60).nullish(),
  contact: z.string().trim().max(60).nullish(),
  agent: z.string().trim().max(60).nullish(),
  phone: z.string().trim().max(40).nullish(),
  email: z.string().trim().max(120).nullish(),
  address: z.string().trim().max(300).nullish(),
  legalPerson: z.string().trim().max(60).nullish(),
  bankName: z.string().trim().max(120).nullish(),
  bankAccount: z.string().trim().max(80).nullish(),
  zip: z.string().trim().max(20).nullish(),
  defaultItemName: z.string().trim().max(120).nullish(),
  defaultItemModel: z.string().trim().max(120).nullish(),
  categoryId: z.number().int().positive().nullish(),
  source: z.string().trim().max(40).optional(),
  externalId: z.string().trim().max(200).nullish(),
  note: z.string().max(2000).nullish(),
});

export type SupplierInput = z.infer<typeof supplierInputSchema>;

export const purchaseInvoiceInputSchema = z.object({
  invoiceNo: z.string().trim().min(1).max(60),
  invoiceCode: z.string().trim().max(60).nullish(),
  paymentMethod: z.enum(['cash', 'acceptance', 'corporate', 'other']).nullish(),
  checkCode: z.string().trim().max(60).nullish(),
  invoiceTypeId: z.number().int().positive(),
  supplierId: z.number().int().positive().nullish(),
  supplierName: z.string().trim().max(200).optional(),
  supplierTaxNo: z.string().trim().max(60).nullish(),
  categoryId: z.number().int().positive().nullish(),
  amountInclTaxCents: z.number().int().positive(),
  // 票面的不含税金额和税额（分）。给了且与价税合计加得上就原样保存，不按税率重算
  //（重算会和票面差 1–2 分）；不给则按税率算。
  amountExclTaxCents: z.number().int().min(0).optional(),
  taxCents: z.number().int().min(0).optional(),
  taxRateBp: z.number().int().min(0).max(10000),
  issueDate: z.string().min(1).max(20),
  invoiceStatus: z.enum(['normal', 'red']).optional(),
  note: z.string().max(2000).nullish(),
  tagIds: z.array(z.number().int().positive()).max(50).optional(),
  attachmentIds: z.array(z.number().int().positive()).max(30).optional(),
});

export type PurchaseInvoiceInput = z.infer<typeof purchaseInvoiceInputSchema>;

export const purchasePaymentInputSchema = z
  .object({
    supplierId: z.number().int().positive().nullish(),
    supplierName: z.string().trim().min(1).max(200).optional(),
    categoryId: z.number().int().positive().nullish(),
    amountCents: z.number().int().positive(),
    method: z.enum(['cash', 'acceptance', 'corporate', 'other']),
    kind: z.enum(['payment', 'advance']).optional(),
    paidAt: z.string().min(1).max(20),
    note: z.string().max(1000).nullish(),
    attachmentId: z.number().int().positive().nullish(),
    billNo: z.string().trim().max(60).nullish(),
    billType: z.string().trim().max(20).nullish(),
    billIssueDate: z.string().max(20).nullish(),
    billDueDate: z.string().max(20).nullish(),
    billDrawer: z.string().trim().max(200).nullish(),
    billPayee: z.string().trim().max(200).nullish(),
  })
  .refine((value) => Boolean(value.supplierId || value.supplierName), {
    message: '请选择或填写供应商名称',
    path: ['supplierName'],
  });

export type PurchasePaymentInput = z.infer<typeof purchasePaymentInputSchema>;
