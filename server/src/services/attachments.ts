import fs from 'node:fs';

import path from 'node:path';

import { randomUUID } from 'node:crypto';

import type { Attachment, EntityType } from '../../../shared/types.js';

import { afterCommit, onRollback, type AppContext } from '../db/index.js';

import { ApiError } from '../lib/http.js';

import { nowStamp } from '../lib/dates.js';

import { normalizeUploadedFilename } from '../lib/filename.js';

import { placeholders } from '../lib/utils.js';

import {
  fileHeadHex,
  sniffFileSignature,
  sniffRasterImage,
} from '../../../shared/fileSignature.js';

const EXT_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.ofd': 'application/ofd',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.et': 'application/vnd.ms-excel',
  '.ett': 'application/vnd.ms-excel',
  '.csv': 'text/csv',
};

const PREVIEWABLE = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.bmp']);

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp']);

export const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024;

export type AttachmentSide = 'sales' | 'purchase';

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

export interface AttachmentRow {
  id: number;
  entity_type: EntityType;
  entity_id: number;
  original_name: string;
  stored_path: string;
  mime: string | null;
  size: number;
  side: AttachmentSide;
  /** 上传者；升级前上传的附件为空。 */
  uploaded_by: number | null;
  created_at: string;
}

export function attachmentExtension(originalName: string): string {
  return path.extname(originalName).toLowerCase();
}

export function isAllowedAttachment(originalName: string): boolean {
  return Boolean(EXT_MIME[attachmentExtension(originalName)]);
}

export function attachmentMime(originalName: string, fallback?: string): string {
  return EXT_MIME[attachmentExtension(originalName)] ?? fallback ?? 'application/octet-stream';
}

function replaceExtension(name: string, ext: string): string {
  const base = name.replace(/\.[^./\\]*$/, '') || '图片';
  return `${base}${ext}`;
}

function normalizeImageAttachmentName(originalName: string, buffer: Buffer): string {
  const ext = attachmentExtension(originalName);
  if (!IMAGE_EXTENSIONS.has(ext)) return originalName;

  const image = sniffRasterImage(buffer.subarray(0, 64));
  if (image) {
    if (image.ext === ext || (image.ext === '.jpg' && ext === '.jpeg')) return originalName;
    return replaceExtension(originalName, image.ext as string);
  }

  const signature = sniffFileSignature(buffer.subarray(0, 64));
  console.warn(
    `[attachments] 图片内容无法识别：name=${originalName} size=${buffer.length} head=${fileHeadHex(buffer)} kind=${signature.kind}`,
  );
  if (signature.kind === 'wechat-dat' || signature.kind === 'wxgf') {
    throw new ApiError(
      400,
      'ATTACHMENT_WECHAT_CACHE',
      '这是微信的缓存图片，不是标准图片文件。请在微信里右键“另存为”，或截图后再上传。',
    );
  }
  if (signature.kind === 'heic') {
    throw new ApiError(
      400,
      'ATTACHMENT_UNSUPPORTED_IMAGE',
      '这是 iPhone 的 HEIC 原图，系统暂不支持。请截图，或导出为 JPG 后再上传。',
    );
  }
  if (signature.kind === 'gif') {
    throw new ApiError(
      400,
      'ATTACHMENT_UNSUPPORTED_IMAGE',
      'GIF 动图暂不支持，请另存为 JPG/PNG 后再上传。',
    );
  }
  throw new ApiError(
    400,
    'ATTACHMENT_CONTENT_INVALID',
    '图片内容无法识别（常见于从微信/QQ 直接拖拽的缓存或缩略文件）。请在原软件里右键“另存为”，或截图后再上传。',
  );
}

function mapAttachment(row: AttachmentRow): Attachment {
  const ext = path.extname(row.original_name).toLowerCase();
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    originalName: row.original_name,
    mime: row.mime,
    size: row.size,
    createdAt: row.created_at,
    previewable: PREVIEWABLE.has(ext),
  };
}

export function saveTempAttachment(
  ctx: AppContext,
  file: UploadedFile,
  uploadedBy?: number | null,
): Attachment {
  return saveAttachmentBuffer(ctx, {
    originalName: file.originalname,
    buffer: file.buffer,
    mime: file.mimetype,
    entityType: 'temp',
    entityId: 0,
    uploadedBy: uploadedBy ?? null,
  });
}

