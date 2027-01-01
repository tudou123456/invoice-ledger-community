import type { EChartsOption } from 'echarts';
import { ChartCard } from './ChartCard';
import { formatMoney, formatMoneyShort } from '@/lib/money';
import { FLOW_COLORS, TOOLTIP_STYLE } from '@/lib/chartTheme';

export interface PartyTopRow {
  name: string;
  invoiceCents: number;
  paidCents: number;
}

interface PartyTopBarChartProps {
  title: string;
  rows: PartyTopRow[];
  labels: [string, string];
  height?: number;
  loading?: boolean;
}

/** 客户/供应商 Top 往来对比：开票额、收付款额。 */
export function PartyTopBarChart({
  title,
  rows,
  labels,
  height = 340,
  loading,
}: PartyTopBarChartProps) {
  const top = [...rows]
    .sort((a, b) => Math.max(b.invoiceCents, b.paidCents) - Math.max(a.invoiceCents, a.paidCents))
    .slice(0, 8)
    .reverse();

  const option: EChartsOption = {
    color: [FLOW_COLORS.invoice, FLOW_COLORS.payment],
    tooltip: {
      trigger: 'axis',
      ...TOOLTIP_STYLE,
      formatter: (params) => {
        const list = Array.isArray(params) ? params : [params];
        return list
          .map(
            (item) => `${item.marker}${item.seriesName}：${formatMoney(Number(item.value) * 100)}`,
          )
          .join('<br/>');
      },
    },
    legend: {
      data: [...labels],
      right: 0,
      top: 0,
      itemWidth: 10,
      itemHeight: 8,
      textStyle: { color: '#64748b', fontSize: 11 },
    },
    grid: { left: 6, right: 16, top: 34, bottom: 4, containLabel: true },
    xAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: '#f1f5f9' } },
      axisLabel: {
        color: '#94a3b8',
        fontSize: 11,
        formatter: (value: number) => formatMoneyShort(value * 100),
      },
    },
    yAxis: {
      type: 'category',
      data: top.map((row) => row.name),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#e2e8f0' } },
      axisLabel: { color: '#64748b', fontSize: 11, width: 110, overflow: 'truncate' },
    },
    series: [
      {
        name: labels[0],
        type: 'bar',
        data: top.map((row) => row.invoiceCents / 100),
        itemStyle: { color: FLOW_COLORS.invoice, borderRadius: [0, 3, 3, 0] },
      },
      {
        name: labels[1],
        type: 'bar',
        data: top.map((row) => row.paidCents / 100),
        itemStyle: { color: FLOW_COLORS.payment, borderRadius: [0, 3, 3, 0] },
      },
    ],
  };

  return (
    <ChartCard
      title={title}
      extra={<span className="text-muted">{labels.join(' / ')}</span>}
      option={option}
      height={height}
      loading={loading}
      empty={top.length === 0}
    />
  );
}
