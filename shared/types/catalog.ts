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

export type Usage = Record<string, number>;
export interface CategoryEntry extends Category {
  path: string;
  depth: number;
  counts: Usage;
}
export interface Catalog {
  categories: CategoryEntry[];
  unassigned: Usage;
  tags: (Tag & { counts: Usage })[];
  types: (Pick<InvoiceType, 'id' | 'name'> & { counts: Usage })[];
}
