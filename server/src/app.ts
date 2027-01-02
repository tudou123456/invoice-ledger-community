import express, { type Request, type Response, type NextFunction } from 'express';
import { createHash } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { ZodError } from 'zod';
import { assertWriter, auth, optionalAuthOf } from './auth/http/gate.js';
import { createContext, withTransaction } from './db/index.js';
import { DB_NAME, migrations } from './db/schema.js';
import {
  resources,
  list,
  detail,
  save,
  remove,
  audit,
  isParty,
  isPurchase,
  parseInput,
  type Resource,
} from './records.js';
import { archive } from './archive.js';
import { registerCatalog } from './catalog.js';
import { originalBundle } from './originalBundle.js';
import { withOriginals, originalAvailable } from './documentFiles.js';
import { ApiError, parsePositiveInt, sendXlsx } from './lib/http.js';
import { submitRecord } from './services/submission.js';
import {
  getAttachmentRow,
  attachmentAbsolutePath,
  saveTempAttachment,
  deleteAttachment,
  MAX_ATTACHMENT_SIZE,
} from './services/attachments.js';
import { sheetPreviews } from './sheetPreview.js';
import { exportSheet, importSheet } from './sheets.js';
import { paymentImports, isPaymentTarget, importSource } from './paymentImports.js';
import { customerStats, supplierStats, directoryTotals } from './services/basicStats.js';
import { documentInfo, supplement } from './originals.js';
import { registerTemplates } from './templates.js';
import { registerLedger } from './ledger.js';
import { registerStatements } from './statements.js';
import { registerInsights } from './insights.js';
import { sniffFileSignature } from '../../shared/fileSignature.js';

