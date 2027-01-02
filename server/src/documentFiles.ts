import fs from 'node:fs';
import path from 'node:path';
import type { AppContext } from './db/index.js';
import type { Resource } from './records.js';
import { categoryDescendantIds } from './services/categories.js';
import { attachmentAbsolutePath, type AttachmentRow } from './services/attachments.js';
import { sniffFileSignature } from '../../shared/fileSignature.js';

type FileInfo = Pick<AttachmentRow, 'stored_path' | 'size'>;
// Summaries may reuse a verified header, never a missing-file result. A direct read,
// replacement or explicit recheck always verifies the file. No file contents are cached.
const seenHeaders = new WeakMap<AppContext, Map<string, string>>();
export function originalAvailable(ctx: AppContext, file: FileInfo, reuse = false) {
  let fd: number | undefined;
  try {
    const filename = attachmentAbsolutePath(ctx, file);
    const stat = fs.statSync(filename);
    if (!stat.isFile() || !stat.size || stat.size !== file.size) return false;
    let seen = seenHeaders.get(ctx);
    if (!seen) {
      seen = new Map();
      seenHeaders.set(ctx, seen);
    }
    const stamp = [stat.dev, stat.ino, stat.size, stat.ctimeMs, stat.mtimeMs].join('/');
    if (reuse && seen.get(filename) === stamp) return true;
    seen.delete(filename);
    fd = fs.openSync(filename, 'r');
    const head = Buffer.alloc(64);
    const count = fs.readSync(fd, head, 0, head.length, 0);
    const signature = sniffFileSignature(head.subarray(0, count));
    const ext = path.extname(filename).toLowerCase();
    const valid =
      signature.ext === ext ||
      (ext === '.jpeg' && signature.kind === 'jpeg') ||
      (ext === '.ofd' && signature.kind === 'zip');
    if (valid) {
      if (seen.size >= 20000) seen.delete(seen.keys().next().value!);
      seen.set(filename, stamp);
    }
    return valid;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
export function originalStatus(ctx: AppContext, files: FileInfo[], reuse = false) {
  if (!files.length) return 'missing';
  return files.every((f) => originalAvailable(ctx, f, reuse)) ? 'ready' : 'unavailable';
}

type Where = { sql: string; params: (string | number)[] };
export type DocumentFilter = (base: Where) => Where;
type Filters = {
  categoryId?: number;
  minCents?: number;
  maxCents?: number;
  original?: 'pending' | 'missing' | 'ready' | 'unavailable';
};

function source(key: Resource) {
  const invoice = key.endsWith('invoices');
  const purchase = key.startsWith('purchase-');
  const alias = invoice ? 'i' : 'p';
  const table = (purchase ? 'purchase_' : '') + (invoice ? 'invoices' : 'payments');
  return {
    invoice,
    alias,
    join: `FROM ${table} ${alias} JOIN attachments a ON a.entity_id=${alias}.id
      AND a.side='${purchase ? 'purchase' : 'sales'}'
      AND a.entity_type='${invoice ? 'invoice' : 'payment'}'
      ${invoice ? '' : 'AND a.id=p.attachment_id'}`,
  };
}

// Keep joins out of monetary aggregates. A document with several files still counts once.
export function documentFilter(ctx: AppContext, key: Resource, filters: Filters): DocumentFilter {
  const { invoice, alias, join } = source(key);
  const { minCents, maxCents, original } = filters;
  const uncategorized = filters.categoryId === 0;
  const paymentCategories =
    !invoice && filters.categoryId ? categoryDescendantIds(ctx, filters.categoryId) : null;
  const amount = invoice ? 'ABS(i.amount_incl_tax_cents)' : 'p.amount_cents';
  // One request can ask for both invoice status counts and a multi-page export.
  const cache = new Map<string, Where>();
  return (base) => {
    if (minCents == null && maxCents == null && !original && !uncategorized && !paymentCategories)
      return base;
    const signature = JSON.stringify(base);
    const cached = cache.get(signature);
    if (cached) return cached;
    let sql = base.sql;
    const params = [...base.params];
    function and(condition: string, value?: string | number) {
      sql += (sql ? ' AND ' : 'WHERE ') + condition;
      if (value != null) params.push(value);
    }
    if (uncategorized) and(alias + '.category_id IS NULL');
    if (paymentCategories)
      and('p.category_id IN (SELECT value FROM json_each(?))', JSON.stringify(paymentCategories));
    if (minCents != null) and(amount + ' >= ?', minCents);
    if (maxCents != null) and(amount + ' <= ?', maxCents);
    if (original === 'pending' && invoice) and("i.invoice_status != 'void'");
    if (original === 'missing') {
      and(`${alias}.id NOT IN (SELECT ${alias}.id ${join})`);
    } else if (original) {
      const ids: number[] = [];
      const files = ctx.db.prepare(`SELECT ${alias}.id AS id,
        json_group_array(json_object('stored_path',a.stored_path,'size',a.size)) AS files
        ${join} ${sql} GROUP BY ${alias}.id`);
      for (const row of files.iterate(...params)) {
        const status = originalStatus(ctx, JSON.parse(String(row.files)), true);
        if (status === (original === 'pending' ? 'ready' : original)) ids.push(Number(row.id));
      }
      // Excluding ready documents also selects those with no attachment row.
      and(
        `${alias}.id ${original === 'pending' ? 'NOT IN' : 'IN'} (SELECT value FROM json_each(?))`,
        JSON.stringify(ids),
      );
    }
    const result = { sql, params };
    cache.set(signature, result);
    return result;
  };
}

export function filesByDocument(ctx: AppContext, key: Resource, rows: { id: number }[]) {
  const grouped = new Map<number, AttachmentRow[]>();
  if (!rows.length) return grouped;
  const { join, alias } = source(key);
  const matches = ctx.db.prepare(
    `SELECT a.* ${join} WHERE ${alias}.id IN (SELECT value FROM json_each(?)) ORDER BY a.id`,
  );
  for (const item of matches.iterate(JSON.stringify(rows.map((r) => r.id)))) {
    const file = item as unknown as AttachmentRow;
    const group = grouped.get(file.entity_id) ?? [];
    group.push(file);
    grouped.set(file.entity_id, group);
  }
  return grouped;
}

export function withOriginals(ctx: AppContext, key: Resource, rows: { id: number }[]) {
  const groups = filesByDocument(ctx, key, rows);
  return rows.map((row) => {
    const files = groups.get(row.id) ?? [];
    const status = originalStatus(ctx, files, true);
    const single = status === 'ready' && files.length === 1 ? files[0] : null;
    return {
      ...row,
      originalStatus: status,
      originalCount: files.length,
      originalId: single?.id,
      previewable: single ? /\.(pdf|png|jpe?g|webp)$/i.test(single.stored_path) : false,
    };
  });
}
