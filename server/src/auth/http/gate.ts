import type { Express, Response, Request } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../db/index.js';
import { withTransaction } from '../../db/index.js';
import { hashPassword, verifyPassword } from '../passwords.js';
import { ApiError } from '../../lib/http.js';

export type Account = { id: number; name: string; role: 'admin' | 'editor' | 'reader' };
export const optionalAuthOf = (res: Response): Account | undefined => res.locals.auth;
const credentials = z.object({
  name: z.string().trim().min(1).max(50),
  password: z.string().min(10).max(128),
});
const digest = (v: string) => createHash('sha256').update(v).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const equal = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
function session(req: Request) {
  const prefix = req.app.locals.sessionName + '=';
  const value = req.headers.cookie
    ?.split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith(prefix));
  return digest(value?.slice(prefix.length) ?? '');
}
function requireAdmin(res: Response) {
  if (optionalAuthOf(res)?.role !== 'admin')
    throw new ApiError(403, 'ADMIN_ONLY', '仅管理员可操作');
}
export function setupRequired(ctx: AppContext) {
  return !ctx.db.prepare('SELECT 1 FROM users LIMIT 1').get();
}

// 上传与解析期间，会话可能被撤销。
export function assertWriter(ctx: AppContext, req: Request, userId: number) {
  if (
    !ctx.db
      .prepare(
        `SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.digest=? AND s.expires>? AND u.id=? AND u.enabled=1 AND u.role!='reader'`,
      )
      .get(session(req), Date.now(), userId)
  )
    throw new ApiError(403, 'ROLE', '会话或权限已变化，请重新登录');
}

export function auth(app: Express, ctx: AppContext, setupCode?: string, demo = false) {
  const cookieName = demo ? 'community_demo' : 'community_session';
  app.locals.sessionName = cookieName;
  const { db } = ctx;
  const failures = new Map<string, { attempts: number; end: number }>();
  const lifetime = 12 * 60 * 60 * 1000;
  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && req.get('X-Ledger') !== 'community')
      throw new ApiError(403, 'HEADER', '请求缺少确认标识');
    res.locals.auth = db
      .prepare(
        'SELECT id,name,role FROM users JOIN sessions ON users.id=sessions.user_id WHERE sessions.digest=? AND expires>? AND enabled=1',
      )
      .get(session(req), Date.now());
    next();
  });
  app.get('/api/session', (_req, res) => {
    const setup = setupRequired(ctx);
    res.json({ setup, codeRequired: setup && !!setupCode, user: optionalAuthOf(res) ?? null });
  });
  app.post(['/api/setup', '/api/login'], async (req, res) => {
    const setup = req.path.toLowerCase() === '/api/setup';
    const address = req.socket.remoteAddress ?? '';
    const now = Date.now();
    for (const [k, v] of failures) if (v.end <= now) failures.delete(k);
    const limit = failures.get(address) ?? { attempts: 0, end: now + 600000 };
    if (++limit.attempts > 15) throw new ApiError(429, 'RATE', '尝试次数过多，稍后重试');
    failures.set(address, limit);
    const input = credentials.parse(req.body);
    if (setup) {
      if (setupCode && !equal(setupCode, String(req.body.code ?? '')))
        throw new ApiError(403, 'SETUP_CODE', '请检查启动终端中的初始化码');
      const password = await hashPassword(input.password);
      withTransaction(ctx, () => {
        if (!setupRequired(ctx)) throw new ApiError(409, 'EXISTS', '已完成初始化');
        db.prepare("INSERT INTO users(name,password,role) VALUES(?,?,'admin')").run(
          input.name,
          password,
        );
      });
    }
    const account = db
      .prepare('SELECT id,password FROM users WHERE name=? AND enabled=1')
      .get(input.name);
    if (!account) await hashPassword(input.password);
    if (!account || !(await verifyPassword(input.password, String(account.password))))
      throw new ApiError(401, 'LOGIN', '用户名或密码不正确');
    const user = db
      .prepare('SELECT id,name,role FROM users WHERE id=? AND password=? AND enabled=1')
      .get(account.id, account.password);
    if (!user) throw new ApiError(401, 'LOGIN', '请重新登录');
    failures.delete(address);
    const raw = token();
    db.prepare('DELETE FROM sessions WHERE expires<=? OR digest=?').run(now, session(req));
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(raw), user.id, now + lifetime);
    res.cookie(cookieName, raw, {
      httpOnly: true,
      sameSite: 'strict',
      secure: !demo && process.env.COMMUNITY_SECURE_COOKIE === '1',
      maxAge: lifetime,
      path: '/',
    });
    res.json(user);
  });
  app.post('/api/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE digest=?').run(session(req));
    res.clearCookie(cookieName, { path: '/' }).sendStatus(204);
  });
  app.use('/api', (req, res, next) => {
    const account = optionalAuthOf(res);
    if (!account) throw new ApiError(401, 'AUTH', '请先登录');
    if (
      !['GET', 'HEAD'].includes(req.method) &&
      account.role === 'reader' &&
      req.path !== '/password'
    )
      throw new ApiError(403, 'READ_ONLY', '当前账号仅可查看和下载');
    next();
  });
  app.post('/api/password', async (req, res) => {
    const { id } = optionalAuthOf(res)!;
    const { current, password } = z
      .object({ current: z.string().max(128), password: credentials.shape.password })
      .parse(req.body);
    const old = db.prepare('SELECT password FROM users WHERE id=?').get(id)!;
    if (!(await verifyPassword(current, String(old.password))))
      throw new ApiError(403, 'PASSWORD', '原密码不正确');
    const next = await hashPassword(password);
    withTransaction(ctx, () => {
      if (
        !db
          .prepare('UPDATE users SET password=? WHERE id=? AND password=? AND enabled=1')
          .run(next, id, old.password).changes
      )
        throw new ApiError(409, 'CHANGED', '账号已变更');
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    });
    res.sendStatus(204);
  });
  app.get('/api/users', (_req, res) => {
    requireAdmin(res);
    res.json(db.prepare('SELECT id,name,role,enabled FROM users ORDER BY id').all());
  });
  app.post('/api/users', async (req, res) => {
    requireAdmin(res);
    const input = credentials.extend({ role: z.enum(['editor', 'reader']) }).parse(req.body);
    const password = await hashPassword(input.password);
    if (
      !db
        .prepare('INSERT OR IGNORE INTO users(name,password,role) VALUES(?,?,?)')
        .run(input.name, password, input.role).changes
    )
      throw new ApiError(409, 'EXISTS', '账号已存在');
    res.sendStatus(201);
  });
  app.patch('/api/users/:id', (req, res) => {
    requireAdmin(res);
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const enabled = z.boolean().parse(req.body.enabled);
    withTransaction(ctx, () => {
      if (
        !db
          .prepare("UPDATE users SET enabled=? WHERE id=? AND role!='admin'")
          .run(Number(enabled), id).changes
      )
        throw new ApiError(404, 'USER', '成员不存在');
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    });
    res.sendStatus(204);
  });
}
