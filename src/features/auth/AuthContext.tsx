import { useEffect, createContext, useContext, ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, changes, invalidate } from '@/api/client';
import { AuthBootstrapError, AuthLoading } from './AuthFrame';
type Account = { id: number; name: string; role: 'admin' | 'editor' | 'reader' };
type Session = { user: Account | null; setup: boolean; codeRequired: boolean };
const context = createContext<Session>({ user: null, setup: false, codeRequired: false });
export function useAuth() {
  const s = useContext(context),
    u = s.user;
  return {
    ...s,
    user: u
      ? {
          ...u,
          displayName: u.name,
          username: u.name,
          roleName: { admin: '管理员', reader: '只读会计', editor: '录入员' }[u.role],
        }
      : null,
  };
}
export function useCan() {
  const { user } = useAuth();
  function allowed(key: string): boolean {
    if (!user) return false;
    if (key === 'settings.backup') return user.role === 'admin';
    if (key === 'settings.view') return true;
    if (
      !/^(sales|purchase)\.(dashboard|invoices|payments|customers|suppliers|reports|categories)\.(view|create|edit|delete|export|update)$/.test(
        key,
      )
    )
      return false;
    return key.endsWith('.view') || key.endsWith('.export') || user.role !== 'reader';
  }
  return (key: string | readonly string[]) =>
    typeof key === 'string' ? allowed(key) : key.some(allowed);
}
export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => api<Session>('/api/session'),
    retry: false,
  });
  const { pathname } = useLocation(),
    navigate = useNavigate();
  useEffect(() => {
    const expire = () => {
      client.removeQueries({ queryKey: ['records'] });
      void client.invalidateQueries({ queryKey: ['session'] });
    };
    const other = () => {
      void client.invalidateQueries({ queryKey: ['session'] });
      if (session.data?.user) void invalidate(client);
    };
    changes?.addEventListener('message', other);
    window.addEventListener('session-expired', expire);
    return () => {
      changes?.removeEventListener('message', other);
      window.removeEventListener('session-expired', expire);
    };
  }, [client, session.data?.user]);
  const loginPath = session.data?.setup ? '/setup' : '/login';
  const redirect = session.data && !session.data.user && pathname !== loginPath;
  const home = session.data?.user && (pathname === '/login' || pathname === '/setup');
  useEffect(() => {
    if (redirect || home) navigate(home ? '/' : loginPath, { replace: true });
  }, [redirect, home, navigate, loginPath]);
  if (session.isError) return <AuthBootstrapError onRetry={() => void session.refetch()} />;
  if (!session.data || home || redirect) return <AuthLoading />;
  return <context.Provider value={session.data}>{children}</context.Provider>;
}
