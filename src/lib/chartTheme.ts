export const CHART_COLORS = [
  '#1d4ed8',
  '#16a34a',
  '#f59e0b',
  '#7c3aed',
  '#dc2626',
  '#0ea5e9',
  '#64748b',
  '#d97706',
];

/** 业务三件套的固定语义色：业务额蓝、开票额琥珀、收付款绿。 */
export const FLOW_COLORS = {
  order: '#2563eb',
  invoice: '#f59e0b',
  payment: '#16a34a',
} as const;

export const AXIS_COMMON = {
  axisLine: { lineStyle: { color: '#e2e8f0' } },
  axisTick: { show: false },
  axisLabel: { color: '#64748b', fontSize: 12 },
  splitLine: { lineStyle: { color: '#eef2f7' } },
};

/** 环形/饼图配色，按顺序循环使用。 */
export const PIE_COLORS = [
  '#1d4ed8',
  '#3b82f6',
  '#60a5fa',
  '#93c5fd',
  '#0ea5e9',
  '#22d3ee',
  '#f59e0b',
  '#f97316',
  '#8b5cf6',
];

/** 图表 tooltip 统一样式，避免各页面各写一份。 */
export const TOOLTIP_STYLE = {
  backgroundColor: 'rgba(15,23,42,0.92)',
  borderWidth: 0,
  textStyle: { color: '#fff', fontSize: 12 },
};

export function moneyAxisLabel(value: number): string {
  if (Math.abs(value) >= 100000000) return `${(value / 100000000).toFixed(1)}亿`;
  if (Math.abs(value) >= 10000) return `${(value / 10000).toFixed(0)}万`;
  return String(value);
}
