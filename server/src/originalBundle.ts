import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type { AppContext } from './db/index.js';
import { ApiError } from './lib/http.js';
import { filesByDocument, originalAvailable } from './documentFiles.js';
import { exportRows, type Resource } from './records.js';
import { attachmentAbsolutePath } from './services/attachments.js';
import { PROOF_METHODS } from '../../shared/types.js';
import { classificationColumns, sheetCatalog } from './sheets.js';

function part(value: string) {
  return Array.from(value.replace(/[\p{Cc}\p{Cf}<>:"/\\|?*.]/gu, '_'))
    .slice(0, 24)
    .join('');
}

export async function originalBundle(
  ctx: AppContext,
  key: Resource,
  query: Record<string, unknown>,
) {
  const rows = [...exportRows(ctx, key, query, 1000)];
  if (!rows.length) throw new ApiError(400, 'EMPTY', '没有可导出的记录，请调整筛选条件');
  const files = filesByDocument(ctx, key, rows);
  const zip = new JSZip();
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('原件清单');
  const catalog = sheetCatalog(ctx);
  const purchase = key.startsWith('purchase-');
  const invoice = key.endsWith('invoices');
  const label = invoice ? (purchase ? '已收发票' : '已开发票') : purchase ? '付款' : '收款';
  sheet.columns = [
    '单据编号',
    '日期',
    '往来单位',
    invoice ? '发票号码' : '方式',
    '单据状态',
    '单据金额（元）',
    '原件状态',
    '包内文件名',
    '失效文件名',
    ...(invoice ? ['发票代码', '有效金额（元）'] : []),
    ...classificationColumns(key),
  ].map((header, index) => ({
    header,
    width: [20, 16, 32, 26, 14, 20, 18, 64, 38, 20, 20, 30, 28][index],
  }));
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF214FA4' } };
  sheet.getColumn(6).numFmt = '#,##0.00;[Red]-#,##0.00';
  sheet.getColumn(8).alignment = sheet.getColumn(9).alignment = { wrapText: true };
  if (invoice) sheet.getColumn(11).numFmt = sheet.getColumn(6).numFmt;
  sheet.autoFilter = invoice ? 'A1:M1' : 'A1:J1';
  let size = 0,
    included = 0,
    incomplete = 0;
  for (const row of rows) {
    if (!('customerName' in row || 'supplierName' in row)) continue;
    const party = ('customerName' in row ? row.customerName : row.supplierName) ?? '';
    const bill = 'invoiceNo' in row;
    const date = bill ? row.issueDate : row.paidAt;
    const reference = bill ? row.invoiceNo : PROOF_METHODS[row.method];
    const state = bill
      ? ({ normal: '正常', red: '红票', void: '作废' } as const)[row.invoiceStatus]
      : label;
    const amount = bill ? row.amountInclTaxCents : row.amountCents;
    const names: string[] = [],
      failed: string[] = [];
    for (const file of files.get(row.id) ?? []) {
      if (!originalAvailable(ctx, file)) {
        failed.push(file.original_name);
        continue;
      }
      if ((size += file.size) > 100 * 1024 * 1024)
        throw new ApiError(400, 'LIMIT', '原件超过 100 MB，请按日期或单位分批下载');
      const name = `${date}_${part(party)}_${part(reference)}_${row.id}-${file.id}${path.extname(file.stored_path)}`;
      try {
        const bytes = fs.readFileSync(attachmentAbsolutePath(ctx, file));
        if (bytes.length !== file.size) throw Error('原件大小已变化');
        zip.file(name, bytes);
        names.push(name);
        included++;
      } catch {
        failed.push(file.original_name);
      }
    }
    const status = failed.length
      ? names.length
        ? '部分失效'
        : '文件失效'
      : names.length
        ? '已打包'
        : '未上传';
    if (status !== '已打包') incomplete++;
    const line = sheet.addRow([
      label + ' #' + row.id,
      date,
      party,
      reference,
      state,
      amount / 100,
      status,
      names.join('\n'),
      failed.join('\n'),
      ...(bill ? [row.invoiceCode, row.invoiceStatus === 'void' ? 0 : amount / 100] : []),
      ...catalog.values(row as unknown as Record<string, unknown>),
    ]);
    if (status !== '已打包') line.getCell(7).font = { bold: true, color: { argb: 'FFA14908' } };
    if (names.length + failed.length > 1)
      line.height = Math.min(400, 30 * (names.length + failed.length));
  }
  zip.file('原件清单.xlsx', await book.xlsx.writeBuffer());
  return { bytes: await zip.generateAsync({ type: 'nodebuffer' }), included, incomplete };
}
