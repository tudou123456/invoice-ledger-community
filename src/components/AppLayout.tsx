import { Suspense, lazy, useEffect, useState } from 'react';
import { Alert, Button, Drawer, Dropdown, Layout, Menu, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import {
  FileTextOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  PlusOutlined,
  SearchOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { useMeta } from '@/features/catalog/api';
import { useCan } from '@/features/auth/AuthContext';
import { DrawerUser, UserMenu } from '@/features/auth/UserMenu';
import { useIsCompact, useIsMobile } from '@/lib/useMediaQuery';
import {
  NAVIGATION,
  firstAccessiblePath,
  homePathOf,
  menuGroupsOf,
  peerPathOf,
  quickActionsOf,
  selectedKeyOf,
  sideOf,
  titleOf,
  type AppSide,
} from '@/lib/navigation';
import { LoadingBlock } from './ui/LoadingBlock';
import { MobileQuickSheet } from './mobile/MobileQuickSheet';
import { MobileTabBar } from './mobile/MobileTabBar';

const CommandPalette = lazy(() =>
  import('./CommandPalette').then((module) => ({ default: module.CommandPalette })),
);
export type { AppSide };

const { Sider, Header, Content } = Layout;

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [drawerLocation, setDrawerLocation] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandMounted, setCommandMounted] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const isMobile = useIsMobile();
  const isCompact = useIsCompact();
  const navigate = useNavigate();
  const location = useLocation();
  const mobileOpen = drawerLocation === location.key;
  const setMobileOpen = (open: boolean) => setDrawerLocation(open ? location.key : null);
  const can = useCan();
  const { data: meta } = useMeta();
  const side: AppSide = sideOf(location.pathname);
  const companyName = meta?.companyShortName || meta?.companyName || '票册社区版';

  // ---- 按权限收口 ----
  const salesHome = homePathOf('sales', can);
  const purchaseHome = homePathOf('purchase', can);
  const sideHome = side === 'purchase' ? purchaseHome : salesHome;
  // 当前这一侧整个都没权限时（比如直接输了网址），品牌和菜单回到有权限的那一侧
  const shellSide: AppSide = sideHome ? side : side === 'purchase' ? 'sales' : 'purchase';
  const nav = NAVIGATION[shellSide];
  const homePath = sideHome || firstAccessiblePath(can);
  // 菜单和底部导航跟着「当前能用的那一侧」走：直接输了没权限那一侧的网址时，
  // 侧栏是空的就没法从菜单离开 403 页了
  const menuItems = menuGroupsOf(shellSide, can) as MenuProps['items'];
  const selectedKey = selectedKeyOf(location.pathname, side, can);
  // 当前页面存在但没有权限：标题直接说明，而不是显示一个进不去的页面名
  const title = selectedKey === '' ? '没有权限' : titleOf(location.pathname, side);
  const quickItems = quickActionsOf(side, can);
  const canBackup = can('settings.backup');
  const canCreateInvoice = can(
    side === 'purchase' ? 'purchase.invoices.create' : 'sales.invoices.create',
  );
  // 只有一侧有权限时不显示切换；两侧都没有时由下面的无权限页面接管
  const showModeSwitch = Boolean(salesHome) && Boolean(purchaseHome);
  const { brandName, documentTitle } = nav;

  const openCommand = () => {
    setCommandMounted(true);
    setCommandOpen(true);
  };
  useEffect(() => {
    document.title = `${title} · ${documentTitle}`;
  }, [title, documentTitle]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandMounted(true);
        setCommandOpen(true);
        return;
      }
      if (event.altKey && event.key.toLowerCase() === 'n' && canCreateInvoice) {
        event.preventDefault();
        navigate(side === 'purchase' ? '/purchase/invoices?new=1' : '/invoices?new=1');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [navigate, side, canCreateInvoice]);

  const quickMenuItems: MenuProps['items'] = quickItems.map((action) => ({
    key: action.key,
    icon: action.icon,
    label: action.label,
    onClick: () => navigate(action.path),
  }));

  const navMenu = (
    <Menu
      mode="inline"
      selectedKeys={selectedKey ? [selectedKey] : []}
      items={menuItems}
      className="app-menu"
      onClick={({ key }) => {
        navigate(key);
        setMobileOpen(false);
      }}
    />
  );

  const brandIcon = shellSide === 'purchase' ? <ShoppingCartOutlined /> : <FileTextOutlined />;

  const brand = (
    <div
      className="brand"
      onClick={() => navigate(homePath)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          navigate(homePath);
        }
      }}
      role="button"
      tabIndex={0}
    >
      <div className="brand__mark">{brandIcon}</div>
      <div className="brand__text">
        <div className="brand__name">{brandName}</div>
        <Tooltip title={meta?.lanUrls[0] ?? meta?.companyName ?? companyName} placement="right">
          <div className="brand__company">{companyName}</div>
        </Tooltip>
      </div>
    </div>
  );

  const siderFoot = (
    <div className="sider-foot">
      <div className="sider-foot__line">
        <span className="sider-dot" />
        数据仅存本机
      </div>
      <div className="sider-foot__meta">
        <span>v{meta?.appVersion}</span>
        {canBackup ? (
          <button
            type="button"
            onClick={() =>
              navigate(
                side === 'purchase' ? '/purchase/settings?tab=backup' : '/settings?tab=backup',
              )
            }
          >
            数据备份
          </button>
        ) : null}
      </div>
    </div>
  );

  const modeSwitch = showModeSwitch ? (
    <div className="mode-switch" role="group" aria-label="业务模式">
      <button
        type="button"
        className={`mode-switch__btn${side === 'sales' ? ' is-active' : ''}`}
        onClick={() => navigate(peerPathOf(location.pathname, 'sales', can))}
        aria-pressed={side === 'sales'}
      >
        销售管理
      </button>
      <button
        type="button"
        className={`mode-switch__btn${side === 'purchase' ? ' is-active' : ''}`}
        onClick={() => navigate(peerPathOf(location.pathname, 'purchase', can))}
        aria-pressed={side === 'purchase'}
      >
        采购管理
      </button>
    </div>
  ) : null;

  // 账号没有任何权限：不渲染外壳，给出说明和退出入口

  return (
    <Layout className="app-shell">
      {!isCompact ? (
        <Sider
          width={200}
          collapsedWidth={0}
          collapsible
          collapsed={collapsed}
          trigger={null}
          className="app-sider"
        >
          {brand}
          {navMenu}
          {siderFoot}
        </Sider>
      ) : null}

      <Drawer
        open={isCompact && mobileOpen}
        placement="left"
        width={272}
        onClose={() => setMobileOpen(false)}
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
        title={null}
        closable={false}
        rootClassName="nav-drawer"
      >
        {brand}
        {showModeSwitch ? (
          <div className="drawer-mode">
            <span className="drawer-mode__label">业务模式</span>
            {modeSwitch}
          </div>
        ) : null}
        {navMenu}
        <DrawerUser
          onNavigate={(path) => {
            setMobileOpen(false);
            navigate(path);
          }}
        />
        {siderFoot}
      </Drawer>

      <Layout className="app-body">
        <Header className="app-header">
          <div className="header-left">
            {isMobile ? (
              <>
                <Button
                  type="text"
                  className="mobile-menu-btn"
                  icon={<MenuOutlined />}
                  onClick={() => setMobileOpen(true)}
                  aria-label="打开导航菜单"
                />
                <button
                  type="button"
                  className="mobile-brand"
                  onClick={() => navigate(homePath)}
                  aria-label={shellSide === 'purchase' ? '回到采购工作台' : '回到工作台'}
                >
                  {brandIcon}
                </button>
                <span className="header-mobile-title">{title}</span>
              </>
            ) : (
              <>
                <Button
                  type="text"
                  className="collapse-btn"
                  icon={isCompact || collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={() =>
                    isCompact ? setMobileOpen(true) : setCollapsed((value) => !value)
                  }
                  aria-label={isCompact || collapsed ? '展开菜单' : '收起菜单'}
                />
                {modeSwitch}
              </>
            )}
          </div>
          <div className="header-right">
            <Button
              type="text"
              className="header-search-btn"
              icon={<SearchOutlined />}
              onClick={openCommand}
              aria-label="搜索（Ctrl+K）"
            >
              搜索 <kbd>Ctrl K</kbd>
            </Button>
            <span className="header-date">{dayjs().format('YYYY年M月D日 dddd')}</span>
            {!isMobile && quickItems.length > 0 ? (
              <Dropdown
                menu={{ items: quickMenuItems }}
                trigger={['click']}
                placement="bottomRight"
              >
                <Button type="primary" icon={<PlusOutlined />} className="quick-btn">
                  快速登记
                </Button>
              </Dropdown>
            ) : null}
            <UserMenu />
          </div>
        </Header>
        <Content className="app-main">
          <div className="app-content">
            {meta?.demo && (
              <Alert
                showIcon
                type="warning"
                message="演示账本 · 仅供试用，正常关闭后清除"
                style={{ marginBottom: 12 }}
              />
            )}
            <Suspense fallback={<LoadingBlock rows={10} />}>
              <Outlet key={side} />
            </Suspense>
          </div>
        </Content>
      </Layout>
      {commandMounted ? (
        <Suspense fallback={null}>
          <CommandPalette
            open={commandOpen}
            onClose={() => setCommandOpen(false)}
            side={shellSide}
          />
        </Suspense>
      ) : null}
      {isMobile ? (
        <>
          <MobileTabBar side={shellSide} onQuickAdd={() => setQuickOpen(true)} />
          <MobileQuickSheet side={shellSide} open={quickOpen} onClose={() => setQuickOpen(false)} />
        </>
      ) : null}
    </Layout>
  );
}
