import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { App } from 'antd';
export function useLogout() {
  const client = useQueryClient();
  const { message } = App.useApp();
  return async () => {
    try {
      await api('/api/logout', { method: 'POST' });
      client.clear();
      window.location.replace('/login');
    } catch (e) {
      message.error((e as Error).message);
    }
  };
}
