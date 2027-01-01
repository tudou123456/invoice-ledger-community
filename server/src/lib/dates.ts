import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat.js';
dayjs.extend(customParseFormat);

export const DATE_FORMAT = 'YYYY-MM-DD';

export const STAMP_FORMAT = 'YYYY-MM-DD HH:mm:ss';

export function nowStamp(date = new Date()): string {
  return dayjs(date).format(STAMP_FORMAT);
}

export function todayString(date = new Date()): string {
  return dayjs(date).format(DATE_FORMAT);
}

export function isValidDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return dayjs(value, DATE_FORMAT, true).isValid();
}

export function normalizeDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return dayjs(value).format(DATE_FORMAT);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (Number.isInteger(value) && value >= 10_000_000 && value <= 99_999_999) {
      return normalizeDate(String(value));
    }
    // Excel 序列日期的整数部分就是当地日历日，不能再加服务器时区。
    if (value < 1 || value >= 2958466 || Math.floor(value) === 60) return null;
    const days = Math.floor(value) - (value < 60 ? 25568 : 25569);
    return new Date(days * 86400000).toISOString().slice(0, 10);
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  if (/^\d{8}$/.test(text)) {
    const date = `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}`;
    return isValidDate(date) ? date : null;
  }
  if (/^\d{5}(?:\.\d+)?$/.test(text)) {
    const serial = Number(text);
    return serial > 20000 && serial < 80000 ? normalizeDate(serial) : null;
  }
  const formats = [
    'YYYY-MM-DD',
    'YYYY/M/D',
    'YYYY.M.D',
    'YYYY年M月D日',
    'YYYY年MM月DD日',
    'YYYY年M月DD日',
    'YYYY年MM月D日',
    'YYYY-M-D',
  ];
  for (const format of formats) {
    const parsed = dayjs(text, format, true);
    if (parsed.isValid()) return parsed.format(DATE_FORMAT);
  }
  const loose = dayjs(text);
  if (loose.isValid() && /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:$|[ T])/.test(text)) {
    // 宽松解析会把 2026-02-30、2026-13-01 自动进位，这里回写校验，非法日期直接拒绝。
    const parts = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (parts) {
      const [, year, month, day] = parts;
      if (
        Number(year) !== loose.year() ||
        Number(month) !== loose.month() + 1 ||
        Number(day) !== loose.date()
      ) {
        return null;
      }
    }
    return loose.format(DATE_FORMAT);
  }
  return null;
}
