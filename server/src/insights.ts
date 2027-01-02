import type { Express } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { AppContext } from './db/index.js';
import { ApiError, pagination, sendXlsx } from './lib/http.js';
import { todayString } from './lib/dates.js';
import { PROOF_METHODS } from '../../shared/types.js';
import { customerStats, supplierStats, directoryFilter } from './services/basicStats.js';
import { originalStatus } from './documentFiles.js';

const query = z.object({
  side: z.enum(['sales', 'purchase']).default('sales'),
  month: z
    .string()
    .regex(/^(?:all|\d{4}-(?:0[1-9]|1[0-2]))$/)
    .optional(),
  partyId: z.coerce.number().int().positive().safe().optional(),
  keyword: z.string().trim().max(200).default(''),
  check: z.enum(['', 'invoice', 'payment']).default(''),
  sort: z.enum(['gap', 'name', 'missing']).default('gap'),
  refresh: z.literal('1').optional(),
});
type Filters = z.infer<typeof query>;
const empty = () => ({
  invoiceCents: 0,
  paidCents: 0,
  invoiceCount: 0,
  paymentCount: 0,
  missingInvoices: 0,
  unavailableInvoices: 0,
  missingPayments: 0,
  unavailablePayments: 0,
});
type Group = ReturnType<typeof empty> & { id: number; name: string };
type Source = {
  id: number;
  unit: number;
  name: string;
  date: string;
  invoiceNo: string | null;
  kind: 'invoice' | 'payment';
  amountCents: number;
  mode: string;
  files: string;
};
type Document = Omit<Source, 'files'> & { originalStatus: ReturnType<typeof originalStatus> };

