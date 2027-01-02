import { useData } from '@/api/client';
import type { Catalog } from '../../../shared/types/catalog';
export const useCatalog = () => useData<Catalog>('/api/v1/catalog');
export function useMeta() {
  const health = useData('/api/health');
  return {
    ...health,
    data: {
      companyName: '票册社区版',
      companyShortName: '票册社区版',
      appVersion: health.data?.version,
      lanUrls: [],
      demo: health.data?.demo,
    },
  };
}