const web = fileURLToPath(new URL('../../web/', import.meta.url));
const version = JSON.parse(fs.readFileSync(path.join(web, '../../package.json'), 'utf8')).version;
function upload(limit: number, fields = 1) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: limit, files: 1, fields, fieldSize: 32768 },
  }).single('file');
}
function originalVersion(key: string, row: object) {
  return createHash('sha256')
    .update(JSON.stringify([key, row]))
    .digest('hex');
}
function attachment(file?: Express.Multer.File) {
  if (!file) return;
  const ext = path.extname(file.originalname).toLowerCase();
  const actual = sniffFileSignature(file.buffer);
  if (
    !(actual.ext === ext && ['.pdf', '.jpg', '.png', '.webp'].includes(ext)) &&
    !(ext === '.jpeg' && actual.kind === 'jpeg') &&
    !(ext === '.ofd' && actual.kind === 'zip')
  )
    throw new ApiError(400, 'FILE', '请选择文件格式正确的 PDF、OFD、JPG、PNG 或 WebP 原件');
  return {
    name: file.originalname,
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
  };
}
export function createCommunity(
  dataDir: string,
  options: { demo?: boolean; port?: number; setupCode?: string } = {},
) {
  const root = path.resolve(dataDir);
  if (
    fs.existsSync(path.join(root, 'app.db')) ||
    fs.existsSync(path.join(root, '.env')) ||
    (fs.existsSync(root) &&
      !fs.existsSync(path.join(root, DB_NAME)) &&
      fs.readdirSync(root).some((x) => x !== 'lost+found'))
  )
    throw Error('请指定独立的空目录或已有的社区版目录');
  for (const name of ['', 'attachments', 'exports', 'backups']) {
    const dir = path.join(root, name);
    if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink()) throw Error('数据目录不能是链接');
  }
  const ctx = createContext({ dataDir: root, dbFileName: DB_NAME, port: options.port ?? 3310 });
  const app = express();
  app.disable('x-powered-by');
  app.set('case sensitive routing', true);
  app.set('strict routing', true);
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
    });
    next();
  });
  app.get('/api/health', (_req, res) => {
    ctx.db.prepare('SELECT 1').get();
    res.json({
      ok: true,
      version,
      edition: 'community',
      demo: !!options.demo,
      schema: migrations.length,
    });
  });
  app.use('/api', express.json({ limit: '48kb' }));
  auth(app, ctx, options.setupCode, options.demo);
  registerTemplates(app, ctx);
  registerInsights(app, ctx);
  registerStatements(app, ctx);
  registerLedger(app, ctx);
  registerCatalog(app, ctx);
  let preparing = false;
  app.get('/api/backup', async (_req, res) => {
    if (optionalAuthOf(res)?.role !== 'admin') throw new ApiError(403, 'ADMIN', '需要管理员权限');
    if (preparing) throw new ApiError(409, 'BUSY', '备份生成中');
    preparing = true;
    try {
      const buffer = await archive(ctx);
      res.attachment('community-' + Date.now() + '.zip').send(buffer);
    } finally {
      preparing = false;
    }
  });
  app.get('/api/audit', (_req, res) => {
    if (optionalAuthOf(res)?.role !== 'admin') throw new ApiError(403, 'ADMIN', '需要管理员权限');
    res.json(
      ctx.db
        .prepare(
          'SELECT a.*,u.name FROM audit a JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 100',
        )
        .all(),
    );
  });
  app.get('/api/files/:id', (req, res) => {
    const row = getAttachmentRow(ctx, parsePositiveInt(req.params.id, '附件'));
    if (!['invoice', 'payment'].includes(row.entity_type))
      throw new ApiError(404, 'FILE', '原件不存在');
    if (!originalAvailable(ctx, row)) throw new ApiError(404, 'FILE', '原件已失效，请复查后补传');
    const name = row.original_name.replace(/\p{Cc}/gu, '');
    const inline =
      req.query.view === '1' &&
      ['image/jpeg', 'image/webp', 'image/png', 'application/pdf'].includes(row.mime ?? '');
    const filename = attachmentAbsolutePath(ctx, row);
    res.type(row.mime ?? 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
    );
    res.sendFile(filename, { dotfiles: 'allow', cacheControl: false });
  });
  const importPayments = paymentImports(ctx);
  const previewSheet = sheetPreviews(ctx);
  for (const k of resources) {
    const key: Resource = k;
    const route = '/api/v1/' + key;
    const side = isPurchase(key) ? 'purchase' : 'sales';
    const op = key.endsWith('invoices') ? 'invoice' : isParty(key) ? 'party' : 'payment';
    app.get(route, (req, res) => {
      const result = list(ctx, key, req.query);
      if (isParty(key)) {
        const keyword =
          typeof req.query.keyword === 'string' ? req.query.keyword.trim() : undefined;
        return res.json({
          ...result,
          totals: directoryTotals(
            ctx,
            isPurchase(key),
            keyword,
            req.query.categoryId == null ? undefined : Number(req.query.categoryId),
          ),
        });
      }
      res.json({ ...result, items: withOriginals(ctx, key, result.items) });
    });
    if (!isParty(key)) {
      app.get(route + '/originals', async (req, res) => {
        if (preparing) throw new ApiError(409, 'BUSY', '正在生成压缩包，请稍后重试');
        preparing = true;
        try {
          const { bytes, included, incomplete } = await originalBundle(ctx, key, req.query);
          res.set('X-Original-Files', String(included));
          res.set('X-Incomplete-Records', String(incomplete));
          res.attachment(key + '-originals.zip').send(bytes);
        } finally {
          preparing = false;
        }
      });
    }
    app.get(route + '/sheet', async (req, res) => {
      sendXlsx(
        res,
        await exportSheet(ctx, key, req.query, req.query.template === '1'),
        key + '.xlsx',
      );
    });
    app.post(route + '/import/preview', upload(4 * 1024 * 1024), (req, res) =>
      isPaymentTarget(key)
        ? importPayments(req, res, key, true)
        : previewSheet(req, res, key, true),
    );
    app.post(route + '/import', upload(4 * 1024 * 1024, 3), async (req, res) => {
      if (!req.file) throw new ApiError(400, 'SHEET', '请上传表格');
      if (Object.keys(req.body).length)
        return isPaymentTarget(key)
          ? importPayments(req, res, key, false)
          : previewSheet(req, res, key, false);
      const user = optionalAuthOf(res)!;
      const rows = await importSheet(ctx, key, req.file.buffer);
      assertWriter(ctx, req, user.id);
      const result = submitRecord(
        ctx,
        req,
        res,
        side,
        'batch',
        { key, rows: rows.map((r) => r.input) },
        () => {
          for (const { line, input } of rows) {
            try {
              const created = save(ctx, key, input);
              audit(ctx, user.id, 'import:' + key, created.id);
            } catch (e) {
              if (e instanceof ApiError)
                throw new ApiError(e.status, e.code, `第 ${line} 行，${e.message}。整批未写入`);
              throw e;
            }
          }
          return { count: rows.length };
        },
      );
      res.status(201).json(result);
    });
    app.get(route + '/:id', (req, res) => {
      const id = parsePositiveInt(req.params.id, '编号');
      const row = detail(ctx, key, id);
      if (!isParty(key))
        return res.json({
          ...row,
          originalVersion: originalVersion(key, row),
          ...documentInfo(ctx, key, id, row),
          importSource: isPaymentTarget(key) ? importSource(ctx, key, id) : undefined,
        });
      res.json(row);
    });
    if (!isParty(key))
      app.post(route + '/:id/original', upload(MAX_ATTACHMENT_SIZE, 2), (req, res) => {
        const user = optionalAuthOf(res)!;
        assertWriter(ctx, req, user.id);
        const id = parsePositiveInt(req.params.id, '单据编号');
        const replaceId =
          req.body?.replaceId == null
            ? undefined
            : parsePositiveInt(req.body.replaceId, '失效原件编号');
        const file = req.file;
        if (!file) throw new ApiError(400, 'FILE', '请选择要补传的原件');
        const info = attachment(file);
        const version = req.body?.originalVersion;
        if (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))
          throw new ApiError(409, 'CHANGED', '请重新打开单据核对后补传');
        const result = submitRecord(
          ctx,
          req,
          res,
          side,
          op,
          { key, originalFor: id, version, replaceId, file: info },
          () => {
            if (originalVersion(key, detail(ctx, key, id)) !== version)
              throw new ApiError(409, 'CHANGED', '单据已变化，请重新打开并核对后补传');
            return supplement(ctx, key, id, user.id, file, replaceId);
          },
        );
        res.status(201).json(result);
      });
    const write = (req: Request, res: Response) => {
      const input = parseInput(
        key,
        req.is('multipart/form-data') ? JSON.parse(req.body.payload) : req.body,
      );
      const user = optionalAuthOf(res)!;
      assertWriter(ctx, req, user.id);
      const id = req.method === 'PUT' ? parsePositiveInt(req.params.id, '编号') : undefined;
      const file = attachment(req.file);
      if (file && isParty(key)) throw new ApiError(400, 'FILE', '此项不接受新增原件');
      const unit = req.get('X-Party-Id');
      const partyId = unit === undefined ? undefined : parsePositiveInt(unit, '往来单位');
      const persist = () => {
        if (partyId !== undefined) {
          const directory = side === 'sales' ? 'customers' : 'suppliers';
          const current = ctx.db
            .prepare('SELECT name FROM ' + directory + ' WHERE id=?')
            .get(partyId);
          if (!current || !('party' in input) || current.name !== input.party)
            throw new ApiError(409, 'CHANGED', '单位档案已发生变化，请刷新台账后再登记');
        }
        if (file && id && op === 'payment') {
          const existing = detail(ctx, key, id);
          if ('attachment' in existing && existing.attachment)
            throw new ApiError(409, 'FILE', '该流水已有凭证，请在详情中核对');
        }
        const stored = req.file ? saveTempAttachment(ctx, req.file, user.id) : undefined;
        const row = save(ctx, key, input, id, stored?.id);
        if (stored && getAttachmentRow(ctx, stored.id).entity_type === 'temp')
          deleteAttachment(ctx, stored.id);
        audit(ctx, user.id, (id ? 'update:' : 'create:') + key, row.id);
        if (id && stored && op === 'payment') {
          ctx.db
            .prepare(
              'INSERT INTO original_repairs(target,record_id,user_id,attachment_id,created_at) VALUES(?,?,?,?,?)',
            )
            .run(key, row.id, user.id, stored.id, ctx.now().toISOString());
          audit(ctx, user.id, 'supplement:' + key, row.id);
        }
        if (!id && 'party' in input && ('amountCents' in input || 'amountInclTaxCents' in input)) {
          const unitId = Number(
            'customerId' in row ? row.customerId : 'supplierId' in row ? row.supplierId : 0,
          );
          const stats = (side === 'purchase' ? supplierStats : customerStats)(ctx, [unitId]).get(
            unitId,
          );
          if (stats) {
            const payment = 'amountCents' in input ? input.amountCents : 0;
            const billed =
              'amountInclTaxCents' in input
                ? input.amountInclTaxCents * (input.invoiceStatus === 'red' ? -1 : 1)
                : 0;
            const receipt = {
              party: input.party,
              ...stats,
              beforeInvoiceCents: stats.invoiceCents - billed,
              beforePaidCents: stats.paidCents - payment,
            };
            ctx.db
              .prepare(
                'INSERT INTO registration_snapshots(target,record_id,party_id,receipt,created_at) VALUES(?,?,?,?,?)',
              )
              .run(key, row.id, unitId, JSON.stringify(receipt), ctx.now().toISOString());
            return { ...row, receipt };
          }
        }
        return row;
      };
      const result = id
        ? withTransaction(ctx, persist)
        : submitRecord(ctx, req, res, side, op, { key, input, file, partyId }, persist);
      res.status(id ? 200 : 201).json(result);
    };
    app.post(route, upload(MAX_ATTACHMENT_SIZE), write);
    app.put(route + '/:id', upload(MAX_ATTACHMENT_SIZE), write);
    app.delete(route + '/:id', (req, res) => {
      const id = parsePositiveInt(req.params.id, '编号');
      withTransaction(ctx, () => {
        remove(ctx, key, id);
        audit(ctx, optionalAuthOf(res)!.id, (op === 'invoice' ? 'void:' : 'delete:') + key, id);
      });
      res.sendStatus(204);
    });
  }
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: '接口不存在' });
  });
  app.use(
    '/assets',
    express.static(path.join(web, 'assets'), { redirect: false, index: false, dotfiles: 'deny' }),
  );
  const pages = [
    '/',
    '/index.html',
    '/login',
    '/setup',
    '/change-password',
    '/invoices',
    '/payments',
    '/customers',
    '/customers/ledger',
    '/reports',
    '/categories',
    '/settings',
    '/purchase',
    '/purchase/invoices',
    '/purchase/payments',
    '/purchase/suppliers',
    '/purchase/suppliers/ledger',
    '/purchase/reports',
    '/purchase/categories',
    '/purchase/settings',
  ];
  app.get(pages, (_req, res) =>
    res.sendFile('index.html', { root: web, cacheControl: false, dotfiles: 'allow' }),
  );
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
    if (err instanceof ZodError)
      return res.status(400).json({ error: '请核对必填项、日期和金额格式' });
    if (err instanceof multer.MulterError || err instanceof SyntaxError)
      return res.status(400).json({ error: '文件过大或数据格式不正确' });
    if ((err as { status?: number })?.status === 413)
      return res.status(413).json({ error: '请求过大' });
    console.error('请求处理失败', (err as { code?: string })?.code);
    res.status(500).json({ error: '操作未完成，请核对记录或查看服务日志' });
  });
  ctx.db.prepare('DELETE FROM business_receipts WHERE expires_at<=?').run(Date.now());
  return { app, ctx };
}
