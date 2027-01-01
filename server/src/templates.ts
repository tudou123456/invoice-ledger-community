import type { Express, Response } from 'express';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { type AppContext, withTransaction } from './db/index.js';
import { optionalAuthOf } from './auth/http/gate.js';
import { ApiError } from './lib/http.js';
import { audit } from './records.js';
import { readTemplate, targetOf, describeTemplate } from './templateRules.js';

function admin(res: Response) {
  const user = optionalAuthOf(res);
  if (user?.role !== 'admin') throw new ApiError(403, 'ADMIN_ONLY', '仅管理员可维护模板');
  return user.id;
}
function inspect(raw: unknown) {
  if (!raw || Buffer.byteLength(JSON.stringify(raw)) > 32768)
    throw new ApiError(400, 'LIMIT', '请选择 32 KB 以内的模板');
  try {
    const template = readTemplate(raw);
    // 手调列导出的模板使用公共默认编号。按规则内容区分不同格式，避免相互覆盖。
    if (template.kind === 'import-map' && template.id === 'local.' + template.target) {
      const code = createHash('sha256').update(JSON.stringify(template)).digest('hex').slice(0, 12);
      template.id += '.' + code;
      if (template.title.length <= 92) template.title += ' · ' + code.slice(0, 5);
      return readTemplate(template);
    }
    return template;
  } catch (e) {
    throw new ApiError(400, 'TEMPLATE', e instanceof Error ? e.message : '模板无法识别');
  }
}
export function registerTemplates(app: Express, ctx: AppContext) {
  const db = ctx.db;
  const rows = (all: boolean) =>
    db
      .prepare(
        "SELECT row_id AS rowId,template_id AS id,version,title,target,active,created_at AS createdAt,json_extract(content,'$.side') AS side FROM local_templates" +
          (all ? '' : ' WHERE active=1') +
          ' ORDER BY row_id DESC',
      )
      .all();
  app.get('/api/templates', (_req, res) => {
    const all = optionalAuthOf(res)?.role === 'admin';
    res.json({
      items: rows(all).filter(
        (row) =>
          optionalAuthOf(res)?.role !== 'reader' ||
          ['unit-report', 'original-check'].includes(String(row.target)),
      ),
    });
  });
  app.get('/api/templates/:id', (req, res) => {
    const row = db
      .prepare('SELECT active,content,target FROM local_templates WHERE row_id=?')
      .get(z.coerce.number().positive().int().parse(req.params.id));
    const role = optionalAuthOf(res)?.role;
    if (
      !row ||
      (!row.active && role !== 'admin') ||
      (role === 'reader' && !['unit-report', 'original-check'].includes(String(row.target)))
    )
      throw new ApiError(404, 'RULE', '模板未启用或不存在');
    res.json(readTemplate(JSON.parse(String(row.content))));
  });
  app.post('/api/templates/preview', (req, res) => {
    admin(res);
    const t = inspect(req.body);
    const prev = db
      .prepare(
        'SELECT content FROM local_templates WHERE template_id=? ORDER BY active DESC,row_id DESC LIMIT 1',
      )
      .get(t.id);
    const prior = prev && readTemplate(JSON.parse(String(prev.content)));
    res.json({
      title: t.title,
      id: t.id,
      version: t.version,
      fields: describeTemplate(t),
      previous: prior ? { version: prior.version, fields: describeTemplate(prior) } : null,
      checks: t.kind === 'import-map' ? (req.body.examples?.length ?? 0) : 0,
    });
  });
  app.post('/api/templates', (req, res) => {
    const uid = admin(res);
    const t = inspect(req.body);
    const rowId = withTransaction(ctx, () => {
      const known = db
        .prepare('SELECT target,version FROM local_templates WHERE template_id=?')
        .all(t.id);
      if (known.some((row) => row.version === t.version))
        throw new ApiError(409, 'DUPLICATE', '此版本已安装，修改后请更新版本号');
      if (known.some((row) => row.target !== targetOf(t)))
        throw new ApiError(409, 'TARGET', '同一模板不能更换用途');
      if (Number(db.prepare('SELECT count(*) AS n FROM local_templates').get()?.n) >= 300)
        throw new ApiError(400, 'LIMIT', '本账本已保存 300 个版本，请先移除不用的版本');
      const id = Number(
        db
          .prepare(
            'INSERT INTO local_templates(template_id,version,title,target,content,created_at,created_by) VALUES(?,?,?,?,?,?,?)',
          )
          .run(
            t.id,
            t.version,
            t.title,
            targetOf(t),
            JSON.stringify(t),
            ctx.now().toISOString(),
            uid,
          ).lastInsertRowid,
      );
      audit(ctx, uid, 'install:template', id);
      return id;
    });
    res.status(201).json({ rowId, active: false });
  });
  app.post('/api/templates/:id/status', (req, res) => {
    const uid = admin(res);
    const action = z
      .object({ action: z.enum(['enable', 'disable', 'remove']) })
      .strict()
      .parse(req.body).action;
    const id = z.coerce.number().int().positive().safe().parse(req.params.id);
    withTransaction(ctx, () => {
      const row = db.prepare('SELECT * FROM local_templates WHERE row_id=?').get(id);
      if (!row) throw new ApiError(404, 'TEMPLATE', '此版本不存在');
      if (action === 'remove') {
        if (row.active) throw new ApiError(409, 'ACTIVE', '请先停用要移除的版本');
        db.prepare('DELETE FROM local_templates WHERE row_id=?').run(id);
      } else {
        if (action === 'enable') {
          readTemplate(JSON.parse(String(row.content)));
          db.prepare('UPDATE local_templates SET active=0 WHERE template_id=?').run(
            row.template_id,
          );
        }
        db.prepare('UPDATE local_templates SET active=? WHERE row_id=?').run(
          action === 'enable' ? 1 : 0,
          id,
        );
      }
      audit(ctx, uid, action + ':template', id);
    });
    res.json({ items: rows(true) });
  });
}
