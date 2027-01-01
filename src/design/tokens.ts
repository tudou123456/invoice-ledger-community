export const tokens = {
  color: {
    brand: '#1E4FA3',
    brandStrong: '#173D80',
    brandBright: '#3b82f6',
    brandSoft: '#eff4ff',
    text: '#0f172a',
    textSecondary: '#475569',
    textMuted: '#64748b',
    textFaint: '#94a3b8',
    bg: '#F5F7FA',
    surface: '#ffffff',
    border: '#e5eaf2',
    borderSoft: '#eef2f8',
    borderStrong: '#d7e0ec',
    success: '#087851',
    warning: '#B75C05',
    danger: '#C52F3A',
    violet: '#7c3aed',
  },
  nav: {
    'bg-from': '#ffffff',
    'bg-to': '#ffffff',
    text: '#334155',
    muted: '#65738a',
    active: '#1E4FA3',
    'active-bg': '#eaf1fc',
    line: '#e5eaf2',
  },
  radius: {
    sm: 6,
    md: 8,
    lg: 10,
    xl: 12,
    full: 999,
  },
  space: {
    xxs: 4,
    xs: 8,
    sm: 12,
    md: 16,
    lg: 20,
    xl: 24,
    xxl: 32,
    huge: 40,
  },
  font: {
    xs: 12,
    sm: 13,
    md: 14,
    lg: 16,
    xl: 18,
    xxl: 24,
    display: 30,
  },
  shadow: {
    sm: '0 1px 2px rgba(15, 23, 42, 0.025)',
    md: '0 10px 30px -18px rgba(15, 23, 42, 0.24), 0 2px 6px rgba(15, 23, 42, 0.04)',
    lg: '0 24px 48px -24px rgba(15, 23, 42, 0.28), 0 4px 12px rgba(15, 23, 42, 0.05)',
  },
  controlHeight: 36,
  fontFamily:
    '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
} as const;

function toKebabCase(value: string): string {
  return value.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
}

function setVars(root: HTMLElement, prefix: string, values: Record<string, string | number>) {
  for (const [key, value] of Object.entries(values)) {
    root.style.setProperty(`--${prefix}-${toKebabCase(key)}`, String(value));
  }
}

export function applyCssVars(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  setVars(root, 'color', tokens.color);
  setVars(root, 'nav', tokens.nav);
  setVars(root, 'radius', tokens.radius);
  setVars(root, 'space', tokens.space);
  setVars(root, 'font', tokens.font);
  setVars(root, 'shadow', tokens.shadow);

  // 兼容旧样式变量，逐步由上面的语义变量替代。
  root.style.setProperty('--brand', tokens.color.brand);
  root.style.setProperty('--brand-strong', tokens.color.brandStrong);
  root.style.setProperty('--brand-soft', tokens.color.brandSoft);
  root.style.setProperty('--bg', tokens.color.bg);
  root.style.setProperty('--surface', tokens.color.surface);
  root.style.setProperty('--border', tokens.color.border);
  root.style.setProperty('--border-strong', tokens.color.borderStrong);
  root.style.setProperty('--border-soft', tokens.color.borderSoft);
  root.style.setProperty('--text', tokens.color.text);
  root.style.setProperty('--muted', tokens.color.textMuted);
  root.style.setProperty('--muted-2', tokens.color.textFaint);
  root.style.setProperty('--success', tokens.color.success);
  root.style.setProperty('--warning', tokens.color.warning);
  root.style.setProperty('--danger', tokens.color.danger);
  root.style.setProperty('--violet', tokens.color.violet);
  root.style.setProperty('--shadow-sm', tokens.shadow.sm);
  root.style.setProperty('--shadow-md', tokens.shadow.md);
  root.style.setProperty('--radius', `${tokens.radius.lg}px`);
}
