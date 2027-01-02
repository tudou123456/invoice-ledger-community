import type { Request, Response } from 'express';
import { optionalAuthOf } from '../auth/http/gate.js';
import { withTransaction, type AppContext } from '../db/index.js';
import { ApiError } from '../lib/http.js';
import { requestHash } from './idempotency.js';

type Operation = 'batch' | 'invoice' | 'party' | 'payment' | 'catalog';
type Side = 'sales' | 'purchase';

// 表单和批量登记共用回执。请求编号代表一次登记意图，同额同日的不同单据仍可分别提交。
export function submitRecord<T>(
  ctx: AppContext,
  req: Request,
  res: Response,
  side: Side,
  operation: Operation,
  input: unknown,
  create: () => T,
): T {
  const key = req.get('Idempotency-Key');
  const userId = optionalAuthOf(res)?.id;
  if (userId && key !== undefined && !/^[a-zA-Z0-9._:-]{1,128}$/.test(key))
    throw new ApiError(400, 'INVALID_REQUEST_KEY', '请求编号格式不正确');
  return withTransaction(ctx, () => {
    if (!userId || !key) return create();
    // 兼容旧批次编号。单笔使用请求编号中不允许的分隔符，避免与旧编号冲突。
    const scopedKey = operation === 'batch' ? key : operation + '/' + key;
    const hash = requestHash(input);
    const now = ctx.now().getTime();
    const existing = ctx.db
      .prepare(
        'SELECT payload_hash,response_json FROM business_receipts WHERE user_id=? AND side=? AND request_key=? AND expires_at>?',
      )
      .get(userId, side, scopedKey, now);
    if (existing) {
      if (existing.payload_hash !== hash)
        throw new ApiError(
          409,
          'IDEMPOTENCY_CONFLICT',
          '此编号已用于其他登记内容，请先核对已保存记录',
        );
      res.setHeader('Idempotency-Replayed', 'true');
      return JSON.parse(String(existing.response_json)) as T;
    }
    const result = create();
    ctx.db
      .prepare(
        'INSERT OR REPLACE INTO business_receipts (user_id,side,request_key,payload_hash,response_json,expires_at) VALUES (?,?,?,?,?,?)',
      )
      .run(userId, side, scopedKey, hash, JSON.stringify(result), now + 86400000);
    return result;
  });
}
