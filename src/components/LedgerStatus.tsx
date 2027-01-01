import { Popover } from 'antd';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { formatMoney, formatMoneyNumber } from '@/lib/money';
import type { LedgerRow } from '@/api/client';
type Props = { side: BusinessSide; row: LedgerRow; byPeriod: boolean; gap?: string };
export function LedgerStatusHead({
  side,
}: {
  side: BusinessSide;
  gap?: string;
  explain?: boolean;
}) {
  const t = SIDE_TERMS[side];
  return (
    <div className="ledger-track ledger-track--head">
      <span>{t.invoiceAmount}</span>
      <span>{t.paymentAmount}</span>
      <span>票款差额</span>
    </div>
  );
}
function LedgerSnapshot({ side, row }: Props) {
  const t = SIDE_TERMS[side];
  return (
    <div className="ledger-snapshot">
      <strong>{row.name}</strong>
      <div>
        {t.invoiceAmount}
        <strong>{formatMoney(row.invoiceCents)}</strong>
      </div>
      <div>
        {t.paymentAmount}
        <strong>{formatMoney(row.paidCents)}</strong>
      </div>
      <div>
        {row.label}
        <strong>{formatMoney(Math.abs(row.gapCents))}</strong>
      </div>
    </div>
  );
}
export function LedgerStatus(props: Props & { onOpen?: () => void }) {
  const { row, side, gap, onOpen } = props,
    t = SIDE_TERMS[side];
  if (row.state === 'empty') return <span className="ledger-track__empty">暂无往来</span>;
  const items = [
    { label: t.invoice, cents: row.invoiceCents, tone: 'done' },
    { label: t.payment, cents: row.paidCents, tone: 'done' },
    {
      label: row.label,
      cents: Math.abs(row.gapCents),
      tone: row.gapCents > 0 ? 'due' : row.gapCents < 0 ? 'over' : 'done',
    },
  ];
  const cells = items.map((item) => (
    <span className={'ledger-track__item is-' + item.tone} key={item.label}>
      <span className="ledger-track__label">{item.label}</span>
      <strong>{formatMoneyNumber(item.cents)}</strong>
    </span>
  ));
  if (!onOpen)
    return (
      <div className="ledger-track-block">
        <LedgerStatusHead side={side} gap={gap} />
        <div className="ledger-track">{cells}</div>
      </div>
    );
  const name = row.name,
    description = items.map((i) => i.label + formatMoney(i.cents));
  return (
    <Popover
      content={<LedgerSnapshot {...props} />}
      trigger={['hover', 'focus']}
      mouseEnterDelay={0.32}
      placement="top"
    >
      <button
        className="ledger-track ledger-track--row"
        type="button"
        aria-label={[name, ...description, '查看详情'].join('，')}
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
      >
        {cells}
      </button>
    </Popover>
  );
}
