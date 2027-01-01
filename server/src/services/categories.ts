import type { Category } from '../../../shared/types.js';

import type { AppContext } from '../db/index.js';

import { ApiError } from '../lib/http.js';

import { nowStamp } from '../lib/dates.js';

import { placeholders } from '../lib/utils.js';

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
