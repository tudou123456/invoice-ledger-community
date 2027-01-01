import type { Key, ReactNode } from 'react';
import { Pagination } from 'antd';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { LoadingBlock } from './LoadingBlock';
import { usePageBounds } from './usePageBounds';

interface MobileListProps<T> {
  data: T[];
  rowKey: (item: T) => Key;
  renderItem: (item: T) => ReactNode;
  loading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: ReactNode;
  emptyAction?: ReactNode;
  pagination?: {
    current: number;
    pageSize: number;
    total: number;
    onChange: (page: number, pageSize: number) => void;
  };
}

export function MobileList<T>({
  data,
  rowKey,
  renderItem,
  loading,
  isError,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  pagination,
}: MobileListProps<T>) {
  const changingPage = usePageBounds(pagination, !loading && !isError && !data.length);
  if (isError) return <ErrorState onRetry={onRetry} />;
  if (changingPage || (loading && data.length === 0)) return <LoadingBlock rows={6} />;
  if (data.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }
  return (
    <div className="mobile-list">
      {data.map((item) => (
        <div className="mobile-card" key={rowKey(item)}>
          {renderItem(item)}
        </div>
      ))}
      {pagination && pagination.total > pagination.pageSize ? (
        <div className="mobile-list__pagination">
          <Pagination
            simple
            current={pagination.current}
            pageSize={pagination.pageSize}
            total={pagination.total}
            onChange={pagination.onChange}
          />
        </div>
      ) : null}
    </div>
  );
}
