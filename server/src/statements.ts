import type { Express } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { AppContext } from './db/index.js';
import { ApiError, sendXlsx } from './lib/http.js';
import { isValidDate } from './lib/dates.js';
import { PROOF_METHODS } from '../../shared/types.js';

const date = z.string().refine(isValidDate).optional();
const query = z.object({
  partyId: z.coerce.number().int().positive().safe(),
  side: z.enum(['sales', 'purchase']),
  from: date,
  to: date,
});

function statement(ctx: AppContext, input: unknown) {
  const { side, partyId, from, to } = query.parse(input);
  if (from && to && from > to) throw new ApiError(400, 'DATES', '开始日期不能晚于结束日期');
  const purchase = side === 'purchase';
  const owner = purchase ? 'supplier_id' : 'customer_id';
  const prefix = purchase ? 'purchase_' : '';
  const unit = ctx.db
    .prepare('SELECT name FROM ' + (purchase ? 'suppliers' : 'customers') + ' WHERE id=?')
    .get(partyId);
  if (!unit) throw new ApiError(404, 'UNIT', '找不到往来单位');
  const name = String(unit.name);
  const docs = ctx.db.prepare(`
    SELECT issue_date day,0 kind,id,invoice_no info,invoice_status mode,amount_incl_tax_cents cents
      FROM ${prefix}invoices WHERE ${owner}=? AND invoice_status!='void' AND issue_date<=?
    UNION ALL
    SELECT paid_at,1,id,method,method,amount_cents
      FROM ${prefix}payments WHERE ${owner}=? AND paid_at<=?
    ORDER BY day,kind,id`);
  let opening = 0,
    billed = 0,
    paid = 0,
    balance = 0;
  const rows = [];
  const end = to ?? '9999-12-31';
  for (const doc of docs.iterate(partyId, end, partyId, end)) {
    const amount = Number(doc.cents);
    const bill = doc.kind === 0;
    const day = String(doc.day);
    balance += bill ? amount : -amount;
    if (!Number.isSafeInteger(balance))
      throw new ApiError(400, 'LIMIT', '累计差额超出可精确显示的范围');
    if (from && day < from) {
      opening = balance;
      continue;
    }
    if (rows.length >= 20000) throw new ApiError(400, 'LIMIT', '单据超过两万笔，请缩短查询期间');
    if (bill) billed += amount;
    else paid += amount;
    if (!Number.isSafeInteger(billed) || !Number.isSafeInteger(paid))
      throw new ApiError(400, 'LIMIT', '金额合计过大，请缩短查询期间');
    const title = bill
      ? doc.mode === 'red'
        ? '红票'
        : purchase
          ? '收票'
          : '开票'
      : purchase
        ? '付款'
        : '收款';
    const description = bill
      ? String(doc.info)
      : PROOF_METHODS[doc.mode as keyof typeof PROOF_METHODS];
    rows.push({
      id: Number(doc.id),
      kind: bill ? 'invoice' : 'payment',
      day,
      title,
      description,
      billed: bill ? amount : null,
      paid: bill ? null : amount,
      balance,
    });
  }
  return { name, side, from, to, opening, billed, paid, balance, rows };
}

async function workbook(data: ReturnType<typeof statement>) {
  const purchase = data.side === 'purchase';
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('往来对账单', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: {
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:4',
    },
  });
  sheet.columns = [15, 12, 30, 19, 19, 19].map((width) => ({ width }));
  for (const index of [4, 5, 6]) sheet.getColumn(index).numFmt = '#,##0.00;[Red]-#,##0.00';
  function line(text: string) {
    const row = sheet.addRow([text]);
    sheet.mergeCells(row.number, 1, row.number, 6);
    return row;
  }
  const heading = line((purchase ? '采购' : '销售') + '往来对账单 · ' + data.name);
  heading.font = { size: 15, bold: true };
  heading.height = 27;
  line((data.from ?? '最早记录') + ' 至 ' + (data.to ?? '最新记录') + '    金额单位  人民币元');
  sheet.addRow(['期初差额', '', '', '', '', data.opening / 100]);
  const cols = sheet.addRow([
    '日期',
    '类型',
    '发票号码或方式',
    purchase ? '收票' : '开票',
    purchase ? '付款' : '收款',
    '累计差额',
  ]);
  cols.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cols.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF185D57' } };
  for (const r of data.rows)
    sheet.addRow([
      r.day,
      r.title,
      r.description,
      r.billed === null ? null : r.billed / 100,
      r.paid === null ? null : r.paid / 100,
      r.balance / 100,
    ]);
  sheet.addRow(['本期合计', '', '', data.billed / 100, data.paid / 100, data.balance / 100]).font =
    { bold: true };
  line('累计差额为发票净额减去收付款，已扣红票、排除作废票。请另行核实款项归属。');
  line(
    '经办人                                        对方确认                                        日期',
  );
  return Buffer.from(await book.xlsx.writeBuffer());
}
export function registerStatements(app: Express, ctx: AppContext) {
  app.get('/api/statement', (req, res) => res.json(statement(ctx, req.query)));
  app.get('/api/statement/sheet', async (req, res) => {
    const data = statement(ctx, req.query);
    sendXlsx(res, await workbook(data), '往来对账单-' + (data.to || '全期') + '.xlsx');
  });
}
