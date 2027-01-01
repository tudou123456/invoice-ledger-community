import { PlusOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCan } from '@/features/auth/AuthContext';
import { mobileTabsOf, quickActionsOf, type AppSide } from '@/lib/navigation';

interface MobileTabBarProps {
  onQuickAdd: () => void;
  side?: AppSide;
}

function isActive(pathname: string, key: string): boolean {
  if (key === '/' || key === '/purchase') return pathname === key;
  return pathname === key || pathname.startsWith(`${key}/`);
}

export function MobileTabBar({ onQuickAdd, side = 'sales' }: MobileTabBarProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const can = useCan();
  const tabs = mobileTabsOf(side, can);
  // 一个登记动作都没有时（只读角色）不显示中间的加号，底栏按实际项数均分
  const hasQuickAdd = quickActionsOf(side, can).length > 0;
  const columnCount = tabs.length + (hasQuickAdd ? 1 : 0);

  const renderTab = (tab: (typeof tabs)[number]) => {
    const active = isActive(pathname, tab.key);
    return (
      <button
        key={tab.key}
        type="button"
        className={`mobile-tabbar__item${active ? ' is-active' : ''}`}
        onClick={() => navigate(tab.key)}
        aria-current={active ? 'page' : undefined}
      >
        <span className="mobile-tabbar__icon">{tab.icon}</span>
        <span>{tab.shortLabel}</span>
      </button>
    );
  };

  return (
    <nav
      className="mobile-tabbar"
      aria-label="底部导航"
      style={
        columnCount !== 5
          ? { gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {tabs.slice(0, 2).map(renderTab)}
      {hasQuickAdd ? (
        <button
          type="button"
          className="mobile-tabbar__fab"
          onClick={onQuickAdd}
          aria-label="快速登记"
        >
          <PlusOutlined />
        </button>
      ) : null}
      {tabs.slice(2).map(renderTab)}
    </nav>
  );
}
