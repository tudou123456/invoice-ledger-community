import type { InvoiceStatus, PaymentMethod } from './common.js';
import type { Tag } from './catalog.js';
import type { Attachment } from './payment.js';

export type PurchasePaymentKind = 'payment' | 'advance';

export interface PurchaseInvoiceRecord {
  id: number;
  invoiceNo: string;
  invoiceCode: string | null;
  paymentMethod: PaymentMethod | null;
  checkCode: string | null;
  invoiceTypeId: number;
  invoiceTypeName: string;
  invoiceTypeCode: string;
  supplierId: number | null;
  supplierName: string;
  supplierTaxNo: string | null;
  categoryId: number | null;
  categoryName: string | null;
  amountInclTaxCents: number;
  amountExclTaxCents: number;
  taxRateBp: number;
  taxCents: number;
  issueDate: string;
  invoiceStatus: InvoiceStatus;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  tags: Tag[];
  attachmentCount: number;
}

export interface PurchaseInvoiceDetail extends PurchaseInvoiceRecord {
  attachments: Attachment[];
}

export interface PurchaseInvoiceListResult {
  items: PurchaseInvoiceRecord[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    all: number;
    normal: number;
    void: number;
    red: number;
  };
  totals: {
    amountCents: number;
    taxCents: number;
    normalCount: number;
    voidCount: number;
    redCount: number;
  };
}

export interface PurchasePaymentRecord {
  categoryId: number | null;
  categoryName: string | null;
  id: number;
  supplierId: number | null;
  supplierName: string;
  amountCents: number;
  method: PaymentMethod;
  kind: PurchasePaymentKind;
  paidAt: string;
  note: string | null;
  attachment: Attachment | null;
  billNo: string | null;
  billType: string | null;
  billIssueDate: string | null;
  billDueDate: string | null;
  billDrawer: string | null;
  billPayee: string | null;
  createdAt: string;
}

export interface PurchasePaymentListResult {
  items: PurchasePaymentRecord[];
  total: number;
  page: number;
  pageSize: number;
  totals: { amountCents: number; count: number };
}
