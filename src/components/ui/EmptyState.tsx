import type { ReactNode } from 'react';
import { Empty } from 'antd';

interface EmptyStateProps {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}

export function EmptyState({ title = '暂无数据', description, action, compact }: EmptyStateProps) {
  return (
    <div className={`ui-empty${compact ? ' is-compact' : ''}`}>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          <div className="ui-empty__text">
            <div className="ui-empty__title">{title}</div>
            {description ? <div className="ui-empty__desc">{description}</div> : null}
          </div>
        }
      >
        {action ?? (null as ReactNode)}
      </Empty>
    </div>
  );
}
