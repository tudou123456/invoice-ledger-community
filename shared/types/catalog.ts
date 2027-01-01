export interface InvoiceType {
  id: number;
  code: string;
  name: string;
  groupName: string;
  defaultRateBp: number;
  sort: number;
  usageCount?: number;
}

export interface Category {
  id: number;
  name: string;
  parentId: number | null;
  color: string | null;
  sort: number;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  usageCount?: number;
  children?: Category[];
}

export interface Tag {
  id: number;
  name: string;
  color: string | null;
  createdAt: string;
  usageCount?: number;
}
