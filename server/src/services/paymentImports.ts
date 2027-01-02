import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  evaluatePaymentSheet,
  type PaymentTarget,
  type PaymentRow,
  type PaymentRule,
} from '../../../shared/paymentRules.js';
import type { AppContext } from '../db/index.js';
import { ApiError } from '../lib/http.js';
import { readSheet } from '../lib/ledgerSheet.js';

import { requestHash } from './idempotency.js';
import { submitRecord } from './submission.js';

export function isPaymentTarget(key: string): key is PaymentTarget {
  return key === 'payments' || key === 'purchase-payments';
}

const options = z
  .object({
    rule: z.string().max(32768).optional(),
    previewId: z.string().max(100).optional(),
    acceptWarnings: z.literal('1').optional(),
  })
  .strict();

function evaluate(
  key: PaymentTarget,
  source: Awaited<ReturnType<typeof readSheet>>,
  text?: string,
) {
  try {
    const rule = text === undefined ? undefined : JSON.parse(text.replace(/^\uFEFF/, ''));
    if (text !== undefined && (!rule || typeof rule !== 'object' || Array.isArray(rule)))
      throw new ApiError(400, 'RULE', '请选择有效的 JSON 模板');
    return evaluatePaymentSheet(key, source.headers, source.rows, rule);
  } catch (err) {
    if (err instanceof SyntaxError || err instanceof z.ZodError)
      throw new ApiError(400, 'RULE', '模板无效，请核对 JSON 格式、版本和必填字段');
    throw new ApiError(400, 'RULE', err instanceof Error ? err.message : '模板无效');
  }
}

// Only the affected units and potential duplicates can invalidate this preview.
function inspectRows(ctx: AppContext, key: PaymentTarget, rows: PaymentRow[]) {
  const purchase = key === 'purchase-payments';
  const partyQuery = ctx.db.prepare(
    `SELECT id,updated_at FROM ${purchase ? 'suppliers' : 'customers'} WHERE name=?`,
  );
  const matches = ctx.db
    .prepare(`SELECT count(*) AS n,max(id) AS id FROM ${purchase ? 'purchase_payments' : 'payments'}
    WHERE ${purchase ? 'supplier_id' : 'customer_id'}=? AND paid_at=? AND amount_cents=?`);
  const seen = new Map<string, number>();
  const units = new Map<string, ReturnType<typeof partyQuery.get>>();
  const warnings: { line: number; field: string; message: string }[] = [];
  const prior = [];
  let amountCents = 0;
  for (const row of rows) {
    amountCents += row.amountCents;
    if (!Number.isSafeInteger(amountCents))
      throw new ApiError(400, 'LIMIT', '合计金额过大，请拆分表格');
    const identity = JSON.stringify([row.party, row.paidAt, row.amountCents]);
    const first = seen.get(identity);
    if (first) {
      warnings.push({
        line: row.line,
        field: 'amountCents',
        message: `与表内第 ${first} 行同单位、同日、同金额，请确认是不同流水`,
      });
      continue;
    }
    seen.set(identity, row.line);
    if (!units.has(row.party)) units.set(row.party, partyQuery.get(row.party));
    const unit = units.get(row.party);
    if (!unit) continue;
    const match = matches.get(unit.id, row.paidAt, row.amountCents)!;
    if (match.n) {
      prior.push([row.line, match.n, match.id]);
      warnings.push({
        line: row.line,
        field: 'amountCents',
        message: `台账已有 ${match.n} 笔同单位、同日、同金额的流水（#${match.id}），请核实`,
      });
    }
  }
  const newParties = [...units].filter(([, unit]) => !unit).map(([name]) => name);
  return { newParties, warnings, amountCents, state: requestHash([[...units], prior]) };
}

