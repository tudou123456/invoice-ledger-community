import { Dropdown } from 'antd';
import type { DropdownProps, MenuProps } from 'antd';

interface RowActionsProps extends Omit<DropdownProps, 'menu'> {
  /** 已经按权限过滤过的菜单项。 */
  items: MenuProps['items'];
}

/**
 * 表格行、手机卡片上的「更多操作」下拉。
 * 当前账号在这一行没有任何可做的操作时整个按钮不渲染，避免点开是空的。
 */
export function RowActions({ items, children, ...rest }: RowActionsProps) {
  if (!items || items.length === 0) return null;
  return (
    <Dropdown {...rest} menu={{ items }}>
      {children}
    </Dropdown>
  );
}
