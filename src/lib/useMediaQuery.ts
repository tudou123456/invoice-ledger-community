import { useCallback, useSyncExternalStore } from 'react';

export const MOBILE_QUERY = '(max-width: 767px)';
export const COMPACT_QUERY = '(max-width: 991px)';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
      const mediaQueryList = window.matchMedia(query);
      mediaQueryList.addEventListener('change', onStoreChange);
      return () => mediaQueryList.removeEventListener('change', onStoreChange);
    },
    [query],
  );

  return useSyncExternalStore(
    subscribe,
    () => (typeof window === 'undefined' ? false : window.matchMedia(query).matches),
    () => false,
  );
}

/** 手机宽度（< 768px）：底部导航、全屏弹窗、卡片列表。 */
export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_QUERY);
}

/** 平板及以下（< 992px）：侧边栏收起为抽屉。 */
export function useIsCompact(): boolean {
  return useMediaQuery(COMPACT_QUERY);
}
