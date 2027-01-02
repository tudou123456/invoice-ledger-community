import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import type { Catalog, CategoryEntry, Usage } from '../../shared/types/catalog.js';
import { optionalAuthOf, assertWriter } from './auth/http/gate.js';
import type { AppContext } from './db/index.js';
import { ApiError, parsePositiveInt } from './lib/http.js';
import { audit, resources, isPurchase } from './records.js';
import {
  createCategory,
  updateCategory,
  deleteCategory,
  ensureCategoriesExist,
} from './services/categories.js';
import { createTag, updateTag, deleteTag } from './services/tags.js';
import { submitRecord } from './services/submission.js';

const id = z.number().int().positive().safe();
const color = z
  .string()
  .regex(/^#[a-f0-9]{6}$/i)
  .nullish();
const name = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[^/、\p{Cc}]+$/u);
const category = z
  .object({
    name,
    color,
    parentId: id.nullish(),
    sort: z.number().int().min(0).max(9999).optional(),
    note: z.string().trim().max(200).nullish(),
  })
  .strict();
const tag = z.object({ name, color }).strict();
const assignment = z
  .object({
    resource: z.enum(resources),
    categoryId: id.nullable(),
    records: z
      .array(z.object({ id, categoryId: id.nullable() }).strict())
      .min(1)
      .max(200),
  })
  .strict();

// Parent totals include all descendants, just like the list filters. Never join labels to amounts.
export function categoryList(ctx: AppContext) {
  const rows = ctx.db
    .prepare(
      `SELECT id, name, parent_id AS parentId, color, sort, note,
    created_at AS createdAt, updated_at AS updatedAt FROM categories ORDER BY sort, name, id`,
    )
    .all();
  const byParent = new Map<number | null, CategoryEntry[]>();
  for (const row of rows) {
    const item = { ...row, counts: {} } as unknown as CategoryEntry;
    if (!byParent.has(item.parentId)) byParent.set(item.parentId, []);
    byParent.get(item.parentId)!.push(item);
  }
  const categories: CategoryEntry[] = [];
  function visit(parent: number | null, path: string, depth: number) {
    for (const item of byParent.get(parent) ?? []) {
      if (depth > 6) throw new ApiError(400, 'LEVEL', '业务分类最多支持六级，请调整上级分类');
      item.depth = depth;
      item.path = path + item.name;
      categories.push(item);
      visit(item.id, item.path + ' / ', depth + 1);
    }
  }
  visit(null, '', 1);
  if (rows.length !== categories.length) throw new ApiError(409, 'TREE', '请检查分类的上级关系');
  return categories;
}

function catalog(ctx: AppContext): Catalog {
  const categories = categoryList(ctx);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const unassigned: Usage = {};
  for (const key of resources) {
    const table = key.replace('-', '_');
    for (const row of ctx.db
      .prepare('SELECT category_id,COUNT(*) AS n FROM ' + table + ' GROUP BY category_id')
      .iterate()) {
      const usage =
        row.category_id == null ? unassigned : byId.get(Number(row.category_id))!.counts;
      usage[key] = Number(row.n);
    }
  }
  for (let i = categories.length - 1; i >= 0; i--) {
    const c = categories[i];
    if (c.parentId == null) continue;
    const parent = byId.get(c.parentId)!.counts;
    for (const [key, count] of Object.entries(c.counts)) parent[key] = (parent[key] ?? 0) + count;
  }
  const tags = ctx.db
    .prepare(`SELECT id,name,color,created_at AS createdAt FROM tags ORDER BY name`)
    .all()
    .map((row) => ({ ...row, counts: {} })) as unknown as Catalog['tags'];
  const types = ctx.db
    .prepare('SELECT id,name FROM invoice_types ORDER BY sort,id')
    .all()
    .map((row) => ({ ...row, counts: {} })) as unknown as Catalog['types'];
  const tagMap = new Map(tags.map((t) => [t.id, t.counts]));
  for (const k of ['invoices', 'purchase-invoices']) {
    const table = k.replace('-', '_');
    for (const row of ctx.db
      .prepare('SELECT tag_id,COUNT(*) AS n FROM tag_links WHERE entity_type=? GROUP BY tag_id')
      .iterate(table.slice(0, -1))) {
      const counts = tagMap.get(Number(row.tag_id));
      if (counts) counts[k] = Number(row.n);
    }
    for (const row of ctx.db
      .prepare('SELECT invoice_type_id,COUNT(*) AS n FROM ' + table + ' GROUP BY invoice_type_id')
      .iterate()) {
      const type = types.find((t) => t.id === row.invoice_type_id);
      if (type) type.counts[k] = Number(row.n);
    }
  }
  return { categories, unassigned, tags, types };
}

