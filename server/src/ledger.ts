import type { Express } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import type { AppContext } from './db/index.js';
import { ApiError, pagination, sendXlsx } from './lib/http.js';
import { isValidDate } from './lib/dates.js';
import { directoryScope } from './services/basicStats.js';

const query = z.object({
  side: z.enum(['sales', 'purchase']),
  from: z.string().refine(isValidDate).optional(),
  to: z.string().refine(isValidDate).optional(),
  keyword: z.string().trim().max(200).default(''),
  categoryId: z.coerce.number().int().nonnegative().safe().optional(),
  gap: z.enum(['all', 'moreBills', 'morePayments', 'even', 'empty']).default('all'),
  sort: z.enum(['recent', 'gap', 'name']).default('recent'),
});
const labels = {
  moreBills: '票多于款',
  morePayments: '款多于票',
  even: '票款持平',
  empty: '暂无往来',
};
type Unit = {
  id: number;
  name: string;
  invoiceCents: number;
  paidCents: number;
  invoiceCount: number;
  paymentCount: number;
  lastDate: string | null;
  lastInvoiceDate: string | null;
  lastPaidAt: string | null;
};

function ledger(ctx: AppContext, raw: unknown) {
  const { side, from, to, keyword, gap, sort, categoryId } = query.parse(raw);
  if (from && to && from > to) throw new ApiError(400, 'DATES', '开始日期不能晚于结束日期');
  const purchase = side === 'purchase';
  const parties = purchase ? 'suppliers' : 'customers';
  const prefix = purchase ? 'purchase_' : '',
    owner = purchase ? 'supplier_id' : 'customer_id';
  const filter = directoryScope(ctx, keyword, categoryId);
  const begin = from ?? '0000-01-01',
    end = to ?? '9999-12-31';
  // Aggregate each document once. The left join keeps new units without any activity.
  const statement = ctx.db.prepare(`
    WITH units AS (SELECT p.id,p.name FROM ${parties} p WHERE ${filter.sql}),
    entries AS (
      SELECT ${owner} unit,issue_date day,amount_incl_tax_cents billed,NULL paid
      FROM ${prefix}invoices WHERE invoice_status!='void' AND issue_date BETWEEN ? AND ?
      UNION ALL
      SELECT ${owner},paid_at,NULL,amount_cents FROM ${prefix}payments WHERE paid_at BETWEEN ? AND ?
    )
    SELECT u.id,u.name,coalesce(sum(e.billed),0) invoiceCents,coalesce(sum(e.paid),0) paidCents,
      count(e.billed) invoiceCount,count(e.paid) paymentCount,max(e.day) lastDate,max(CASE WHEN e.billed IS NOT NULL THEN e.day END) lastInvoiceDate,max(CASE WHEN e.paid IS NOT NULL THEN e.day END) lastPaidAt
    FROM units u LEFT JOIN entries e ON u.id=e.unit GROUP BY u.id`);
  const totals = {
    invoiceCents: 0,
    paidCents: 0,
    positiveCents: 0,
    negativeCents: 0,
    invoiceCount: 0,
    paymentCount: 0,
  };
  const counts = { all: 0, moreBills: 0, morePayments: 0, even: 0, empty: 0 };
  const items = [];
  for (const row of statement.iterate(...filter.params, begin, end, begin, end)) {
    const r = row as unknown as Unit;
    const delta = r.invoiceCents - r.paidCents;
    const state =
      !r.invoiceCount && !r.paymentCount
        ? 'empty'
        : delta > 0
          ? 'moreBills'
          : delta < 0
            ? 'morePayments'
            : 'even';
    counts.all++;
    counts[state]++;
    if (gap !== 'all' && gap !== state) continue;
    totals.invoiceCents += r.invoiceCents;
    totals.paidCents += r.paidCents;
    totals.positiveCents += Math.max(delta, 0);
    totals.negativeCents += Math.max(-delta, 0);
    totals.invoiceCount += r.invoiceCount;
    totals.paymentCount += r.paymentCount;
    if (!Object.values(totals).every(Number.isSafeInteger))
      throw new ApiError(400, 'LIMIT', '总额过大，请缩小筛选范围');
    items.push({ ...r, gapCents: delta, state, label: labels[state] });
  }
  const compare = new Intl.Collator('zh-CN', { numeric: true });
  items.sort(
    (a, b) =>
      (sort === 'gap'
        ? Math.abs(b.gapCents) - Math.abs(a.gapCents)
        : sort === 'recent'
          ? (b.lastDate || '').localeCompare(a.lastDate || '')
          : 0) ||
      compare.compare(a.name, b.name) ||
      a.id - b.id,
  );
  return { items, counts, totals, side, from, to };
}

export function registerLedger(app: Express, ctx: AppContext) {
  app.get('/api/ledger', (req, res) => {
    const { page, pageSize, offset } = pagination(req.query);
    const { items, ...info } = ledger(ctx, req.query);
    res.json({
      ...info,
      page,
      pageSize,
      total: items.length,
      items: items.slice(offset, offset + pageSize),
    });
  });
  app.get('/api/ledger/sheet', async (req, res) => {
    const { side, from, to, items, totals } = ledger(ctx, req.query);
    if (items.length > 20000) throw new ApiError(400, 'LIMIT', '请筛选至两万家以内再导出');
    const purchase = side === 'purchase',
      title = purchase ? '供应商台账' : '客户台账';
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet(title, { views: [{ state: 'frozen', xSplit: 1, ySplit: 2 }] });
    sheet.columns = [36, 18, 15, 16, 17, 16, 17, 18].map((width) => ({ width }));
    for (const n of [5, 7, 8]) sheet.getColumn(n).numFmt = '#,##0.00;[Red]-#,##0.00';
    sheet.addRow([title, (from ?? '最早记录') + ' 至 ' + (to ?? '最新记录')]);
    sheet.mergeCells('B1:H1');
    const head = sheet.addRow([
      purchase ? '供应商' : '客户',
      '最近往来',
      '票款状态',
      '发票张数',
      purchase ? '收票净额' : '开票净额',
      purchase ? '付款笔数' : '收款笔数',
      purchase ? '付款金额' : '收款金额',
      '票减款',
    ]);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF185D57' } };
    for (const r of items)
      sheet.addRow([
        r.name,
        r.lastDate,
        r.label,
        r.invoiceCount,
        r.invoiceCents / 100,
        r.paymentCount,
        r.paidCents / 100,
        r.gapCents / 100,
      ]);
    sheet.addRow([
      '筛选合计',
      items.length + ' 家',
      '',
      totals.invoiceCount,
      totals.invoiceCents / 100,
      totals.paymentCount,
      totals.paidCents / 100,
    ]).font = { bold: true };
    sheet.addRow(['票多于款合计', null, null, null, null, null, null, totals.positiveCents / 100]);
    sheet.addRow(['款多于票合计', null, null, null, null, null, null, totals.negativeCents / 100]);
    sendXlsx(res, Buffer.from(await book.xlsx.writeBuffer()), title + '.xlsx');
  });
}
