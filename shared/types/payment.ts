import type { EntityType, PaymentKind, PaymentMethod } from './common.js';

export interface Attachment {
  id: number;
  entityType: EntityType;
  entityId: number;
  originalName: string;
  mime: string | null;
  size: number;
  createdAt: string;
  previewable: boolean;
}

export interface PaymentRecord {
  categoryId: number | null;
  categoryName: string | null;
  id: number;
  customerId: number | null;
  customerName: string;
  amountCents: number;
  method: PaymentMethod;
  kind: PaymentKind;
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

export interface PaymentListResult {
  items: PaymentRecord[];
  total: number;
  page: number;
  pageSize: number;
  totals: { amountCents: number; count: number };
}
