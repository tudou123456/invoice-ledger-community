import type { ReactNode } from 'react';
import { Card, Empty, Skeleton } from 'antd';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import type { EChartsCoreOption } from 'echarts/core';
import { echarts } from '@/lib/echarts';

interface ChartCardProps {
  title: string;
  extra?: ReactNode;
  option: EChartsCoreOption;
  height?: number;
  loading?: boolean;
  empty?: boolean;
}

export function ChartCard({ title, extra, option, height = 280, loading, empty }: ChartCardProps) {
  return (
    <Card className="section-card chart-card" title={title} extra={extra}>
      {loading ? (
        <Skeleton active paragraph={{ rows: 6 }} />
      ) : empty ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数据" />
      ) : (
        <ReactEChartsCore
          echarts={echarts}
          option={option}
          style={{ height }}
          notMerge
          lazyUpdate
        />
      )}
    </Card>
  );
}
