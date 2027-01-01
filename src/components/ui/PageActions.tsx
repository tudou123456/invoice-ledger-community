import type { ReactNode } from 'react';
import { Button, Space } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';

interface PageActionsProps {
  /** 页面的唯一主操作，固定排在最后。 */
  primary?: ReactNode;
  /** 次要操作，按传入顺序排在主操作左侧。 */
  children?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  refreshLabel?: string;
}

/**
 * 页面操作区统一布局：刷新在最左，次要操作居中，主操作最右。
 * 用 children 传次要操作，避免每个页面各写一套顺序。
 */
export function PageActions({
  primary,
  children,
  onRefresh,
  refreshing,
  refreshLabel = '刷新',
}: PageActionsProps) {
  return (
    <Space wrap>
      {onRefresh ? (
        <Button icon={<ReloadOutlined />} loading={refreshing} onClick={onRefresh}>
          {refreshLabel}
        </Button>
      ) : null}
      {children}
      {primary}
    </Space>
  );
}
