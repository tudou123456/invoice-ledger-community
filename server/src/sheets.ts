import ExcelJS from 'exceljs';
import { readSheet } from './lib/ledgerSheet.js';
import type { AppContext } from './db/index.js';
import { ApiError } from './lib/http.js';
import { isParty, list, type Resource, parseInput } from './records.js';
import { parseMoneyToCents } from '../../shared/money.js';
import { PROOF_METHODS } from '../../shared/types.js';
import { normalizeDate } from './lib/dates.js';

export const types = ['普通发票', '专用发票', '其他发票'];
export function columns(key: Resource, includeStats = false) {
  return isParty(key)
    ? [
        '名称',
        '税号',
        '联系人',
        '电话',
        '备注',
        ...(includeStats
          ? [
              key === 'customers' ? '开票净额（元）' : '收票净额（元）',
              key === 'customers' ? '收款合计（元）' : '付款合计（元）',
            ]
          : []),
      ]
    : key.endsWith('invoices')
      ? [
          '往来单位',
          '开票日期',
          '发票号码',
          '发票代码',
          '价税合计（元）',
          '税率（%）',
          '类型',
          '状态',
          '备注',
        ]
      : ['往来单位', '日期', '金额（元）', '方式', '备注'];
}
type Row = Record<string, unknown>;
function values(key: Resource, r: Row) {
  if (isParty(key))
    return [
      r.name,
      r.taxNo,
      r.contact,
      r.phone,
      r.note,
      Number(r.invoiceCents ?? 0) / 100,
      Number(r.paidCents ?? 0) / 100,
    ];
  const unit = r.customerName ?? r.supplierName;
  if (key.endsWith('invoices'))
    return [
      unit,
      r.issueDate,
      r.invoiceNo,
      r.invoiceCode,
      Number(r.amountInclTaxCents) / 100,
      Number(r.taxRateBp) / 100,
      r.invoiceTypeName,
      r.invoiceStatus === 'void' ? '作废' : r.invoiceStatus === 'red' ? '红票' : '正常',
      r.note,
    ];
  return [
    unit,
    r.paidAt,
    Number(r.amountCents) / 100,
    PROOF_METHODS[r.method as keyof typeof PROOF_METHODS],
    r.note,
  ];
}
export async function exportSheet(ctx: AppContext, key: Resource, query: Row, blank: boolean) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('台账');
  const header = columns(key, !blank);
  sheet.columns = header.map((title, index) => ({ header: title, width: index === 0 ? 32 : 22 }));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF185D57' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  header.forEach((title, i) => {
    if (['发票号码', '发票代码', '税号', '电话'].includes(title))
      sheet.getColumn(i + 1).numFmt = '@';
    if (title.endsWith('（元）')) sheet.getColumn(i + 1).numFmt = '#,##0.00';
  });
  if (!blank) {
    for (let page = 1; ; page++) {
      const { items, total } = list(ctx, key, { ...query, page, pageSize: 200 });
      if (total > 20000) throw new ApiError(400, 'LIMIT', '请筛选至两万条以内导出');
      for (const row of items) sheet.addRow(values(key, row as unknown as Row));
      if (page * 200 >= total) break;
    }
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
export function parseRow(key: Resource, row: string[]) {
  if (isParty(key))
    return { name: row[0], taxNo: row[1], contact: row[2], phone: row[3], note: row[4] };
  const party = row[0],
    date = normalizeDate(row[1]);
  if (key.endsWith('invoices')) {
    const cents = parseMoneyToCents(row[4]);
    if (!['正常', '红票', ''].includes(row[7])) throw Error('只接受正常或红票');
    if (row[7] !== '红票' && Number(cents) < 0) throw Error('负额须标为红票');
    return {
      party,
      issueDate: date,
      invoiceNo: row[2],
      invoiceCode: row[3],
      amountInclTaxCents: Math.abs(cents ?? 0),
      taxRateBp: parseMoneyToCents(row[5]),
      invoiceTypeId: types.indexOf(row[6] || types[0]) + 1,
      invoiceStatus: row[7] === '红票' ? 'red' : 'normal',
      note: row[8],
    };
  }
  return {
    party,
    paidAt: date,
    amountCents: parseMoneyToCents(row[2]),
    method: Object.keys(PROOF_METHODS).find(
      (k) => PROOF_METHODS[k as keyof typeof PROOF_METHODS] === row[3],
    ),
    note: row[4],
  };
}
export async function importSheet(key: Resource, buffer: Buffer) {
  const { headers, rows } = await readSheet(buffer, true);
  // Directory exports carry two read-only derived totals. Only import the original five fields.
  const expected = columns(key, isParty(key) && headers.length === 7);
  if (headers.length !== expected.length || headers.some((value, i) => value !== expected[i]))
    throw new ApiError(400, 'SHEET', '请使用当前页面的标准模板，或先预览收付款表格');
  return rows.map(({ line, cells }) => {
    try {
      return { line, input: parseInput(key, parseRow(key, cells)) };
    } catch {
      throw new ApiError(400, 'BAD_ROW', `请核对第 ${line} 行的必填项、日期、状态及金额`);
    }
  });
}