export function registerCatalog(app: Express, ctx: AppContext) {
  app.get('/api/v1/catalog', (_req, res) => res.json(catalog(ctx)));
  for (const kind of ['categories', 'tags'] as const) {
    const base = '/api/v1/' + kind;
    const write = (req: Request, res: Response) => {
      const user = optionalAuthOf(res)!;
      assertWriter(ctx, req, user.id);
      const target = req.method === 'POST' ? null : parsePositiveInt(req.params.id, '编号');
      const remove = req.method === 'DELETE';
      const input = remove ? null : (kind === 'tags' ? tag : category).safeParse(req.body);
      if (input && !input.success)
        throw new ApiError(
          400,
          'CATALOG',
          '名称限 1 到 40 个字，不能包含 / 或 、，请检查上级、排序和颜色',
        );
      const data = input?.data;
      if (kind === 'categories' && data?.name === '未分类')
        throw new ApiError(400, 'RESERVED', '未分类用于查找没有分类的记录，请换一个名称');
      const result = submitRecord(
        ctx,
        req,
        res,
        'sales',
        'catalog',
        { kind, target, remove, data },
        () => {
          let item;
          if (remove && target) {
            if (kind === 'tags') {
              if (ctx.db.prepare('SELECT 1 FROM tag_links WHERE tag_id=? LIMIT 1').get(target))
                throw new ApiError(409, 'IN_USE', '标签已关联发票，请先取消关联');
              deleteTag(ctx, target);
            } else {
              if (
                resources.some((key) =>
                  ctx.db
                    .prepare(
                      'SELECT 1 FROM ' + key.replace('-', '_') + ' WHERE category_id=? LIMIT 1',
                    )
                    .get(target),
                )
              )
                throw new ApiError(409, 'IN_USE', '分类仍在使用，请先转移相关档案或单据');
              deleteCategory(ctx, target);
            }
            item = { id: target };
          } else if (kind === 'tags') {
            item = target ? updateTag(ctx, target, data!) : createTag(ctx, data!);
          } else {
            item = target ? updateCategory(ctx, target, data!) : createCategory(ctx, data!);
            categoryList(ctx); // Validate the new depth of the entire moved subtree before committing.
          }
          audit(ctx, user.id, req.method + ':' + kind, item.id);
          return item;
        },
      );
      res.status(target ? 200 : 201).json(result);
    };
    app.post(base, write);
    app.put(base + '/:id', write);
    app.delete(base + '/:id', write);
  }
  app.post('/api/v1/classify', (req, res) => {
    const user = optionalAuthOf(res)!;
    assertWriter(ctx, req, user.id);
    const input = assignment.parse(req.body);
    const { resource, records, categoryId } = input;
    const result = submitRecord(
      ctx,
      req,
      res,
      isPurchase(resource) ? 'purchase' : 'sales',
      'catalog',
      input,
      () => {
        if (categoryId) ensureCategoriesExist(ctx, [categoryId]);
        if (new Set(records.map((r) => r.id)).size !== records.length)
          throw new ApiError(400, 'REPEAT', '不能重复选择同一条记录');
        const stmt = ctx.db.prepare(
          'UPDATE ' +
            resource.replace('-', '_') +
            ' SET category_id=? WHERE id=? AND category_id IS ?',
        );
        for (const row of records) {
          if (!stmt.run(categoryId, row.id, row.categoryId).changes)
            throw new ApiError(409, 'CHANGED', '记录或分类已变化，本次均未修改。请刷新后重新选择');
          audit(ctx, user.id, 'classify:' + resource + ':' + (categoryId ?? 0), row.id);
        }
        return { count: records.length };
      },
    );
    res.json(result);
  });
}
