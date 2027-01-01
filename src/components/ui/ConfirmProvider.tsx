import { useCallback, type ReactNode } from 'react';
import { App as AntApp } from 'antd';
import { ConfirmContext, type ConfirmOptions } from './useConfirm';
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { modal } = AntApp.useApp();
  const confirm = useCallback(
    (options: ConfirmOptions) => {
      modal.confirm({
        title: options.title,
        content: options.content,
        okText: options.okText ?? '确定',
        cancelText: '取消',
        okButtonProps: options.danger ? { danger: true } : undefined,
        onOk: options.onOk,
      });
    },
    [modal],
  );
  return <ConfirmContext.Provider value={confirm}>{children}</ConfirmContext.Provider>;
}
