import { useData } from '@/api/client';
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
