import type { Tag } from '../../../shared/types.js';
import type { AppContext } from '../db/index.js';
import { ApiError } from '../lib/http.js';
import { placeholders } from '../lib/utils.js';
import { nowStamp } from '../lib/dates.js';

interface TagRow {
  id: number;
  name: string;
  color: string | null;
  created_at: string;
}

export function mapTag(row: TagRow, usageCount?: number): Tag {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: row.created_at,
    ...(usageCount === undefined ? {} : { usageCount }),
  };
}

export type TagEntityType = 'invoice' | 'purchase_invoice';

export function getTagsForEntities(
  ctx: AppContext,
  entityType: TagEntityType,
  ids: number[],
): Map<number, Tag[]> {
  const result = new Map<number, Tag[]>();
  for (const id of ids) result.set(id, []);
  if (ids.length === 0) return result;
  const rows = ctx.db
    .prepare(
      `SELECT tl.entity_id, t.id, t.name, t.color, t.created_at
       FROM tag_links tl
       JOIN tags t ON t.id = tl.tag_id
       WHERE tl.entity_type = ? AND tl.entity_id IN (${placeholders(ids)})
       ORDER BY t.name`,
    )
    .all(entityType, ...ids) as unknown as (TagRow & { entity_id: number })[];
  for (const row of rows) {
    const list = result.get(row.entity_id) ?? [];
    list.push(mapTag(row));
    result.set(row.entity_id, list);
  }
  return result;
}

export function setEntityTags(
  ctx: AppContext,
  entityType: TagEntityType,
  entityId: number,
  tagIds: number[],
): void {
  ctx.db
    .prepare('DELETE FROM tag_links WHERE entity_type = ? AND entity_id = ?')
    .run(entityType, entityId);
  if (tagIds.length === 0) return;
  const unique = [...new Set(tagIds)];
  const existing = ctx.db
    .prepare(`SELECT id FROM tags WHERE id IN (${placeholders(unique)})`)
    .all(...unique) as { id: number }[];
  const existingIds = new Set(existing.map((row) => row.id));
  const insert = ctx.db.prepare(
    'INSERT OR IGNORE INTO tag_links (tag_id, entity_type, entity_id) VALUES (?, ?, ?)',
  );
  for (const tagId of unique) {
    if (existingIds.has(tagId)) insert.run(tagId, entityType, entityId);
  }
}

export function listTags(ctx: AppContext, side: 'sales' | 'purchase' = 'sales'): Tag[] {
  const entityType: TagEntityType = side === 'purchase' ? 'purchase_invoice' : 'invoice';
  const rows = ctx.db
    .prepare(
      `SELECT t.id, t.name, t.color, t.created_at,
        (SELECT COUNT(*) FROM tag_links tl WHERE tl.tag_id = t.id AND tl.entity_type = ?) AS usage_count
       FROM tags t
       ORDER BY t.name`,
    )
    .all(entityType) as unknown as (TagRow & { usage_count: number })[];
  return rows.map((row) => mapTag(row, row.usage_count));
}

export function createTag(ctx: AppContext, input: { name: string; color?: string | null }): Tag {
  const name = input.name.trim();
  const existing = ctx.db.prepare('SELECT id FROM tags WHERE name = ?').get(name);
  if (existing) {
    throw new ApiError(409, 'TAG_NAME_EXISTS', '标签名称已存在');
  }
  const createdAt = nowStamp(ctx.now());
  const result = ctx.db
    .prepare('INSERT INTO tags (name, color, created_at) VALUES (?, ?, ?)')
    .run(name, input.color ?? null, createdAt);
  const id = Number(result.lastInsertRowid);
  const row = ctx.db.prepare('SELECT * FROM tags WHERE id = ?').get(id) as unknown as TagRow;
  return mapTag(row, 0);
}

export function updateTag(
  ctx: AppContext,
  id: number,
  input: { name: string; color?: string | null },
): Tag {
  const row = ctx.db.prepare('SELECT * FROM tags WHERE id = ?').get(id) as TagRow | undefined;
  if (!row) throw new ApiError(404, 'TAG_NOT_FOUND', '标签不存在');
  const name = input.name.trim();
  const duplicate = ctx.db.prepare('SELECT id FROM tags WHERE name = ? AND id <> ?').get(name, id);
  if (duplicate) throw new ApiError(409, 'TAG_NAME_EXISTS', '标签名称已存在');
  ctx.db
    .prepare('UPDATE tags SET name = ?, color = ? WHERE id = ?')
    .run(name, input.color ?? null, id);
  return mapTag({ ...row, name, color: input.color ?? null });
}

export function deleteTag(ctx: AppContext, id: number): void {
  const row = ctx.db.prepare('SELECT id FROM tags WHERE id = ?').get(id);
  if (!row) throw new ApiError(404, 'TAG_NOT_FOUND', '标签不存在');
  ctx.db.prepare('DELETE FROM tags WHERE id = ?').run(id);
}

export function resolveTagIds(ctx: AppContext, names: string[]): number[] {
  const ids: number[] = [];
  if (names.length === 0) return ids;
  for (const rawName of names) {
    const name = rawName.trim();
    if (!name) continue;
    const existing = ctx.db.prepare('SELECT id FROM tags WHERE name = ?').get(name) as
      { id: number } | undefined;
    if (existing) {
      ids.push(existing.id);
    } else {
      const created = createTag(ctx, { name });
      ids.push(created.id);
    }
  }
  return ids;
}
