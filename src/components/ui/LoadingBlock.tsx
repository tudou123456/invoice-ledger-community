import { Skeleton } from 'antd';

export function LoadingBlock({ rows = 4 }: { rows?: number }) {
  return (
    <div className="ui-loading">
      <Skeleton active paragraph={{ rows }} />
    </div>
  );
}
