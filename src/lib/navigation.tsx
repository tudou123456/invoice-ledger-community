import type { ReactNode } from 'react';
import {
  BarChartOutlined,
  DashboardOutlined,
  FolderOpenOutlined,
  FileTextOutlined,
  SettingOutlined,
  TeamOutlined,
  WalletOutlined,
} from '@ant-design/icons';

export type AppSide = 'sales' | 'purchase';

export type NavGroup = '业务' | '档案库' | '分析' | '系统';

/**
 * 权限判断：传一个权限 key，或传一组 key（任一满足即可）。
 * 省略时等于全部放行——单测和不需要登录态的场景沿用这个默认值。
 */
export type PermissionCheck = (permission: string | readonly string[]) => boolean;

const allowAll: PermissionCheck = () => true;

export interface NavQuickAction {
  label: string;
  description: string;
  tone: 'blue' | 'green' | 'violet' | 'amber';
  path: string;
}

export interface NavPage {
  /** 路由路径，同时作为菜单 key。 */
  key: string;
  label: string;
  /** 手机底栏/窄屏使用的短标签。 */
  shortLabel: string;
  icon: ReactNode;
  group: NavGroup;
  /** 进入这个页面需要的「查看」权限；数组表示任一满足即可。 */
  view: string | readonly string[];
  /** 登记、新建这类动作需要的「新增」权限。 */
  create?: string;
  /** 同一分组内的排序，数字越小越靠前。 */
  order?: number;
  /** 另一业务模式下对等页面；没有对等页面时切换到工作台。 */
  peer?: string;
  /** 是否进入手机底部导航。 */
  mobileTab?: boolean;
  /** 桌面/手机快速登记动作。 */
  quick?: NavQuickAction;
  /** 新建/登记动作路径。 */
  createPath?: string;
  /** 批量导入路径。批量导入也算新增，沿用 create 权限。 */
  importPath?: string;
  importLabel?: string;
}

export interface SideNavigation {
  title: string;
  subtitle: string;
  documentTitle: string;
  brandName: string;
  pages: NavPage[];
}

const SETTINGS_VIEW_PERMISSIONS = ['settings.view'];

const catalogPage: NavPage = {
  key: '/categories',
  label: '分类管理',
  shortLabel: '分类',
  icon: <FolderOpenOutlined />,
  group: '档案库',
  view: 'sales.categories.view',
  order: 70,
  peer: '/purchase/categories',
};
const SALES_NAV: SideNavigation = {
  title: '销售管理',
  subtitle: '销售发票归档、收款核对与统计分析',
  documentTitle: '销售管理 · 票册社区版',
  brandName: '销售管理',
  pages: [
    {
      key: '/',
      label: '工作台',
      shortLabel: '工作台',
      icon: <DashboardOutlined />,
      group: '业务',
      view: 'sales.dashboard.view',
      order: 10,
      peer: '/purchase',
      mobileTab: true,
    },
    {
      key: '/invoices',
      label: '已开发票',
      shortLabel: '发票',
      icon: <FileTextOutlined />,
      group: '业务',
      view: 'sales.invoices.view',
      create: 'sales.invoices.create',
      order: 40,
      peer: '/purchase/invoices',
      mobileTab: true,
      quick: {
        label: '登记发票',
        description: '手动登记一张已开发票',
        tone: 'blue',
        path: '/invoices?new=1',
      },
      createPath: '/invoices?new=1',
      importPath: '/invoices?import=1',
      importLabel: '批量导入发票',
    },
    {
      key: '/payments',
      label: '收款管理',
      shortLabel: '收款',
      icon: <WalletOutlined />,
      group: '业务',
      view: 'sales.payments.view',
      create: 'sales.payments.create',
      order: 50,
      peer: '/purchase/payments',
      mobileTab: true,
      quick: {
        label: '登记收款',
        description: '记录客户收款，不要求先开票',
        tone: 'green',
        path: '/payments?new=1',
      },
      createPath: '/payments?new=1',
    },
    {
      key: '/customers/ledger',
      label: '客户台账',
      shortLabel: '客户台账',
      icon: <WalletOutlined />,
      group: '业务',
      view: 'sales.customers.view',
      order: 20,
      mobileTab: true,
      peer: '/purchase/suppliers/ledger',
    },
    {
      key: '/customers',
      label: '客户档案',
      shortLabel: '客户档案',
      icon: <TeamOutlined />,
      group: '档案库',
      view: 'sales.customers.view',
      create: 'sales.customers.create',
      order: 60,
      peer: '/purchase/suppliers',
      quick: {
        label: '新建客户',
        description: '建立客户档案与税号',
        tone: 'violet',
        path: '/customers?new=1',
      },
      createPath: '/customers?new=1',
    },
    catalogPage,
    {
      key: '/reports',
      label: '经营月报',
      shortLabel: '报表',
      icon: <BarChartOutlined />,
      group: '分析',
      view: 'sales.reports.view',
      order: 80,
      peer: '/purchase/reports',
    },
    {
      key: '/settings',
      label: '系统设置',
      shortLabel: '设置',
      icon: <SettingOutlined />,
      group: '系统',
      view: SETTINGS_VIEW_PERMISSIONS,
      order: 100,
      peer: '/purchase/settings',
    },
  ],
};

