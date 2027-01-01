export type InvoiceStatus = 'normal' | 'void' | 'red';
export type PaymentMethod = 'cash' | 'acceptance' | 'corporate' | 'other';
export type PaymentKind = 'receipt' | 'advance';
export type EntityType = 'temp' | 'invoice' | 'payment';
export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** 兼容旧命名的分页结果别名。 */
export type ListResult<T> = Paginated<T>;

export interface ItemsResult<T> {
  items: T[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export interface PaginationQuery {
  page?: number;
  pageSize?: number;
}
