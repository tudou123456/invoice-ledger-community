import dayjs, { type Dayjs } from 'dayjs';

export type PeriodPreset = 'all' | 'month' | 'year' | 'custom';

export interface PeriodValue {
  preset: PeriodPreset;
  from?: string;
  to?: string;
}

export type PeriodSide = 'sales' | 'purchase';
export type PeriodMetric = 'invoice' | 'payment';

export const PERIOD_OPTIONS: { label: string; value: PeriodPreset }[] = [
  { label: '全部', value: 'all' },
  { label: '本月', value: 'month' },
  { label: '本年', value: 'year' },
  { label: '自定义', value: 'custom' },
];

const METRIC_LABELS: Record<
  PeriodSide,
  Record<PeriodMetric, { all: string; month: string; year: string; base: string }>
> = {
  sales: {
    invoice: { all: '总已开票', month: '本月开票', year: '本年开票', base: '开票' },
    payment: { all: '总已收款', month: '本月收款', year: '本年收款', base: '收款' },
  },
  purchase: {
    invoice: { all: '总已收票', month: '本月收票', year: '本年收票', base: '收票' },
    payment: { all: '总已付款', month: '本月付款', year: '本年付款', base: '付款' },
  },
};

/**
 * 全部时间不传日期；本月/本年沿用系统其他页面的口径：月初/年初到今天。
 * 自定义只接受完整起止日期，避免查询半截范围。
 */
export function periodRange(
  preset: PeriodPreset,
  customFrom?: string,
  customTo?: string,
  now: Dayjs = dayjs(),
): { from?: string; to?: string } {
  const today = now.format('YYYY-MM-DD');
  switch (preset) {
    case 'all':
      return {};
    case 'month':
      return { from: now.startOf('month').format('YYYY-MM-DD'), to: today };
    case 'year':
      return { from: now.startOf('year').format('YYYY-MM-DD'), to: today };
    case 'custom':
      return customFrom && customTo ? { from: customFrom, to: customTo } : {};
  }
}

export function periodMetricLabel(
  side: PeriodSide,
  metric: PeriodMetric,
  period: PeriodValue,
): string {
  const labels = METRIC_LABELS[side][metric];
  if (period.preset === 'all') return labels.all;
  if (period.preset === 'month') return labels.month;
  if (period.preset === 'year') return labels.year;
  return period.from && period.to ? `${period.from} 至 ${period.to} ${labels.base}` : labels.base;
}

/** 详情里的流水与发票标题也带同一时间范围。 */
export function periodSectionLabel(period: PeriodValue, base: string): string {
  if (period.preset === 'all') return `全部${base}`;
  if (period.preset === 'month') return `本月${base}`;
  if (period.preset === 'year') return `本年${base}`;
  return period.from && period.to ? `${period.from} 至 ${period.to} ${base}` : base;
}

/** 自定义区间默认本月初到今天，保证切到自定义时立刻有结果。 */
export function defaultCustomPeriod(
  now: Dayjs = dayjs(),
): Required<Pick<PeriodValue, 'from' | 'to'>> {
  return {
    from: now.startOf('month').format('YYYY-MM-DD'),
    to: now.format('YYYY-MM-DD'),
  };
}