function read(ctx: AppContext, filters: Filters, includeRecords: boolean) {
  const { side, month, partyId, check, keyword } = filters;
  const purchase = side === 'purchase';
  const prefix = purchase ? 'purchase_' : '',
    owner = purchase ? 'supplier_id' : 'customer_id',
    directory = purchase ? 'suppliers' : 'customers';
  const filter = directoryFilter(keyword);
  const params: (string | number)[] = [...filter.params];
  if (partyId) params.push(partyId);
  const limited = month !== 'all';
  if (limited) params.push(month + '-01', month + '-31', month + '-01', month + '-31');
  // Group attachment paths before adding any money. A bill with two PDFs counts exactly once.
  const statement = ctx.db.prepare(`
    WITH units AS (SELECT p.id,p.name FROM ${directory} p WHERE ${filter.sql} ${partyId ? 'AND p.id=?' : ''}),
    docs AS (
      SELECT 'invoice' kind,b.id,u.id unit,u.name,b.issue_date date,b.invoice_no invoiceNo,
        b.amount_incl_tax_cents amountCents,b.invoice_status mode,NULL fileId
      FROM ${prefix}invoices b JOIN units u ON b.${owner}=u.id
      WHERE b.invoice_status!='void' ${limited ? 'AND b.issue_date BETWEEN ? AND ?' : ''}
      UNION ALL
      SELECT 'payment',b.id,u.id,u.name,b.paid_at,NULL,b.amount_cents,b.method,b.attachment_id
      FROM ${prefix}payments b JOIN units u ON b.${owner}=u.id
      ${limited ? 'WHERE b.paid_at BETWEEN ? AND ?' : ''}
    )
    SELECT d.kind,d.id,d.unit,d.name,d.date,d.invoiceNo,d.amountCents,d.mode,
      json_group_array(json_object('stored_path',f.stored_path,'size',f.size)) FILTER(WHERE f.id IS NOT NULL) files
    FROM docs d LEFT JOIN attachments f ON f.side=? AND f.entity_type=d.kind AND f.entity_id=d.id
      AND (d.kind='invoice' OR d.fileId=f.id)
    GROUP BY d.kind,d.id ${includeRecords ? 'ORDER BY d.date DESC,d.kind,d.id DESC' : ''}`);
  const groups = new Map<number, Group>();
  const records: Document[] = [];
  for (const record of statement.iterate(...params, side)) {
    const { files, ...row } = record as unknown as Source;
    const state =
      files === '[]' ? 'missing' : originalStatus(ctx, JSON.parse(files), !filters.refresh);
    const unit = groups.get(row.unit) ?? { id: row.unit, name: row.name, ...empty() };
    groups.set(unit.id, unit);
    if (row.kind === 'invoice') {
      unit.invoiceCount++;
      unit.invoiceCents += row.amountCents;
      if (state === 'missing') unit.missingInvoices++;
      if (state === 'unavailable') unit.unavailableInvoices++;
    } else {
      unit.paymentCount++;
      unit.paidCents += row.amountCents;
      if (state === 'missing') unit.missingPayments++;
      if (state === 'unavailable') unit.unavailablePayments++;
    }
    if (includeRecords) records.push({ ...row, originalStatus: state });
  }
  // A check selects the units to inspect. All their documents still contribute to the totals.
  const units = [...groups.values()].filter((u) =>
    check === 'invoice'
      ? u.missingInvoices + u.unavailableInvoices
      : check === 'payment'
        ? u.missingPayments + u.unavailablePayments
        : true,
  );
  const totals = { ...empty(), positiveCents: 0, negativeCents: 0 };
  const keys = Object.keys(empty()) as (keyof ReturnType<typeof empty>)[];
  const selected = new Set<number>();
  for (const u of units) {
    selected.add(u.id);
    for (const field of keys) totals[field] += u[field];
    const difference = u.invoiceCents - u.paidCents;
    totals.positiveCents += Math.max(0, difference);
    totals.negativeCents += Math.max(0, -difference);
  }
  if (!Object.values(totals).every(Number.isSafeInteger))
    throw new ApiError(400, 'LIMIT', '合计超出可精确显示的金额范围，请缩小查询范围');
  const missing = (unit: Group) =>
    (check === 'payment' ? 0 : unit.missingInvoices + unit.unavailableInvoices) +
    (check === 'invoice' ? 0 : unit.missingPayments + unit.unavailablePayments);
  const byName = new Intl.Collator('zh-CN', { numeric: true });
  units.sort(
    (a, b) =>
      (filters.sort === 'name' ? byName.compare(a.name, b.name) : 0) ||
      (filters.sort === 'missing' ? missing(b) - missing(a) : 0) ||
      Math.abs(b.invoiceCents - b.paidCents) - Math.abs(a.invoiceCents - a.paidCents) ||
      a.id - b.id,
  );
  if (filters.sort === 'missing')
    records.sort(
      (a, b) => Number(a.originalStatus === 'ready') - Number(b.originalStatus === 'ready'),
    );
  return { totals, units, records: check ? records.filter((r) => selected.has(r.unit)) : records };
}
function rowType(row: Document, purchase: boolean) {
  if (row.kind === 'invoice') return row.mode === 'red' ? '红票' : '发票';
  return purchase ? '付款' : '收款';
}
function description(row: Document) {
  return row.invoiceNo ?? PROOF_METHODS[row.mode as keyof typeof PROOF_METHODS] ?? '';
}
const labels = { missing: '未上传', unavailable: '文件失效', ready: '可用' };
function withHistory(ctx: AppContext, units: Group[], filters: Filters) {
  const others = new Map<number, { invoiceCents: number; paidCents: number }>();
  if (filters.month !== 'all') {
    const lookup = filters.side === 'sales' ? customerStats : supplierStats;
    for (let i = 0; i < units.length; i += 400) {
      for (const [id, value] of lookup(
        ctx,
        units.slice(i, i + 400).map((u) => u.id),
      ))
        others.set(id, value);
    }
  }
  return units.map((u) => {
    const all = others.get(u.id) ?? u;
    return {
      ...u,
      gapCents: u.invoiceCents - u.paidCents,
      allInvoiceCents: all.invoiceCents,
      allPaidCents: all.paidCents,
      allGapCents: all.invoiceCents - all.paidCents,
    };
  });
}
async function exportReport(ctx: AppContext, filters: Filters) {
  const { units, records, totals } = read(ctx, filters, true);
  if (records.length > 20000) throw new ApiError(400, 'LIMIT', '请筛选到两万条单据以内再导出');
  const book = new ExcelJS.Workbook();
  function sheet(name: string, headers: string[], amountColumns: number[]) {
    const table = book.addWorksheet(name);
    table.columns = headers.map((header, i) => ({ header, width: i === 0 ? 32 : 23 }));
    table.views = [{ state: 'frozen', ySplit: 1 }];
    table.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    table.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF185D57' } };
    for (const c of amountColumns) table.getColumn(c).numFmt = '#,##0.00';
    return table;
  }
  const purchase = filters.side === 'purchase';
  const bill = purchase ? '收票净额' : '开票净额',
    paid = purchase ? '付款' : '收款';
  const info = sheet(
    '筛选汇总',
    [
      '范围',
      '筛选单位数',
      bill,
      paid,
      '票多于款',
      '款多于票',
      '待补发票',
      '待补流水',
      '单位筛选',
      '原件筛选',
    ],
    [3, 4, 5, 6],
  );
  info.addRow([
    (purchase ? '采购' : '销售') + ' · ' + (filters.month === 'all' ? '全部期间' : filters.month),
    units.length,
    totals.invoiceCents / 100,
    totals.paidCents / 100,
    totals.positiveCents / 100,
    totals.negativeCents / 100,
    totals.missingInvoices + totals.unavailableInvoices,
    totals.missingPayments + totals.unavailablePayments,
    filters.keyword ? '已按关键词筛选' : '全部单位',
    filters.check === 'invoice'
      ? '缺发票原件的单位'
      : filters.check === 'payment'
        ? '缺流水凭证的单位'
        : '全部',
  ]);
  const summary = sheet(
    '单位汇总',
    [
      '往来单位',
      bill,
      paid,
      '本期票款差额',
      '全期票款差额',
      '未上传发票',
      '失效发票',
      '未上传凭证',
      '失效凭证',
      '单位编号',
    ],
    [2, 3, 4, 5],
  );
  for (const u of withHistory(ctx, units, filters))
    summary.addRow([
      u.name,
      u.invoiceCents / 100,
      u.paidCents / 100,
      u.gapCents / 100,
      u.allGapCents / 100,
      u.missingInvoices,
      u.unavailableInvoices,
      u.missingPayments,
      u.unavailablePayments,
      u.id,
    ]);
  const sources = sheet(
    '单据明细',
    [
      '往来单位',
      '日期',
      '类型',
      '单据编号',
      '发票号码或方式',
      '金额（元）',
      '原件状态',
      '单位编号',
    ],
    [6],
  );
  for (const r of records)
    sources.addRow([
      r.name,
      r.date,
      rowType(r, purchase),
      r.id,
      description(r),
      r.amountCents / 100,
      labels[r.originalStatus],
      r.unit,
    ]);
  return Buffer.from(await book.xlsx.writeBuffer());
}
export function registerInsights(app: Express, ctx: AppContext) {
  const params = (q: Record<string, unknown>) =>
    query.parse({ month: todayString(ctx.now()).slice(0, 7), ...q });
  app.get('/api/overview', (req, res) => {
    const { side, month } = params(req.query);
    if (!month || month === 'all' || Number(month.slice(0, 4)) < 1001)
      throw new ApiError(400, 'MONTH', '请选择有效月份');
    const prefix = side === 'purchase' ? 'purchase_' : '';
    const months = Array.from({ length: 6 }, (_, i) => {
      const value = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 6 + i;
      return {
        month: Math.floor(value / 12) + '-' + String((value % 12) + 1).padStart(2, '0'),
        billed: 0,
        paid: 0,
      };
    });
    const sums = ctx.db.prepare(`
      SELECT substr(day,1,7) m, SUM(billed) billed, SUM(paid) paid FROM (
        SELECT issue_date day, amount_incl_tax_cents billed, 0 paid FROM ${prefix}invoices
        WHERE invoice_status!='void' AND issue_date BETWEEN ? AND ?
        UNION ALL SELECT paid_at,0,amount_cents FROM ${prefix}payments WHERE paid_at BETWEEN ? AND ?
      ) GROUP BY m`);
    const start = months[0].month + '-01',
      end = month + '-31';
    for (const item of sums.all(start, end, start, end)) {
      const target = months.find((row) => row.month === item.m);
      if (target) Object.assign(target, { billed: item.billed, paid: item.paid });
    }
    const { units, totals } = read(
      ctx,
      { month, side, keyword: '', check: '', sort: 'gap' },
      false,
    );
    const empty = !ctx.db
      .prepare(`SELECT 1 FROM ${prefix}invoices UNION ALL SELECT 1 FROM ${prefix}payments LIMIT 1`)
      .get();
    res.json({
      months,
      totals,
      empty,
      top: ctx.db
        .prepare(
          `SELECT ${side === 'purchase' ? 'supplier' : 'customer'}_name AS name, sum(amount_incl_tax_cents) AS amountCents, count(*) AS count FROM ${prefix}invoices WHERE invoice_status!='void' AND issue_date BETWEEN ? AND ? GROUP BY name ORDER BY amountCents DESC,name LIMIT 5`,
        )
        .all(start, end),
      recent: ctx.db
        .prepare(
          `SELECT id, ${side === 'purchase' ? 'supplier' : 'customer'}_name AS name,invoice_no AS invoiceNo,issue_date AS issueDate,invoice_status AS invoiceStatus,amount_incl_tax_cents AS amountInclTaxCents FROM ${prefix}invoices ORDER BY issue_date DESC,id DESC LIMIT 5`,
        )
        .all(),
      units: units.filter((u) => u.invoiceCents !== u.paidCents).slice(0, 5),
    });
  });
  app.get('/api/insights', (req, res) => {
    const filters = params(req.query);
    const { page, pageSize, offset } = pagination(req.query);
    const { units, totals } = read(ctx, filters, false);
    res.json({
      units: withHistory(ctx, units.slice(offset, offset + pageSize), filters),
      totals,
      total: units.length,
      page,
      pageSize,
    });
  });
  app.get('/api/insights/records', (req, res) => {
    const filters = params(req.query);
    if (!filters.partyId) throw new ApiError(400, 'UNIT', '请选择往来单位');
    const { page, pageSize, offset } = pagination(req.query);
    const { units, records } = read(ctx, filters, true);
    const [unit] = withHistory(ctx, units, filters);
    const rows = records.slice(offset, offset + pageSize).map((r) => ({
      ...r,
      type: rowType(r, filters.side === 'purchase'),
      description: description(r),
    }));
    res.json({ unit: unit ?? null, items: rows, total: records.length, page, pageSize });
  });
  app.get('/api/insights/sheet', async (req, res) => {
    const filters = params(req.query);
    sendXlsx(res, await exportReport(ctx, filters), '经营月报-' + filters.month + '.xlsx');
  });
}
