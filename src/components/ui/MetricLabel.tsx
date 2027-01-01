import type { ReactNode } from 'react';
import { Tooltip } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';

interface MetricLabelProps {
  children: ReactNode;
  /** 指标怎么算、包含什么、排除什么。 */
  definition: string;
  className?: string;
}

/** 指标名 + 口径提示，避免同一个词在不同页面表示不同数。 */
export function MetricLabel({ children, definition, className }: MetricLabelProps) {
  return (
    <span className={`metric-label ${className ?? ''}`.trim()}>
      {children}
      <Tooltip title={definition}>
        <InfoCircleOutlined className="metric-label__icon" aria-label={definition} />
      </Tooltip>
    </span>
  );
}
