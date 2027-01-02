import { createHmac, randomBytes, randomUUID, createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { assertWriter, optionalAuthOf } from './auth/http/gate.js';
import type { AppContext } from './db/index.js';
import { ApiError } from './lib/http.js';
import { readSheet } from './lib/ledgerSheet.js';
import { submitRecord } from './services/submission.js';
import { audit, isParty, isPurchase, parseInput, save, type Resource } from './records.js';
import { columns, parseRow, types, sheetCatalog, classificationColumns } from './sheets.js';

const options = z
  .object({
    mapping: z.string().optional(),
    previewId: z.string().max(100).optional(),
  })
  .strict();

const normalize = (name: string) => name.normalize('NFKC').replace(/\s+/g, '');
function mappings(key: Resource, headers: string[], mapping?: string) {
  const party = isParty(key);
  const units = isPurchase(key)
    ? ['供应商', '供应商名称', '销方名称', '销售方名称']
    : ['客户', '客户名称', '购方名称', '购买方名称'];
  const aliases = party
    ? [
        ['单位名称', ...units],
        ['纳税人识别号', '统一社会信用代码'],
        ['联系人姓名'],
        ['联系电话', '手机号'],
        ['说明'],
      ]
    : [
        ['单位名称', ...units],
        ['开票时间'],
        ['票号', '发票号', '数电票号码'],
        ['票据代码'],
        ['价税合计', '价税合计(小写)', '含税金额', '含税金额(元)'],
        ['税率'],
        ['票种', '发票类型'],
        ['发票状态'],
        ['说明'],
      ];
  const required = party ? [0] : [0, 1, 2, 4, 5];
  const labels = columns(key);
  const extras = classificationColumns(key);
  if (
    headers.some((h) => extras.includes(normalize(h)) || ['分类', '标签'].includes(normalize(h)))
  ) {
    labels.push(...extras);
    aliases.push(['分类'], ['标签']);
  }
  const selected =
    mapping === undefined
      ? null
      : z
          .array(
            z
              .number()
              .int()
              .min(-1)
              .max(headers.length - 1),
          )
          .length(labels.length)
          .parse(JSON.parse(mapping));
  const issues: { line: number; message: string }[] = [];
  const used = new Set<number>();
  const fields = labels.map((label, i) => {
    const names = [label, ...aliases[i]].map(normalize);
    const matches = headers.flatMap((h, j) => (names.includes(normalize(h)) ? [j] : []));
    const index = selected ? selected[i] : matches.length === 1 ? matches[0] : -1;
    if (!selected && matches.length > 1)
      issues.push({ line: 1, message: label + ' 匹配到多列，请手动选择' });
    else if (index < 0 && required.includes(i))
      issues.push({ line: 1, message: '请选择对应「' + label + '」的列' });
    else if (index >= 0 && used.has(index))
      issues.push({ line: 1, message: label + ' 与其他字段重复使用同一列' });
    if (index >= 0) used.add(index);
    return { label, index, required: required.includes(i) };
  });
  const ignored = headers.filter((_, i) => !used.has(i)).map((h) => h || '空白表头');
  return { fields, ignored, issues };
}

function parseMapped(key: Resource, row: string[], formats: string[]) {
  const party = isParty(key);
  if (formats[0] !== 'text') throw Error('单位名称请使用文本');
  if (!row[0]) throw Error(party ? '请填写单位名称' : '请填写往来单位');
  for (const i of party ? [1] : [2, 3])
    if (formats[i] !== 'text')
      throw Error(columns(key)[i] + '须为文本，请从原件核对完整编号及前导零');
  if (!party) {
    if (formats[1] === 'percent') throw Error('请选择正确的开票日期列');
    if (!row[2]) throw Error('请填写发票号码');
    if (
      !/^-?(?:[¥￥])?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(row[4]) ||
      formats[4] === 'percent'
    )
      throw Error('价税合计请填人民币元，最多两位小数');
    if (formats[5] === 'percent') {
      const bp = Number(row[5]) * 10000;
      if (Math.abs(bp - Math.round(bp)) > 1e-7) throw Error('税率百分值最多两位小数');
      row[5] = String(Math.round(bp) / 100);
    } else row[5] = row[5].replace(/[%％]$/, '').trim();
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(row[5]) || Number(row[5]) > 100)
      throw Error('税率请填 0 到 100 之间的百分值，如 13 或 13%');
    if (row[6] && !types.includes(row[6])) throw Error('类型请填普通发票、专用发票或其他发票');
  }
  return parseInput(key, parseRow(key, row));
}

