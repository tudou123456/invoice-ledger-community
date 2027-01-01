import type { ReactNode } from 'react';
import { Table } from 'antd';
import type { TableProps } from 'antd';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { usePageBounds } from './usePageBounds';

interface DataTableProps<T> extends TableProps<T> {
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: ReactNode;
  emptyAction?: ReactNode;
}

export function DataTable<T extends object>({
  isError,
  errorMessage,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  pagination,
  locale,
  ...rest
}: DataTableProps<T>) {
  const changingPage = usePageBounds(
    pagination,
    !rest.loading && !isError && !rest.dataSource?.length,
  );
  if (isError) {
    return <ErrorState message={errorMessage} onRetry={onRetry} />;
  }
  const mergedPagination =
    pagination === false
      ? false
      : {
          pageSizeOptions: [10, 20, 50, 100],
          showSizeChanger: true,
          showTotal: (total: number) => `共 ${total} 条`,
          defaultPageSize: 20,
          ...(pagination ?? {}),
        };
  return (
    <Table<T>
      sticky={{ offsetHeader: 56 }}
      {...rest}
      loading={changingPage || rest.loading}
      pagination={mergedPagination}
      locale={{
        emptyText: (
          <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
        ),
        ...locale,
      }}
    />
  );
}
