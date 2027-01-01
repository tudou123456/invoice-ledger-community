import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { ApiError } from './http.js';

// ExcelJS expects unprefixed SpreadsheetML tags. Some exporters qualify every tag.
// Adapt only the reader's input. The original upload is still used for preview and retry checks.
function spreadsheetPart(bytes: Buffer, worksheet: boolean) {
  const original = bytes.toString('utf8');
  let xml = original;
  const root =
    /^\uFEFF?\s*(?:<\?xml[^?]*\?>\s*)?<([A-Za-z_][\w.-]{0,63}):(?:workbook|worksheet|sst|styleSheet|table)\b[^>]*>/.exec(
      xml,
    );
  if (root) {
    const prefix = root[1];
    const attr = 'xmlns:' + prefix;
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    if (
      !(root[0].includes(attr + '="' + ns + '"') || root[0].includes(attr + "='" + ns + "'")) ||
      xml.includes('<!') ||
      xml.indexOf(attr + '=', root[0].length) !== -1
    )
      throw Error();
    xml = xml.replace(/<(\/?)([A-Za-z_][\w.-]{0,63}):/g, (tag, close, name) =>
      name === prefix ? '<' + close : tag,
    );
  }
  // ISO dates (t="d") are not Excel serials. Keep the written calendar day, even
  // when a time zone is present. Never coerce a formula or a malformed date to a year.
  if (worksheet && /\st\s*=\s*["']d["']/.test(xml)) {
    if (xml.includes('<!')) throw Error();
    const dateType = /\st\s*=\s*["']d["']/;
    xml = xml.replace(
      /(<c\s[^<>]*>)\s*<v>(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?<\/v>\s*<\/c>/g,
      (cell, head, day) =>
        dateType.test(head) ? head.replace(dateType, ' t="str"') + '<v>' + day + '</v></c>' : cell,
    );
    if (/<c\s[^<>]*\bt\s*=\s*["']d["']/.test(xml))
      throw new ApiError(400, 'BAD_ROW', '请检查日期单元格，使用年月日并去掉公式');
  }
  return xml === original ? undefined : xml;
}

export async function readSheet(
  buffer: Buffer,
  requireVisibleRows = false,
  inspectFormats = false,
) {
  try {
    const zip = await JSZip.loadAsync(buffer);
    let bytes = 0;
    let adapted = false;
    if (Object.keys(zip.files).length > 100) throw Error();
    for (const item of Object.values(zip.files)) {
      if (item.dir) continue;
      if (!/\.(xml|rels)$/i.test(item.name)) throw Error();
      const candidate =
        /^xl\/(?:workbook|styles|sharedStrings|worksheets\/sheet\d+|tables\/table\d+)\.xml$/.test(
          item.name,
        );
      const chunks: Buffer[] = [];
      await new Promise<void>((resolve, reject) => {
        const reader = item.nodeStream();
        reader.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > 16 * 1024 * 1024) {
            reader.pause();
            reject(Error());
          } else if (candidate) chunks.push(chunk);
        });
        reader.on('end', resolve);
        reader.on('error', reject);
      });
      if (candidate) {
        const part = spreadsheetPart(Buffer.concat(chunks), item.name.startsWith('xl/worksheets/'));
        if (part !== undefined) {
          zip.file(item.name, part, { createFolders: false });
          adapted = true;
        }
      }
    }
    const book = new ExcelJS.Workbook();
    const input = adapted
      ? await zip.generateAsync({ type: 'arraybuffer' })
      : Uint8Array.from(buffer).buffer;
    // Some producers use absolute paths for table relationships. We need the
    // actual cells, sheet state and row visibility, not the styling of Excel tables.
    await book.xlsx.load(input, { ignoreNodes: ['tableParts'] });
    const sheet = book.worksheets[0];
    if (book.worksheets.length !== 1 || !sheet || sheet.rowCount > 1001 || sheet.columnCount > 64)
      throw Error();
    const headings = sheet.getRow(1);
    if (
      requireVisibleRows &&
      (headings.hidden || sheet.state === 'hidden' || sheet.state === 'veryHidden')
    )
      throw new ApiError(400, 'HIDDEN', '请先取消工作表和表头的隐藏状态，核对后再导入');
    const headers = Array.from({ length: sheet.columnCount }, (_, i) => {
      const cell = headings.getCell(i + 1);
      if ((cell.value != null && typeof cell.value !== 'string') || cell.text.length > 100)
        throw new ApiError(400, 'BAD_HEADER', '请使用不超过 100 字的文本表头');
      return cell.text.trim();
    });
    const rows: { line: number; cells: string[]; formats?: string[] }[] = [];
    for (let i = 2; i <= sheet.rowCount; i++) {
      const row = sheet.getRow(i);
      if (!row.actualCellCount) continue;
      if (requireVisibleRows && row.hidden)
        throw new ApiError(
          400,
          'HIDDEN',
          `第 ${i} 行已隐藏，请先取消筛选或展开隐藏行，确认导入范围`,
        );
      try {
        const formats: string[] = [];
        const cells = headers.map((label, j) => {
          const cell = row.getCell(j + 1);
          if (inspectFormats) {
            formats.push(
              cell.value instanceof Date
                ? 'date'
                : typeof cell.value === 'number'
                  ? cell.numFmt?.includes('%')
                    ? 'percent'
                    : 'number'
                  : 'text',
            );
          }
          if (cell.value instanceof Date) return cell.value.toISOString().slice(0, 10);
          if (cell.value != null && !['string', 'number'].includes(typeof cell.value))
            throw Error();
          if (
            !inspectFormats &&
            typeof cell.value === 'number' &&
            ['发票号码', '发票代码', '税号'].includes(label)
          )
            throw Error();
          return cell.text.trim();
        });
        if (cells.some(Boolean))
          rows.push(inspectFormats ? { line: i, cells, formats } : { line: i, cells });
      } catch {
        throw new ApiError(400, 'BAD_ROW', `请核对第 ${i} 行，编号需使用文本，不能含公式`);
      }
    }
    if (!rows.length) throw Error();
    return { sheet: sheet.name, headers, rows };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(400, 'SHEET', '请使用单页 XLSX 表格，首行写表头，最多 64 列、1000 行数据');
  }
}
