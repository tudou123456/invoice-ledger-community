import { useQuery, QueryClient } from '@tanstack/react-query';
export class ApiRequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function query(input: object) {
  return new URLSearchParams(
    Object.entries(input)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();
}
export const changes =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('community-record-changes') : null;
export async function api<T = any>(
  url: string,
  options: { method?: string; body?: any; headers?: Record<string, string> } = {},
): Promise<T> {
  const headers: Record<string, string> = { 'X-Ledger': 'community', ...options.headers };
  let body = options.body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(url, { method: options.method, body, headers });
  const data = res.headers.get('content-type')?.includes('application/json')
    ? await res.json()
    : null;
  if (!res.ok) {
    if (res.status === 401 && !['/api/login', '/api/setup'].includes(url))
      window.dispatchEvent(new Event('session-expired'));
    throw new ApiRequestError(res.status, data?.error || '操作未完成，请重试');
  }
  if (options.method && !url.endsWith('/preview')) changes?.postMessage('refresh');
  return data;
}
export function useData<T = any>(url: string, enabled = true) {
  return useQuery({ queryKey: ['records', url], queryFn: () => api<T>(url), enabled });
}
export const invalidate = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: ['records'] });
export function requestKey() {
  if (typeof globalThis.crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
}
export interface Party {
  categoryId?: number | null;
  categoryName?: string | null;
  id: number;
  name: string;
  contact?: string;
  taxNo?: string;
  phone?: string;
  note?: string;
  invoiceCents: number;
  paidCents: number;
}
export interface LedgerRow extends Party {
  invoiceCount: number;
  paymentCount: number;
  gapCents: number;
  label: string;
  state: string;
  lastDate: string | null;
  lastInvoiceDate: string | null;
  lastPaidAt: string | null;
}
export interface LedgerData {
  total: number;
  items: LedgerRow[];
  totals: { invoiceCents: number; paidCents: number; positiveCents: number; negativeCents: number };
}
export function useLedger(side: string, filters: object, enabled = true) {
  return useData<LedgerData>('/api/ledger?' + query({ ...filters, side }), enabled);
}
export const useCustomerOptions = (keyword: string, enabled = true) =>
  useData<{ items: Party[] }>('/api/v1/customers?' + query({ keyword, pageSize: 30 }), enabled);
export const useSupplierOptions = (keyword: string, enabled = true) =>
  useData<{ items: Party[] }>('/api/v1/suppliers?' + query({ keyword, pageSize: 30 }), enabled);
type Invoice = {
  id: number;
  invoiceNo: string;
  customerName?: string;
  supplierName?: string;
  amountInclTaxCents: number;
};
export const useInvoices = (filters: object, enabled = true) =>
  useData<{ items: Invoice[] }>('/api/v1/invoices?' + query(filters), enabled);
export const usePurchaseInvoices = (filters: object, enabled = true) =>
  useData<{ items: Invoice[] }>('/api/v1/purchase-invoices?' + query(filters), enabled);
