import { createContext, useContext, type ReactNode } from 'react';
export interface ConfirmOptions {
  title: string;
  content?: ReactNode;
  okText?: string;
  danger?: boolean;
  onOk: () => void | Promise<void>;
}

export const ConfirmContext = createContext<((options: ConfirmOptions) => void) | null>(null);

export function useConfirm(): (options: ConfirmOptions) => void {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm 必须在 ConfirmProvider 内使用');
  return confirm;
}