const PURCHASE_NAV: SideNavigation = {
  title: '采购管理',
  subtitle: '采购发票归档、付款核对与统计分析',
  documentTitle: '采购管理 · 票册社区版',
  brandName: '采购管理',
  pages: [
    {
      key: '/purchase',
      label: '工作台',
      shortLabel: '工作台',
      icon: <DashboardOutlined />,
      group: '业务',
      view: 'purchase.dashboard.view',
      order: 10,
      peer: '/',
      mobileTab: true,
    },
    {
      key: '/purchase/invoices',
      label: '已收发票',
      shortLabel: '收票',
      icon: <FileTextOutlined />,
      group: '业务',
      view: 'purchase.invoices.view',
      create: 'purchase.invoices.create',
      order: 40,
      peer: '/invoices',
      mobileTab: true,
      quick: {
        label: '登记收票',
        description: '登记一张供应商发票',
        tone: 'blue',
        path: '/purchase/invoices?new=1',
      },
      createPath: '/purchase/invoices?new=1',
      importPath: '/purchase/invoices?import=1',
      importLabel: '批量导入已收发票',
    },
    {
      key: '/purchase/payments',
      label: '付款管理',
      shortLabel: '付款',
      icon: <WalletOutlined />,
      group: '业务',
      view: 'purchase.payments.view',
      create: 'purchase.payments.create',
      order: 50,
      peer: '/payments',
      mobileTab: true,
      quick: {
        label: '登记付款',
        description: '记录供应商付款，不要求先收票',
        tone: 'green',
        path: '/purchase/payments?new=1',
      },
      createPath: '/purchase/payments?new=1',
    },
    {
      key: '/purchase/suppliers/ledger',
      label: '供应商台账',
      shortLabel: '供应商台账',
      icon: <WalletOutlined />,
      group: '业务',
      view: 'purchase.suppliers.view',
      order: 20,
      mobileTab: true,
      peer: '/customers/ledger',
    },
    {
      key: '/purchase/suppliers',
      label: '供应商档案',
      shortLabel: '供应商档案',
      icon: <TeamOutlined />,
      group: '档案库',
      view: 'purchase.suppliers.view',
      create: 'purchase.suppliers.create',
      order: 60,
      peer: '/customers',
      quick: {
        label: '新建供应商',
        description: '建立供应商档案与税号',
        tone: 'violet',
        path: '/purchase/suppliers?new=1',
      },
      createPath: '/purchase/suppliers?new=1',
    },
    {
      ...catalogPage,
      key: '/purchase/categories',
      view: 'purchase.categories.view',
      peer: '/categories',
    },
    {
      key: '/purchase/reports',
      label: '经营月报',
      shortLabel: '报表',
      icon: <BarChartOutlined />,
      group: '分析',
      view: 'purchase.reports.view',
      order: 80,
      peer: '/reports',
    },
    {
      key: '/purchase/settings',
      label: '系统设置',
      shortLabel: '设置',
      icon: <SettingOutlined />,
      group: '系统',
      view: SETTINGS_VIEW_PERMISSIONS,
      order: 100,
      peer: '/settings',
    },
  ],
};

export const NAVIGATION: Record<AppSide, SideNavigation> = {
  sales: SALES_NAV,
  purchase: PURCHASE_NAV,
};

const GROUP_ORDER: NavGroup[] = ['业务', '档案库', '分析', '系统'];

export function isPurchasePath(pathname: string): boolean {
  return pathname === '/purchase' || pathname.startsWith('/purchase/');
}

export function sideOf(pathname: string): AppSide {
  return isPurchasePath(pathname) ? 'purchase' : 'sales';
}

/** 最长前缀匹配，保证 /purchase 不会吃掉 /purchase/invoices。 */
function matchPage(pathname: string, side: AppSide): NavPage | undefined {
  const pages = NAVIGATION[side].pages;
  const matched = pages
    .filter((page) => pathname === page.key || pathname.startsWith(`${page.key}/`))
    .sort((a, b) => b.key.length - a.key.length);
  return matched[0];
}

/** 路径对应的页面模型；不属于任何页面（如 /preview/*、/login）时返回 undefined。 */
export function pageOfPath(pathname: string): NavPage | undefined {
  return matchPage(pathname, sideOf(pathname));
}

/**
 * 进入某个路径需要的「查看」权限：导航模型里的页面取各自的 view，
 * 两个文档预览页按文档类型算。不属于任何页面时返回 null（不限制）。
 * 路由守卫和「登录后回不去就换落脚点」都以这里为准，避免两处各写一份。
 */
