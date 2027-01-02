import type { ReactNode } from 'react';
import dayjs from 'dayjs';
import {
  ArrowRightOutlined,
  WalletOutlined,
  FileTextOutlined,
  BankOutlined,
  FileSearchOutlined,
} from '@ant-design/icons';
import { Button } from 'antd';
import { SectionCard } from '@/components/ui/SectionCard';
import { MetricLabel } from '@/components/ui/MetricLabel';
import { formatMoney } from '@/lib/money';
import { METRIC_DEFS, SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { useIsMobile } from '@/lib/useMediaQuery';
import { useCan } from '@/features/auth/AuthContext';

/** 工作台通用指标，销售/采购各自映射到这个结构。 */
export interface WorkbenchKpis {
  month: string;
  monthAmountCents: number;
  monthPaidCents: number;
  monthCount: number;
  pending: number;
  excess: number;
  bills: number;
  proofs: number;
}
interface TrendPointLike {
  label: string;
  amountCents: number;
  paidCents: number;
}
type Navigate = (path: string) => void;
function monthDates(month: string) {
  const start = dayjs(month + '-01');
  return '?dateFrom=' + month + '-01&dateTo=' + start.endOf('month').format('YYYY-MM-DD');
}
function monthDelta(current: number, previous: number | undefined, compact = false): ReactNode {
  if (previous === undefined) return null;
  if (previous === 0) {
    return current === 0 ? null : <span className="month-metric__delta is-up">上月无数据</span>;
  }
  const ratio = (current - previous) / previous;
  return (
    <span className={`month-metric__delta ${ratio >= 0 ? 'is-up' : 'is-down'}`}>
      {ratio >= 0 ? '+' : ''}
      {formatMoney(current - previous)} {compact ? '较上月' : '较上月整月'}
    </span>
  );
}

export function MonthCockpitCard({
  side,
  kpis,
  trend,
  onNavigate,
}: {
  side: BusinessSide;
  kpis: WorkbenchKpis;
  trend: TrendPointLike[];
  onNavigate: Navigate;
}) {
  const terms = SIDE_TERMS[side];
  const isMobile = useIsMobile();
  // 点金额和「查看台账」都是跳转入口，按目标页面的「查看」权限显示
  const can = useCan();
  const current = trend[trend.length - 1];
  const previous = trend[trend.length - 2];
  const dates = monthDates(kpis.month);
  const rows = [
    {
      key: 'invoice',
      label: terms.invoiceAmount,
      value: kpis.monthAmountCents,
      count: `${kpis.monthCount} 张${terms.invoice}`,
      delta: monthDelta(current?.amountCents ?? 0, previous?.amountCents, isMobile),
      path: terms.invoicePath + dates,
      definition: METRIC_DEFS.invoiceAmount.definition,
      permission: `${side}.invoices.view`,
    },
    {
      key: 'payment',
      label: terms.paymentAmount,
      value: kpis.monthPaidCents,
      count: '',
      delta: monthDelta(current?.paidCents ?? 0, previous?.paidCents, isMobile),
      path: terms.paymentPath + dates,
      definition: METRIC_DEFS.paymentAmount.definition,
      permission: `${side}.payments.view`,
    },
  ];

  return (
    <SectionCard
      className="month-cockpit"
      title="本月经营"
      extra={
        can(side === 'sales' ? 'sales.customers.view' : 'purchase.suppliers.view') ? (
          <Button type="link" size="small" onClick={() => onNavigate(`${terms.partyPath}/ledger`)}>
            查看{terms.party}台账
          </Button>
        ) : null
      }
    >
      <div
        className="month-cockpit__grid"
        style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}
      >
        {rows
          .filter((row) => can(row.permission))
          .map((row) => (
            <button
              type="button"
              key={row.key}
              className={'month-cockpit__item month-cockpit__item--' + row.key}
              onClick={() => onNavigate(row.path)}
            >
              <span className="month-cockpit__label">
                <MetricLabel definition={row.definition}>{row.label}</MetricLabel>
              </span>
              <strong className="month-cockpit__value">{formatMoney(row.value)}</strong>
              <span className="month-cockpit__foot">
                {row.count ? <span className="text-muted">{row.count}</span> : null}
                {row.delta}
              </span>
            </button>
          ))}
      </div>
    </SectionCard>
  );
}

export function ActionInbox({
  side,
  kpis,
  onNavigate,
}: {
  side: BusinessSide;
  kpis: WorkbenchKpis;
  onNavigate: Navigate;
}) {
  const terms = SIDE_TERMS[side];
  // 每一项点击都跳到对应页面，按目标页面的「查看」权限显示
  const path = terms.partyPath + '/ledger?period=month&gap=';
  const pending = monthDates(kpis.month) + '&original=pending';
  const items = [
    {
      title: '票多于款',
      icon: <BankOutlined />,
      value: formatMoney(kpis.pending),
      empty: kpis.pending === 0,
      path: path + 'moreBills',
    },
    {
      title: '款多于票',
      icon: <WalletOutlined />,
      value: formatMoney(kpis.excess),
      empty: kpis.excess === 0,
      path: path + 'morePayments',
    },
    {
      title: '待补发票原件',
      icon: <FileTextOutlined />,
      value: kpis.bills + ' 张',
      empty: kpis.bills === 0,
      path: terms.invoicePath + pending,
    },
    {
      title: '待补' + terms.payment + '凭证',
      icon: <FileSearchOutlined />,
      value: kpis.proofs + ' 笔',
      empty: kpis.proofs === 0,
      path: terms.paymentPath + pending,
    },
  ];
  if (!items.length) return null;
  return (
    <SectionCard title="需要处理" className="work-tasks" extra={<span>本月发生 · 分项核对</span>}>
      <div className="task-grid">
        {items.map((item) => (
          <button key={item.title} type="button" onClick={() => onNavigate(item.path)}>
            <span>
              {item.icon}
              {item.title}
              <ArrowRightOutlined />
            </span>
            <strong className={item.empty ? 'is-empty' : undefined}>{item.value}</strong>
          </button>
        ))}
      </div>
    </SectionCard>
  );
}