type Parsed = { line: number; input: ReturnType<typeof parseInput> };
function inspect(ctx: AppContext, key: Resource, rows: Parsed[]) {
  const purchase = isPurchase(key);
  const lookup = ctx.db.prepare(
    'SELECT id FROM ' + (purchase ? 'suppliers' : 'customers') + ' WHERE name=?',
  );
  const invoice = ctx.db.prepare(
    `SELECT id FROM ${purchase ? 'purchase_' : ''}invoices WHERE invoice_no=? AND ifnull(invoice_code,'')=?`,
  );
  const units = new Map<string, number>();
  const first = new Map<string, number>();
  const issues: { line: number; message: string }[] = [];
  let amountCents = 0;
  for (const { line, input } of rows) {
    const name = 'name' in input ? input.name : input.party;
    if (!units.has(name)) units.set(name, Number(lookup.get(name)?.id ?? 0));
    const bill = 'invoiceNo' in input;
    const id = bill ? JSON.stringify([input.invoiceNo, input.invoiceCode || '']) : name;
    const title = bill ? '发票号码和代码' : '单位名称';
    if (first.has(id)) issues.push({ line, message: `${title}与第 ${first.get(id)} 行重复` });
    else first.set(id, line);
    const existing = bill
      ? invoice.get(input.invoiceNo, input.invoiceCode || '')?.id
      : units.get(name);
    if (existing) issues.push({ line, message: `${title}已登记，请核对 #${existing}` });
    if (bill) amountCents += input.amountInclTaxCents * (input.invoiceStatus === 'red' ? -1 : 1);
    if (!Number.isSafeInteger(amountCents))
      throw new ApiError(400, 'LIMIT', '合计金额过大，请分批导入');
  }
  const newParties = [...units].filter(([, id]) => !id).map(([name]) => name);
  return { issues, amountCents, newParties, state: [...units] };
}

// The server signs the reviewed inputs and matching parties, and keeps no uploaded workbook.
export function sheetPreviews(ctx: AppContext) {
  const secret = randomBytes(32);
  return async (req: Request, res: Response, key: Resource, preview: boolean) => {
    if (!req.file) throw new ApiError(400, 'SHEET', '请选择一份 XLSX 表格');
    const opts = options.parse(req.body);
    const user = optionalAuthOf(res)!;
    const source = await readSheet(req.file.buffer, true, true);
    assertWriter(ctx, req, user.id);
    const { fields, ignored, issues } = mappings(key, source.headers, opts.mapping);
    const rows: Parsed[] = [];
    const catalog = sheetCatalog(ctx);
    const first = columns(key).length;
    if (!issues.length)
      for (const { line, cells, formats } of source.rows) {
        try {
          const values = fields.map(({ index }) => cells[index] ?? '');
          const kinds = fields.map(({ index }) => formats?.[index] ?? 'text');
          const parsed = parseMapped(key, values, kinds);
          const extra = catalog.parse(values[first], values[first + 1]);
          rows.push({ line, input: parseInput(key, { ...parsed, ...extra }) });
        } catch (error) {
          const issue = error instanceof z.ZodError ? error.issues[0] : null;
          const message = issue
            ? issue.path[0] === 'issueDate'
              ? '请核对开票日期'
              : issue.path[0] === 'amountInclTaxCents'
                ? '金额不能为零或超出范围'
                : '请核对必填项和文字长度'
            : error instanceof Error
              ? error.message
              : '请核对本行';
          issues.push({ line, message });
        }
      }
    const intent = {
      key,
      fileHash: createHash('sha256').update(req.file.buffer).digest('hex'),
      mapping: opts.mapping,
    };
    const sign = (expires: number, state: unknown) =>
      expires +
      '.' +
      createHmac('sha256', secret)
        .update(JSON.stringify([user.id, intent, expires, fields, rows, state]))
        .digest('hex');
    if (preview) {
      const summary = inspect(ctx, key, rows);
      issues.push(...summary.issues);
      return res.json({
        fields,
        headers: source.headers,
        ignored,
        issues,
        warnings: [],
        rows: rows.map(({ line, input }) => ({ line, ...input })),
        count: rows.length,
        amountCents: summary.amountCents,
        newParties: summary.newParties,
        previewId: issues.length ? null : sign(Date.now() + 1200000, summary.state),
      });
    }
    const token = opts.previewId;
    if (!token || !req.get('Idempotency-Key'))
      throw new ApiError(400, 'PREVIEW', '请先预览后再确认');
    const result = submitRecord(
      ctx,
      req,
      res,
      isPurchase(key) ? 'purchase' : 'sales',
      'batch',
      { ...intent, previewId: token },
      () => {
        const summary = inspect(ctx, key, rows);
        const expires = Number(token.split('.')[0]);
        if (
          issues.length ||
          summary.issues.length ||
          !Number.isSafeInteger(expires) ||
          expires <= Date.now() ||
          token !== sign(expires, summary.state)
        )
          throw new ApiError(409, 'PREVIEW', '表格或相关档案已变化，或预览已过期。请重新预览');
        const records = rows.map(({ line, input }) => {
          const { id } = save(ctx, key, input);
          audit(ctx, user.id, 'import:' + key, id);
          return {
            line,
            id,
            party: 'name' in input ? input.name : input.party,
            amountCents:
              'invoiceNo' in input
                ? input.amountInclTaxCents * (input.invoiceStatus === 'red' ? -1 : 1)
                : undefined,
          };
        });
        return {
          batchId: randomUUID(),
          count: rows.length,
          amountCents: summary.amountCents,
          records,
        };
      },
    );
    res.status(201).json(result);
  };
}
