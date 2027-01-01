export type BusinessSide = 'sales' | 'purchase';
export const SIDE_TERMS = {
  sales: {
    party: '客户',
    invoice: '开票',
    payment: '收款',
    invoiceAmount: '开票额',
    paymentAmount: '收款额',
    invoicePath: '/invoices',
    partyPath: '/customers',
    paymentPath: '/payments',
    registerPayment: '登记收款',
    idKey: 'customerId',
    directory: 'customers',
    prefix: '',
  },
  purchase: {
    party: '供应商',
    invoice: '收票',
    payment: '付款',
    invoiceAmount: '收票额',
    paymentAmount: '付款额',
    invoicePath: '/purchase/invoices',
    partyPath: '/purchase/suppliers',
    paymentPath: '/purchase/payments',
    registerPayment: '登记付款',
    idKey: 'supplierId',
    directory: 'suppliers',
    prefix: 'purchase-',
  },
} as const;
export const METRIC_DEFS = {
  invoiceAmount: { definition: '正常发票减红票，作废票不计入。' },
  paymentAmount: { definition: '按收付款发生日合计。' },
};
