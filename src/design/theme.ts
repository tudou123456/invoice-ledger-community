import type { ThemeConfig } from 'antd';
import { tokens } from './tokens';

export const themeConfig: ThemeConfig = {
  token: {
    colorPrimary: tokens.color.brand,
    colorInfo: tokens.color.brand,
    colorSuccess: tokens.color.success,
    colorWarning: tokens.color.warning,
    colorError: tokens.color.danger,
    colorTextBase: tokens.color.text,
    colorTextSecondary: tokens.color.textMuted,
    colorBorder: tokens.color.border,
    colorBorderSecondary: tokens.color.borderSoft,
    colorBgLayout: tokens.color.bg,
    colorBgContainer: tokens.color.surface,
    borderRadius: tokens.radius.md,
    borderRadiusLG: tokens.radius.lg,
    controlHeight: tokens.controlHeight,
    fontSize: tokens.font.md,
    fontFamily: tokens.fontFamily,
    boxShadowSecondary: tokens.shadow.lg,
  },
  components: {
    Layout: {
      headerBg: tokens.color.surface,
      siderBg: tokens.nav['bg-from'],
      bodyBg: tokens.color.bg,
      headerHeight: 56,
      headerPadding: '0 18px',
    },
    Menu: {
      itemBg: 'transparent',
      subMenuItemBg: 'transparent',
      itemSelectedBg: tokens.nav['active-bg'],
      itemSelectedColor: tokens.nav.active,
      itemColor: tokens.nav.text,
      itemHoverBg: 'rgba(148, 163, 184, 0.10)',
      itemHoverColor: tokens.nav.active,
      itemHeight: 38,
      itemMarginInline: 10,
      itemBorderRadius: 6,
      groupTitleColor: tokens.nav.muted,
      groupTitleFontSize: 11,
      iconSize: 17,
      collapsedIconSize: 18,
      fontSize: tokens.font.md,
    },
    Table: {
      headerBg: '#f7f9fd',
      headerColor: tokens.color.textSecondary,
      headerSplitColor: 'transparent',
      borderColor: tokens.color.borderSoft,
      rowHoverBg: '#f7faff',
      cellPaddingBlock: 9,
      cellPaddingInline: 12,
    },
    Card: {
      paddingLG: 16,
    },
    Button: {
      primaryShadow: 'none',
      defaultShadow: 'none',
      fontWeight: 500,
      borderRadius: tokens.radius.md,
    },
    Input: {
      activeShadow: '0 0 0 3px rgba(29, 78, 216, 0.10)',
    },
    Select: {
      optionSelectedBg: tokens.color.brandSoft,
    },
    Tabs: {
      itemSelectedColor: tokens.color.brand,
      inkBarColor: tokens.color.brand,
      titleFontSize: tokens.font.md,
      horizontalItemGutter: 26,
    },
    Modal: {
      borderRadiusLG: tokens.radius.xl,
      titleFontSize: 17,
    },
    Drawer: {
      paddingLG: 24,
    },
    Tag: {
      borderRadiusSM: 6,
    },
    Progress: {
      defaultColor: tokens.color.brand,
    },
  },
};
