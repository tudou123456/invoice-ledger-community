import { useEffect } from 'react';
import type { PaginationProps } from 'antd';

/** 删除末页最后一条记录或打开旧链接后，回到仍有数据的最后一页。 */
export function usePageBounds(
  pagination:
    false | Pick<PaginationProps, 'current' | 'pageSize' | 'total' | 'onChange'> | undefined,
  ready: boolean,
) {
  const { current, pageSize, total, onChange } = pagination || {};
  const last = total && pageSize ? Math.ceil(total / pageSize) : 0;
  const outOfBounds = ready && last > 0 && !!current && current > last && !!onChange;
  useEffect(() => {
    if (outOfBounds && pageSize) onChange?.(last, pageSize);
  }, [outOfBounds, last, pageSize, onChange]);
  return outOfBounds;
}