export interface ImportBatch {
  key: PaymentTarget;
  batchId: string;
  userId: number;
  sheet: string;
  fileHash: string;
  rule: PaymentRule;
  ruleHash: string;
  count: number;
  amountCents: number;
}
export interface PaymentImportHost {
  review?: (
    source: Awaited<ReturnType<typeof readSheet>>,
    result: ReturnType<typeof evaluatePaymentSheet>,
  ) => void;
  authorize: (req: Request, userId: number, key: PaymentTarget) => boolean;
  begin: (info: ImportBatch) => (row: PaymentRow) => number;
}

// No workbook, row data or template is kept between preview and confirmation.
export function paymentImports(ctx: AppContext, host: PaymentImportHost) {
  const secret = randomBytes(32);
  return async (req: Request, res: Response, key: PaymentTarget, preview: boolean) => {
    if (!req.file) throw new ApiError(400, 'SHEET', '请上传收付款表格');
    const opts = options.parse(req.body);
    const userId = Number(res.locals.auth.id);
    const fileHash = createHash('sha256').update(req.file.buffer).digest('hex');
    const source = await readSheet(req.file.buffer, true);
    const result = evaluate(key, source, opts.rule);
    const canAddParty = host.authorize(req, userId, key);
    host.review?.(source, result);
    const rule = result.rule;
    const rows = result.rows;
    const valid = !!rule && result.issues.length === 0 && rows.length === source.rows.length;
    const intention = { key, fileHash, ruleHash: requestHash(opts.rule ?? null) };
    const sign = (expires: number, state: string) =>
      expires +
      '.' +
      createHmac('sha256', secret)
        .update(JSON.stringify([userId, intention, expires, state, rule, rows]))
        .digest('hex');
    if (preview) {
      const { state, ...summary } = inspectRows(ctx, key, rows);
      res.json({
        ...result,
        ...summary,
        headers: source.headers,
        count: rows.length,
        previewId: valid ? sign(Date.now() + 20 * 60 * 1000, state) : null,
      });
      return;
    }
    if (!req.get('Idempotency-Key') || !opts.previewId)
      throw new ApiError(400, 'PREVIEW', '请先预览，并使用同一请求编号确认导入');
    const token = opts.previewId;
    const side = key === 'payments' ? 'sales' : 'purchase';
    // Replay must precede the duplicate scan. A successful first attempt changes the ledger itself.
    const response = submitRecord(
      ctx,
      req,
      res,
      side,
      'batch',
      { ...intention, previewId: token },
      () => {
        if (!valid || !rule) throw new ApiError(409, 'PREVIEW', '请修正表格并重新预览');
        const { state, warnings, amountCents, newParties } = inspectRows(ctx, key, rows);
        const expires = Number(token.split('.')[0]);
        if (
          !Number.isSafeInteger(expires) ||
          expires <= Date.now() ||
          sign(expires, state) !== token
        )
          throw new ApiError(
            409,
            'PREVIEW',
            '预览已过期，或表格、模板、相关账目已变化，请重新预览',
          );
        if (warnings.length && opts.acceptWarnings !== '1')
          throw new ApiError(409, 'WARNINGS', '请先核实并确认疑似重复的流水');
        const batchId = randomUUID();

        if (newParties.length && !canAddParty)
          throw new ApiError(403, 'PARTY', '表格包含新单位，请先由有权限的同事建档后再预览');
        const record = host.begin({
          key,
          batchId,
          userId,
          sheet: source.sheet,
          fileHash,
          rule,
          ruleHash: requestHash(rule),
          count: rows.length,
          amountCents,
        });
        const records = rows.map(({ line, ...values }) => {
          try {
            const id = record({ line, ...values });
            return { line, id, party: values.party, amountCents: values.amountCents };
          } catch (err) {
            if (err instanceof ApiError || err instanceof z.ZodError)
              throw new ApiError(
                400,
                'BAD_ROW',
                `第 ${line} 行，${err instanceof ApiError ? err.message : '请核对必填项、日期和金额'}。整批未写入`,
              );
            throw err;
          }
        });
        return { batchId, count: rows.length, amountCents, records };
      },
    );
    res.status(201).json(response);
  };
}
