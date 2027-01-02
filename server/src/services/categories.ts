import type { Category } from '../../../shared/types.js';

import type { AppContext } from '../db/index.js';

import { ApiError } from '../lib/http.js';

import { nowStamp } from '../lib/dates.js';

import { placeholders } from '../lib/utils.js';

interface CategoryRow {
  id: number;
  name: string;
  parent_id: number | null;
  color: string | null;
  sort: number;
  note: string | null;
  created_at: string;
  updated_at: string;
  usage_count?: number;
}

export interface CategoryInput {
  name: string;
  parentId?: number | null;
  color?: string | null;
  sort?: number;
  note?: string | null;
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    color: row.color,
    sort: row.sort,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.usage_count === undefined ? {} : { usageCount: row.usage_count }),
  };
}

export function getCategory(ctx: AppContext, id: number): Category {
  const row = ctx.db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as unknown as
    CategoryRow | undefined;
  if (!row) throw new ApiError(404, 'CATEGORY_NOT_FOUND', '分类不存在');
  return mapCategory(row);
}

function assertUniqueName(
  ctx: AppContext,
  name: string,
  parentId: number | null,
  excludeId?: number,
): void {
  const row = parentId
    ? ctx.db
        .prepare('SELECT id FROM categories WHERE parent_id = ? AND name = ? AND id <> ?')
        .get(parentId, name, excludeId ?? 0)
    : ctx.db
        .prepare('SELECT id FROM categories WHERE parent_id IS NULL AND name = ? AND id <> ?')
        .get(name, excludeId ?? 0);
  if (row) throw new ApiError(409, 'CATEGORY_NAME_EXISTS', '同级下已存在同名分类');
}

export function createCategory(ctx: AppContext, input: CategoryInput): Category {
  const name = input.name.trim();
  if (!name) throw new ApiError(400, 'CATEGORY_NAME_REQUIRED', '分类名称不能为空');
  const parentId = input.parentId ?? null;
  if (parentId !== null) getCategory(ctx, parentId);
  assertUniqueName(ctx, name, parentId);
  const stamp = nowStamp(ctx.now());
  const result = ctx.db
    .prepare(
      `INSERT INTO categories (name, parent_id, color, sort, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(name, parentId, input.color ?? null, input.sort ?? 0, input.note ?? null, stamp, stamp);
  return getCategory(ctx, Number(result.lastInsertRowid));
}

export function categoryDescendantIds(ctx: AppContext, id: number): number[] {
  const rows = ctx.db
    .prepare(
      `WITH RECURSIVE sub(id) AS (
        SELECT id FROM categories WHERE id = ?
        UNION ALL
        SELECT c.id FROM categories c JOIN sub s ON c.parent_id = s.id
      ) SELECT id FROM sub`,
    )
    .all(id) as unknown as { id: number }[];
  return rows.map((row) => row.id);
}

export function updateCategory(ctx: AppContext, id: number, input: CategoryInput): Category {
  const current = getCategory(ctx, id);
  const name = input.name.trim();
  if (!name) throw new ApiError(400, 'CATEGORY_NAME_REQUIRED', '分类名称不能为空');
  const parentId = input.parentId === undefined ? current.parentId : input.parentId;
  if (parentId === id) {
    throw new ApiError(400, 'CATEGORY_CYCLE', '分类不能作为自己的上级');
  }
  if (parentId !== null && parentId !== undefined) {
    getCategory(ctx, parentId);
    const descendants = categoryDescendantIds(ctx, id);
    if (descendants.includes(parentId)) {
      throw new ApiError(400, 'CATEGORY_CYCLE', '不能把分类移动到自己的子分类下');
    }
  }
  assertUniqueName(ctx, name, parentId ?? null, id);
  ctx.db
    .prepare(
      `UPDATE categories SET name = ?, parent_id = ?, color = ?, sort = ?, note = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      name,
      parentId ?? null,
      input.color === undefined ? current.color : input.color,
      input.sort === undefined ? current.sort : input.sort,
      input.note === undefined ? current.note : input.note,
      nowStamp(ctx.now()),
      id,
    );
  return getCategory(ctx, id);
}

export function deleteCategory(ctx: AppContext, id: number): void {
  getCategory(ctx, id);
  const child = ctx.db.prepare('SELECT id FROM categories WHERE parent_id = ? LIMIT 1').get(id);
  if (child) {
    throw new ApiError(409, 'CATEGORY_HAS_CHILDREN', '请先删除或移动子分类');
  }
  const usedInvoices = ctx.db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM invoices WHERE category_id = ?) +
        (SELECT COUNT(*) FROM purchase_invoices WHERE category_id = ?) AS count`,
    )
    .get(id, id) as { count: number };
  if (usedInvoices.count > 0) {
    throw new ApiError(409, 'CATEGORY_IN_USE', '该分类已被业务引用，无法删除');
  }
  ctx.db.prepare('DELETE FROM categories WHERE id = ?').run(id);
}

export function ensureCategoriesExist(ctx: AppContext, ids: number[]): void {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (unique.length === 0) return;
  const rows = ctx.db
    .prepare(`SELECT id FROM categories WHERE id IN (${placeholders(unique)})`)
    .all(...unique) as { id: number }[];
  if (rows.length !== unique.length) {
    throw new ApiError(400, 'CATEGORY_NOT_FOUND', '选择的自定义分类不存在');
  }
}