export function viewPermissionOf(pathname: string): string | readonly string[] | null {
  return pageOfPath(pathname)?.view ?? null;
}

function canSee(page: NavPage, can: PermissionCheck): boolean {
  return can(page.view);
}

/** 当前登录人能看到的页面；can 省略时是全部页面。 */
export function visiblePagesOf(side: AppSide, can: PermissionCheck = allowAll): NavPage[] {
  return NAVIGATION[side].pages.filter((page) => canSee(page, can));
}

/** 这一侧的首页：第一个有权限的页面。整侧都没有权限时返回空字符串。 */
export function homePathOf(side: AppSide, can: PermissionCheck = allowAll): string {
  return visiblePagesOf(side, can)[0]?.key ?? '';
}

/** 登录后、或从没有权限的页面退回时去的地方：销售侧首页，其次采购侧首页。 */
export function firstAccessiblePath(can: PermissionCheck = allowAll): string {
  return homePathOf('sales', can) || homePathOf('purchase', can);
}

export function selectedKeyOf(
  pathname: string,
  side: AppSide,
  can: PermissionCheck = allowAll,
): string {
  const page = matchPage(pathname, side);
  // 当前页面没有权限时不高亮任何菜单项，而不是错标到首页上；
  // 不属于任何页面的路径（如 /preview/*）照旧高亮首页。
  if (page) return canSee(page, can) ? page.key : '';
  return homePathOf(side, can);
}

export function titleOf(pathname: string, side: AppSide): string {
  return matchPage(pathname, side)?.label ?? NAVIGATION[side].title;
}

/**
 * 当前页面在另一侧的对等路径；对等页面没有权限时退到那一侧的首页，
 * 整侧都没有权限时返回空字符串（调用方不应提供这个跳转）。
 */
export function peerPathOf(
  pathname: string,
  target: AppSide,
  can: PermissionCheck = allowAll,
): string {
  const current = sideOf(pathname);
  if (current === target) return pathname;
  const page = matchPage(pathname, current);
  const peerKey = page?.peer ?? NAVIGATION[target].pages[0].key;
  const peer = NAVIGATION[target].pages.find((item) => item.key === peerKey);
  if (peer && canSee(peer, can)) return peer.key;
  return homePathOf(target, can);
}

export interface MenuGroup {
  type: 'group';
  label: NavGroup;
  children: { key: string; icon: ReactNode; label: string }[];
}

export function menuGroupsOf(side: AppSide, can: PermissionCheck = allowAll): MenuGroup[] {
  const groups: MenuGroup[] = [];
  for (const group of GROUP_ORDER) {
    const children = visiblePagesOf(side, can)
      .filter((page) => page.group === group)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((page) => ({ key: page.key, icon: page.icon, label: page.label }));
    if (children.length > 0) groups.push({ type: 'group', label: group, children });
  }
  return groups;
}

/** 手机底部导航：工作台 / 业务 / 发票 / 收付款。 */
export function mobileTabsOf(side: AppSide, can: PermissionCheck = allowAll): NavPage[] {
  return visiblePagesOf(side, can).filter((page) => page.mobileTab);
}

/** 快速登记动作；顺序由导航模型统一决定。没有「新增」权限的动作不出现。 */
export function quickActionsOf(
  side: AppSide,
  can: PermissionCheck = allowAll,
): (NavQuickAction & { key: string; icon: ReactNode })[] {
  return visiblePagesOf(side, can)
    .filter((page): page is NavPage & { quick: NavQuickAction } => Boolean(page.quick))
    .filter((page) => page.create === undefined || can(page.create))
    .map((page) => ({ key: page.key, icon: page.icon, ...page.quick }));
}

export interface CommandItem {
  key: string;
  label: string;
  icon: ReactNode;
  path: string;
  hint?: string;
}

/** 命令面板动作：新建/导入优先，然后打开各页面。都只列当前登录人有权限的。 */
export function commandsOf(side: AppSide, can: PermissionCheck = allowAll): CommandItem[] {
  const pages = visiblePagesOf(side, can);
  const commands: CommandItem[] = [];
  for (const page of pages) {
    if (page.createPath && page.create && can(page.create)) {
      commands.push({
        key: `create-${page.key}`,
        label: page.quick?.label ?? `新建${page.label}`,
        icon: page.icon,
        path: page.createPath,
        hint: page.key === '/invoices' || page.key === '/purchase/invoices' ? 'Alt+N' : undefined,
      });
    }
  }
  for (const page of pages) {
    if (page.importPath && page.create && can(page.create)) {
      commands.push({
        key: `import-${page.key}`,
        label: page.importLabel ?? '批量导入',
        icon: page.icon,
        path: page.importPath,
      });
    }
  }
  for (const page of pages) {
    commands.push({
      key: `open-${page.key}`,
      label: `打开${page.label}`,
      icon: page.icon,
      path: page.key,
    });
  }
  return commands;
}
