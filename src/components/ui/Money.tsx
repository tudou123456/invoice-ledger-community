import { formatMoney } from '@/lib/money';

type MoneyTone = 'auto' | 'positive' | 'negative' | 'muted' | 'default';

interface MoneyProps {
  value: number | null | undefined;
  tone?: MoneyTone;
  strong?: boolean;
  className?: string;
}

export function Money({ value, tone = 'auto', strong, className }: MoneyProps) {
  const resolved =
    tone === 'auto'
      ? (value ?? 0) > 0
        ? 'positive'
        : (value ?? 0) < 0
          ? 'negative'
          : 'default'
      : tone;
  return (
    <span
      className={`money money--${resolved}${strong ? ' is-strong' : ''} ${className ?? ''}`.trim()}
    >
      {formatMoney(value)}
    </span>
  );
}
