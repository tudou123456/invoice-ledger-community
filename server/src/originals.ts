import fs from 'node:fs';
import path from 'node:path';
import type { AppContext } from './db/index.js';
import { ApiError } from './lib/http.js';
import { sniffFileSignature } from '../../shared/fileSignature.js';
import {
  attachmentAbsolutePath,
  bindSingleAttachment,
  getAttachmentRow,
  saveTempAttachment,
  type AttachmentRow,
} from './services/attachments.js';
import { audit, isParty, isPurchase, type Resource } from './records.js';
import { customerStats, supplierStats } from './services/basicStats.js';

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

function boundFiles(ctx: AppContext, key: Resource, id: number) {
  const side = isPurchase(key) ? 'purchase' : 'sales';
  const kind = key.endsWith('invoices') ? 'invoice' : 'payment';
  return ctx.db
    .prepare(
      'SELECT * FROM attachments WHERE side=? AND entity_type=? AND entity_id=? ORDER BY id DESC',
    )
    .all(side, kind, id) as unknown as AttachmentRow[];
}

// A receipt is a historical snapshot. Always compute current values from the live owner.
export function documentInfo(ctx: AppContext, key: Resource, id: number, row: object) {
  if (isParty(key)) return {};
  const purchase = isPurchase(key);
  const unitId = Number(
    'customerId' in row ? row.customerId : 'supplierId' in row ? row.supplierId : 0,
  );
  const stats = (purchase ? supplierStats : customerStats)(ctx, [unitId]).get(unitId);
  const unit = ctx.db
    .prepare(`SELECT name FROM ${purchase ? 'suppliers' : 'customers'} WHERE id=?`)
    .get(unitId);
  const saved = ctx.db
    .prepare('SELECT receipt,created_at FROM registration_snapshots WHERE target=? AND record_id=?')
    .get(key, id);
  const files = boundFiles(ctx, key, id);
  const unavailableIds = files.filter((f) => !originalAvailable(ctx, f)).map((f) => f.id);
  const repairs = ctx.db
    .prepare(
      `SELECT r.created_at AS createdAt, u.name AS actor,
       r.attachment_id AS attachmentId, r.previous_metadata IS NOT NULL AS replaced
       FROM original_repairs r JOIN users u ON r.user_id=u.id
       WHERE r.target=? AND r.record_id=? ORDER BY r.id DESC`,
    )
    .all(key, id);
  return {
    originalStatus: !files.length ? 'missing' : unavailableIds.length ? 'unavailable' : 'ready',
    unavailableIds,
    repairs,
    partyId: unitId,
    registration: saved
      ? { ...JSON.parse(String(saved.receipt)), createdAt: saved.created_at }
      : null,
    current: unit
      ? {
          party: unit.name,
          invoiceCents: stats?.invoiceCents ?? 0,
          paidCents: stats?.paidCents ?? 0,
        }
      : null,
  };
}

// This operation only supplies a missing file or repairs one explicitly identified failed link.
// Never write unit, amount or date fields from the screen, which might already be stale.
export function supplement(
  ctx: AppContext,
  key: Resource,
  id: number,
  userId: number,
  file: Express.Multer.File,
  replaceId?: number,
) {
  const purchase = isPurchase(key),
    invoice = key.endsWith('invoices');
  const side = purchase ? 'purchase' : 'sales';
  const table = (purchase ? 'purchase_' : '') + (invoice ? 'invoices' : 'payments');
  const target = ctx.db
    .prepare(
      `SELECT ${invoice ? 'invoice_status' : 'attachment_id'} AS state FROM ${table} WHERE id=?`,
    )
    .get(id);
  if (!target) throw new ApiError(404, 'GONE', '单据已删除');
  if (invoice && target.state === 'void' && !replaceId)
    throw new ApiError(409, 'VOID', '作废发票只允许补回原有的失效文件');
  const files = boundFiles(ctx, key, id);
  const old = files.find((f) => f.id === replaceId);
  if (replaceId ? !old || originalAvailable(ctx, old) : files.length > 0)
    throw new ApiError(409, 'CHANGED', '原件状态已变化，请重新打开单据核对');
  if (!invoice && Number(target.state ?? 0) !== (replaceId ?? 0))
    throw new ApiError(409, 'CHANGED', '流水凭证已变化，请重新打开单据核对');
  const stored = saveTempAttachment(ctx, file, userId);
  const bound = bindSingleAttachment(ctx, stored.id, invoice ? 'invoice' : 'payment', id, side);
  if (!invoice) ctx.db.prepare(`UPDATE ${table} SET attachment_id=? WHERE id=?`).run(bound.id, id);
  if (!originalAvailable(ctx, getAttachmentRow(ctx, bound.id)))
    throw new ApiError(409, 'VERIFY', '补件复查未通过，请检查原件');
  // Keep prior metadata for audit and leave any damaged bytes untouched. A retired link
  // must no longer block backups of all active originals.
  ctx.db
    .prepare(
      `INSERT INTO original_repairs(target,record_id,user_id,attachment_id,previous_metadata,created_at)
    VALUES(?,?,?,?,?,?)`,
    )
    .run(key, id, userId, bound.id, old ? JSON.stringify(old) : null, ctx.now().toISOString());
  if (old) ctx.db.prepare('DELETE FROM attachments WHERE id=?').run(old.id);
  audit(ctx, userId, 'supplement:' + key, id);
  return {
    id,
    attachmentId: bound.id,
    originalStatus: originalStatus(ctx, boundFiles(ctx, key, id)),
  };
}
