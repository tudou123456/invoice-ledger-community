export * from './types/common.js';
export * from './types/catalog.js';
export * from './types/invoice.js';
export * from './types/payment.js';
export * from './types/purchase.js';
export * from './types/accounting.js';
import type { CustomerInput } from './contract/schemas.js';
import type { BasicStats } from '../server/src/services/basicStats.js';
type Party = Required<CustomerInput> &
  Partial<BasicStats> & {
    id: number;
    categoryName: string | null;
    createdAt: string;
    updatedAt: string;
  };
export type Customer = Party;
export type Supplier = Party;
