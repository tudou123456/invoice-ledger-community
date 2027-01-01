import dayjs from 'dayjs';

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return value.slice(0, 10);
}

export function lastActivity(row: {
  lastInvoiceDate: string | null;
  lastPaidAt: string | null;
}): string {
  return formatDate([row.lastInvoiceDate, row.lastPaidAt].filter(Boolean).sort().at(-1));
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return value.slice(0, 16);
}

export function today(): string {
  return dayjs().format('YYYY-MM-DD');
}

export function monthStart(): string {
  return dayjs().startOf('month').format('YYYY-MM-DD');
}

export function monthEnd(): string {
  return dayjs().endOf('month').format('YYYY-MM-DD');
}

export function daysFromToday(date: string): number {
  return dayjs(date).startOf('day').diff(dayjs().startOf('day'), 'day');
}