export interface SaveAttachmentBufferInput {
  originalName: string;
  buffer: Buffer;
  mime?: string;
  entityType: EntityType;
  entityId: number;
  side?: AttachmentSide;
  /** 上传者的账号 ID；临时附件在绑定前只对上传者和管理员可见。 */
  uploadedBy?: number | null;
}

export function saveAttachmentBuffer(
  ctx: AppContext,
  input: SaveAttachmentBufferInput,
): Attachment {
  let originalName = normalizeUploadedFilename(input.originalName);
  let ext = attachmentExtension(originalName);
  if (!EXT_MIME[ext]) {
    throw new ApiError(
      400,
      'ATTACHMENT_TYPE_NOT_ALLOWED',
      '仅支持 PDF、OFD、PNG、JPG、WEBP、DOCX、XLSX、XLS、ET、ETT、CSV 文件',
    );
  }
  if (input.buffer.length === 0) {
    throw new ApiError(
      400,
      'ATTACHMENT_EMPTY',
      '附件是空文件（微信/QQ 拖拽有时只带出占位数据）。请重新选择，或先另存为再上传。',
    );
  }
  if (input.buffer.length > MAX_ATTACHMENT_SIZE) {
    throw new ApiError(400, 'ATTACHMENT_TOO_LARGE', '附件大小不能超过 20MB');
  }
  originalName = normalizeImageAttachmentName(originalName, input.buffer);
  ext = attachmentExtension(originalName);
  const now = ctx.now();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const attachmentsRoot = path.resolve(ctx.attachmentsDir);
  const dir = path.resolve(attachmentsRoot, year, month);
  if (!dir.startsWith(attachmentsRoot + path.sep)) {
    throw new ApiError(500, 'ATTACHMENT_PATH_INVALID', '附件目录不合法');
  }
  fs.mkdirSync(dir, { recursive: true });
  const storedName = `${randomUUID()}${ext}`;
  const absolutePath = path.resolve(dir, storedName);
  if (!absolutePath.startsWith(attachmentsRoot + path.sep) || path.dirname(absolutePath) !== dir) {
    throw new ApiError(500, 'ATTACHMENT_PATH_INVALID', '附件路径不合法');
  }
  const relativePath = path.relative(ctx.dataDir, absolutePath);
  const discard = () => fs.rmSync(absolutePath, { force: true });
  let result;
  try {
    fs.writeFileSync(absolutePath, input.buffer, { flag: 'wx', flush: true });
    if (fs.statSync(absolutePath).size !== input.buffer.length) {
      throw new ApiError(500, 'ATTACHMENT_INCOMPLETE', '附件保存不完整，请重试');
    }
    result = ctx.db
      .prepare(
        `INSERT INTO attachments (entity_type, entity_id, side, original_name, stored_path, mime, size, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.entityType,
        input.entityId,
        input.side ?? 'sales',
        originalName,
        relativePath,
        attachmentMime(originalName, input.mime),
        input.buffer.length,
        input.uploadedBy ?? null,
        nowStamp(now),
      );
  } catch (error) {
    discard();
    throw error;
  }
  onRollback(ctx, discard);
  const row = ctx.db
    .prepare('SELECT * FROM attachments WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as unknown as AttachmentRow;
  return mapAttachment(row);
}

export function getAttachmentRow(ctx: AppContext, id: number): AttachmentRow {
  const row = ctx.db.prepare('SELECT * FROM attachments WHERE id = ?').get(id) as unknown as
    AttachmentRow | undefined;
  if (!row) throw new ApiError(404, 'ATTACHMENT_NOT_FOUND', '附件不存在');
  return row;
}

export function getAttachment(ctx: AppContext, id: number): Attachment {
  return mapAttachment(getAttachmentRow(ctx, id));
}

export function getAttachmentsById(
  ctx: AppContext,
  ids: (number | null)[],
): Map<number, Attachment> {
  const unique = [...new Set(ids.filter((id): id is number => id !== null))];
  const result = new Map<number, Attachment>();
  for (let start = 0; start < unique.length; start += 900) {
    const batch = unique.slice(start, start + 900);
    const rows = ctx.db
      .prepare(`SELECT * FROM attachments WHERE id IN (${placeholders(batch)})`)
      .all(...batch) as unknown as AttachmentRow[];
    for (const row of rows) result.set(row.id, mapAttachment(row));
  }
  return result;
}

const STORED_PATH_PATTERN =
  /^attachments[\\/]\d{4}[\\/]\d{2}[\\/][0-9a-f-]{36}\.(pdf|ofd|png|jpg|jpeg|webp|bmp|docx|xlsx|xls|et|ett|csv)$/i;

export function attachmentAbsolutePath(
  ctx: AppContext,
  row: Pick<AttachmentRow, 'stored_path'>,
): string {
  if (!STORED_PATH_PATTERN.test(row.stored_path)) {
    throw new ApiError(403, 'ATTACHMENT_PATH_INVALID', '附件路径不合法');
  }
  const attachmentsRoot = path.resolve(ctx.attachmentsDir);
  const relative = row.stored_path.replace(/^attachments[\\/]/, '');
  const absolute = path.resolve(attachmentsRoot, relative.replaceAll('\\', '/'));
  if (!absolute.startsWith(attachmentsRoot + path.sep)) {
    throw new ApiError(403, 'ATTACHMENT_PATH_INVALID', '附件路径不合法');
  }
  let realPath: string;
  try {
    realPath = fs.realpathSync.native(absolute);
  } catch {
    throw new ApiError(404, 'ATTACHMENT_FILE_MISSING', '附件文件已丢失');
  }
  if (!realPath.startsWith(attachmentsRoot + path.sep)) {
    throw new ApiError(403, 'ATTACHMENT_PATH_INVALID', '附件路径不合法');
  }
  return realPath;
}

export function readAttachmentBuffer(
  ctx: AppContext,
  id: number,
): {
  meta: Attachment;
  absolutePath: string;
  buffer: Buffer;
} {
  const row = getAttachmentRow(ctx, id);
  const absolutePath = attachmentAbsolutePath(ctx, row);
  if (!fs.existsSync(absolutePath)) {
    throw new ApiError(404, 'ATTACHMENT_FILE_MISSING', '附件文件已丢失');
  }
  return { meta: mapAttachment(row), absolutePath, buffer: fs.readFileSync(absolutePath) };
}

export function listAttachments(
  ctx: AppContext,
  entityType: Exclude<EntityType, 'temp'>,
  entityId: number,
  side: AttachmentSide = 'sales',
): Attachment[] {
  const rows = ctx.db
    .prepare(
      'SELECT * FROM attachments WHERE entity_type = ? AND entity_id = ? AND side = ? ORDER BY id DESC',
    )
    .all(entityType, entityId, side) as unknown as AttachmentRow[];
  return rows.map(mapAttachment);
}

export function countAttachments(
  ctx: AppContext,
  entityType: Exclude<EntityType, 'temp'>,
  entityId: number,
  side: AttachmentSide = 'sales',
): number {
  const row = ctx.db
    .prepare(
      'SELECT COUNT(*) AS count FROM attachments WHERE entity_type = ? AND entity_id = ? AND side = ?',
    )
    .get(entityType, entityId, side) as { count: number };
  return row.count;
}

export interface BindAttachmentsResult {
  /** 这次真正绑上去的附件。 */
  bound: number[];
  /** 目标记录上已经有同名且内容一致的文件，不重复绑定。 */
  skippedDuplicates: number[];
  /** 本来就绑在这条记录上的附件。 */
  alreadyAttached: number[];
  /** 绑不了的附件：不存在，或者已经绑在别的记录上。 */
  skippedUnavailable: number[];
}

function sameFile(ctx: AppContext, first: AttachmentRow, second: AttachmentRow): boolean {
  if (first.original_name !== second.original_name || first.size !== second.size) return false;
  if (first.id === second.id) return true;
  try {
    const left = fs.readFileSync(attachmentAbsolutePath(ctx, first));
    return (
      left.length === Number(first.size) &&
      left.equals(fs.readFileSync(attachmentAbsolutePath(ctx, second)))
    );
  } catch {
    return false;
  }
}

function existingAttachments(
  ctx: AppContext,
  entityType: string,
  entityId: number,
  side: AttachmentSide,
) {
  return ctx.db
    .prepare('SELECT * FROM attachments WHERE entity_type = ? AND entity_id = ? AND side = ?')
    .all(entityType, entityId, side) as unknown as AttachmentRow[];
}

export function bindAttachments(
  ctx: AppContext,
  ids: number[] | undefined,
  entityType: Exclude<EntityType, 'temp'>,
  entityId: number,
  side: AttachmentSide = 'sales',
): BindAttachmentsResult {
  const result: BindAttachmentsResult = {
    bound: [],
    skippedDuplicates: [],
    alreadyAttached: [],
    skippedUnavailable: [],
  };
  if (!ids || ids.length === 0) return result;
  const unique = [...new Set(ids)];
  const rows = ctx.db
    .prepare(`SELECT * FROM attachments WHERE id IN (${placeholders(unique)}) ORDER BY id`)
    .all(...unique) as unknown as AttachmentRow[];
  const found = new Set(rows.map((row) => Number(row.id)));
  for (const id of unique) {
    if (!found.has(id)) result.skippedUnavailable.push(id);
  }
  const existing = existingAttachments(ctx, entityType, entityId, side);
  const update = ctx.db.prepare(
    'UPDATE attachments SET entity_type = ?, entity_id = ?, side = ? WHERE id = ?',
  );
  for (const row of rows) {
    const id = Number(row.id);
    if (row.entity_type !== 'temp') {
      if (
        row.side === side &&
        row.entity_type === entityType &&
        Number(row.entity_id) === entityId
      ) {
        result.alreadyAttached.push(id);
      } else {
        result.skippedUnavailable.push(id);
      }
      continue;
    }
    if (existing.some((item) => sameFile(ctx, row, item))) {
      result.skippedDuplicates.push(id);
      continue;
    }
    update.run(entityType, entityId, side, id);
    existing.push(row);
    result.bound.push(id);
  }
  return result;
}

function bindTargetTable(
  entityType: Exclude<EntityType, 'temp'>,
  side: AttachmentSide,
): { table: string; label: string } {
  const purchase = side === 'purchase';
  switch (entityType) {
    case 'invoice':
      return purchase
        ? { table: 'purchase_invoices', label: '发票' }
        : { table: 'invoices', label: '发票' };
    case 'payment':
      return purchase
        ? { table: 'purchase_payments', label: '付款记录' }
        : { table: 'payments', label: '收款记录' };
    default:
      throw new ApiError(400, 'ATTACHMENT_TARGET_INVALID', '这类记录不支持绑定附件');
  }
}

export function bindSingleAttachment(
  ctx: AppContext,
  id: number,
  entityType: Exclude<EntityType, 'temp'>,
  entityId: number,
  side: AttachmentSide = 'sales',
): Attachment {
  const row = getAttachmentRow(ctx, id);
  if (row.entity_type !== 'temp') {
    throw new ApiError(400, 'ATTACHMENT_ALREADY_BOUND', '该附件已绑定到其他记录');
  }
  const target = bindTargetTable(entityType, side);
  const exists = ctx.db.prepare(`SELECT id FROM ${target.table} WHERE id = ?`).get(entityId) as
    { id: number } | undefined;
  if (!exists) {
    throw new ApiError(404, 'ENTITY_NOT_FOUND', `${target.label}不存在`);
  }
  ctx.db
    .prepare('UPDATE attachments SET entity_type = ?, entity_id = ?, side = ? WHERE id = ?')
    .run(entityType, entityId, side, id);
  return getAttachment(ctx, id);
}

function removeFile(ctx: AppContext, row: AttachmentRow): void {
  const absolute = path.resolve(ctx.dataDir, row.stored_path.replaceAll('\\', '/'));
  const attachmentsRoot = path.resolve(ctx.attachmentsDir);
  if (!absolute.startsWith(attachmentsRoot + path.sep)) return;
  try {
    if (fs.existsSync(absolute)) fs.unlinkSync(absolute);
  } catch {
    // 文件删除失败不影响业务数据删除
  }
}

export function deleteAttachment(ctx: AppContext, id: number): void {
  const row = getAttachmentRow(ctx, id);
  ctx.db.prepare('DELETE FROM attachments WHERE id = ?').run(id);
  afterCommit(ctx, () => removeFile(ctx, row));
}

export function deleteAttachmentsForEntity(
  ctx: AppContext,
  entityType: Exclude<EntityType, 'temp'>,
  entityId: number,
  side: AttachmentSide = 'sales',
): void {
  const rows = ctx.db
    .prepare('SELECT * FROM attachments WHERE entity_type = ? AND entity_id = ? AND side = ?')
    .all(entityType, entityId, side) as unknown as AttachmentRow[];
  ctx.db
    .prepare('DELETE FROM attachments WHERE entity_type = ? AND entity_id = ? AND side = ?')
    .run(entityType, entityId, side);
  afterCommit(ctx, () => {
    for (const row of rows) removeFile(ctx, row);
  });
}
