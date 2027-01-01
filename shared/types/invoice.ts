import type { InvoiceStatus, PaymentMethod } from './common.js';
import type { Tag } from './catalog.js';
import type { Attachment } from './payment.js';

export interface InvoiceRecord {
  id: number;
  invoiceNo: string;
  invoiceCode: string | null;
  paymentMethod: PaymentMethod | null;
  checkCode: string | null;
  invoiceTypeId: number;
  invoiceTypeName: string;
  invoiceTypeCode: string;
  customerId: number | null;
  customerName: string;
  customerTaxNo: string | null;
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

export interface InvoiceDetail extends InvoiceRecord {
  attachments: Attachment[];
}

export interface InvoiceListResult {
  items: InvoiceRecord[];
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
