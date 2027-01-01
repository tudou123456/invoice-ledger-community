import { useCallback, useEffect, useState } from 'react';
import { useSearchParams, useLocation } from 'react-router-dom';

/** 新路由只消费一次。表单在绘制前就有预填值，提交渲染后再移除地址栏的动作参数。 */
export function useRouteAction(active: boolean, clear: () => void): boolean {
  const { key } = useLocation();
  const [consumed, setConsumed] = useState<string | null>(null);
  const pending = active && key !== consumed;
  if (pending) setConsumed(key);
  useEffect(() => {
    if (active) clear();
  }, [active, clear]);
  return pending;
}

export function readString(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key);
  return value && value.trim() ? value : undefined;
}

export function readNumber(params: URLSearchParams, key: string): number | undefined {
  const value = Number(params.get(key));
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export function readPage(params: URLSearchParams, fallback = 1): number {
  const value = Number(params.get('page'));
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function useUpdateSearchParams() {
  const [params, setParams] = useSearchParams();
  return useCallback(
    (
      patch: Record<string, string | number | undefined | null>,
      options: { resetPage?: boolean } = {},
    ) => {
      const next = new URLSearchParams(params);
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === null || value === '') next.delete(key);
        else next.set(key, String(value));
      }
      if (options.resetPage !== false && !('page' in patch)) next.set('page', '1');
      setParams(next, { replace: true });
    },
    [params, setParams],
  );
}

/**
 * 读取一次性动作参数（如 ?new=1），并在消费后清除，支持同一页面内重复触发。
 */
export function useActionParam(key: string): [boolean, () => void] {
  const [params, setParams] = useSearchParams();
  const active = params.get(key) === '1';
  const clear = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete(key);
    setParams(next, { replace: true });
  }, [params, setParams, key]);
  return [active, clear];
}
