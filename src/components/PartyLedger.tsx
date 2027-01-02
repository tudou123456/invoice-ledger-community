import { useState, type ReactNode } from 'react';
import {
  Button,
  Collapse,
  Segmented,
  Select,
  Space,
  Statistic,
  type TableProps,
  type MenuProps,
} from 'antd';
import { BarChartOutlined, MoreOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useCan } from '@/features/auth/AuthContext';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { periodMetricLabel, type PeriodValue } from '@/lib/ledgerPeriod';
import { formatDate, lastActivity } from '@/lib/format';
import { formatMoney, formatMoneyNumber as money } from '@/lib/money';
import { useIsMobile, useMediaQuery } from '@/lib/useMediaQuery';
import { useLedgerScope } from '@/lib/useLedgerScope';
import { CategoryFilter } from '@/features/catalog/Classification';
import { LedgerStatus, LedgerStatusHead } from './LedgerStatus';
import { FilterBar } from './ui/FilterBar';
import { PeriodFilter } from './ui/PeriodFilter';
import { DataTable } from './ui/DataTable';
import { MobileList } from './ui/MobileList';
import { RowActions } from './ui/RowActions';
import { PartyTopBarChart } from './ui/PartyTopBarChart';
import { SectionCard } from './ui/SectionCard';

interface Party {
  id: number;
  name: string;
}
import { useLedger, query as toQuery, type LedgerRow as Row } from '@/api/client';
interface Props {
  side: BusinessSide;
  onOpen: (id: number) => void;
  onInvoice: (party: Party) => void;
  onPayment: (party: Party) => void;
}

function amount(cents: number) {
  const value = money(cents);
  return value.length > 11 ? <span className="ledger-value-long">{value}</span> : value;
}

function difference(value: number | null, reverse?: string) {
  if (!value) return <span className="text-muted">—</span>;
  if (value < 0)
    return (
      <span className="ledger-over">
        {reverse && reverse + ' '}
        {amount(-value)}
      </span>
    );
  return <span className="ledger-due">{amount(value)}</span>;
}

function ledgerLabels(side: BusinessSide) {
  const sales = side === 'sales';
  const labels = [sales ? '已开票' : '已收票', sales ? '已收款' : '已付款', '票款差额'];
  return { labels, excess: '款多于票' };
}
export function LedgerDetailSummary({
  side,
  summary,
  period,
}: {
  side: BusinessSide;
  summary: Row;
  period: PeriodValue;
}) {
  const terms = SIDE_TERMS[side];
  const { labels } = ledgerLabels(side);
  const { filters } = useLedgerScope();
  const { invoiceCents, paidCents } = summary;
  const byPeriod = period.preset !== 'all';
  const [expanded, setExpanded] = useState(false);
  const metrics = [
    {
      metric: 'invoice',
      cents: invoiceCents,
      count: summary.invoiceCount + ' 张计入发票',
      last: summary.lastInvoiceDate,
      gap: invoiceCents - paidCents,
      reverse: '款多于票',
    },
    {
      metric: 'payment',
      cents: paidCents,
      count: summary.paymentCount + ' 笔' + terms.payment,
      last: summary.lastPaidAt,
      gap: null,
      reverse: '',
    },
  ] as const;
  return (
    <div className={expanded ? 'ledger-detail' : 'ledger-detail is-compact'}>
      <div className="ledger-detail__heading">
        <strong>{byPeriod ? '期间差额' : '累计差额'}</strong>
        {!expanded && (
          <LedgerStatus side={side} row={summary} byPeriod={byPeriod} gap={filters.gap} />
        )}
        {byPeriod && <span>仅比较所选日期内的发生额</span>}
        {expanded && invoiceCents < 0 && <span className="ledger-over">红冲后发票净额为负</span>}
        <Button
          type="link"
          size="small"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '收起差额' : '展开差额'}
        </Button>
      </div>
      <div
        className="detail-metrics-grid"
        style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}
      >
        {metrics.map((item) => (
          <SectionCard key={item.metric} className="detail-metric-card">
            <Statistic
              title={periodMetricLabel(side, item.metric, period)}
              value={formatMoney(item.cents)}
              valueStyle={{ color: item.cents < 0 ? 'var(--danger)' : 'var(--brand)' }}
            />
            {expanded && (
              <>
                {' '}
                <div className="detail-metric__hint">
                  {item.count} · 最近 {item.last ? formatDate(item.last) : '—'}
                </div>
                {item.gap !== null && (
                  <div className="ledger-detail__gap">
                    <span>{item.gap !== null && item.gap < 0 ? item.reverse : labels[2]}</span>
                    {difference(item.gap)}
                  </div>
                )}
              </>
            )}
          </SectionCard>
        ))}
      </div>
    </div>
  );
}

export function PartyLedger({ side, onOpen, onInvoice, onPayment }: Props) {
  const mobile = useIsMobile();
  const narrow = useMediaQuery('(max-width: 1320px)');
  const stackDate = useMediaQuery('(max-width: 885px), (min-width: 992px) and (max-width: 1100px)');
  const can = useCan();
  const navigate = useNavigate();
  const { period, setPeriod, filters, update, showAmounts } = useLedgerScope();
  const sales = side === 'sales';
  const terms = SIDE_TERMS[side];
  const query = useLedger(side, filters);
  const result = query.isError ? undefined : query.data;
  const rows = result?.items ?? [],
    totals = result?.totals;
  const [chartOpen, setChartOpen] = useState(false);
  const { labels, excess } = ledgerLabels(side);
  const values = [totals?.invoiceCents, totals?.paidCents, totals?.positiveCents],
    reverse = [0, 0, totals?.negativeCents];
  const byPeriod = period.preset !== 'all';
  const renderers: Array<(row: Row) => ReactNode> = [
    (r) => (
      <span className={r.invoiceCents < 0 ? 'ledger-over' : ''}>{amount(r.invoiceCents)}</span>
    ),
    (r) => amount(r.paidCents),
    (r) =>
      r.state === 'empty' ? (
        <span className="text-muted">暂无往来</span>
      ) : r.state === 'even' ? (
        <span className="ledger-settled">票款持平</span>
      ) : (
        difference(r.gapCents, excess)
      ),
  ];
  const gapOptions = ['moreBills', 'morePayments', 'even', 'empty'].map((value, i) => ({
    value,
    label: ['票多于款', '款多于票', '票款持平', '暂无往来'][i],
  }));
  const reset = () =>
    update({
      keyword: undefined,
      categoryId: undefined,
      gap: undefined,
      sort: undefined,
      period: undefined,
      from: undefined,
      to: undefined,
    });
  const pagination = {
    current: filters.page,
    pageSize: filters.pageSize,
    total: result?.total ?? 0,
    onChange: (page: number, pageSize: number) =>
      update({ page: pageSize === filters.pageSize ? page : 1, pageSize }, { resetPage: false }),
  };
  const canInvoice = can(side + '.invoices.create');
  const canPay = can(side + '.payments.create');
  const actionWidth = 80 + (canInvoice ? 54 : 0) + (canPay ? 40 : 0);
  function actions(record: Row) {
    const items: MenuProps['items'] = [];
    const idKey = sales ? 'customerId' : 'supplierId';
    const target = (path: string, type: string) => {
      const params = new URLSearchParams({ [idKey]: String(record.id) });
      {
        if (period.from && period.to) {
          params.set('dateFrom', period.from);
          params.set('dateTo', period.to);
        }
        if (type === 'invoice') params.set('view', 'all');
        else params.set('tab', 'payments');
      }
      navigate(path + '?' + params.toString());
    };
    if (can(side + '.invoices.view'))
      items.push({
        key: 'invoices',
        label: '查看发票',
        onClick: () => target(terms.invoicePath, 'invoice'),
      });
    if (can(side + '.payments.view'))
      items.push({
        key: 'payments',
        label: '查看' + terms.payment,
        onClick: () => target(terms.paymentPath, 'payment'),
      });
    items.push({
      key: 'archive',
      label: terms.party + '档案',
      onClick: () => navigate(terms.partyPath + '?keyword=' + encodeURIComponent(record.name)),
    });
    return (
      <Space className="ledger-actions" size={0} onClick={(e) => e.stopPropagation()}>
        <Button type="link" size="small" onClick={() => onOpen(record.id)}>
          详情
        </Button>
        {canInvoice && (
          <Button type="link" size="small" onClick={() => onInvoice(record)}>
            {sales ? '开发票' : '收票'}
          </Button>
        )}
        {canPay && (
          <Button type="link" size="small" onClick={() => onPayment(record)}>
            {terms.payment}
          </Button>
        )}
        <RowActions items={items} trigger={['click']}>
          <Button size="small" type="text" aria-label="更多操作" icon={<MoreOutlined />} />
        </RowActions>
      </Space>
    );
  }
  const briefColumns: TableProps<Row>['columns'] = [
    {
      title: <LedgerStatusHead side={side} gap={filters.gap} explain />,
      key: 'status',
      width: stackDate ? '43%' : '39%',
      render: (_, r) => (
        <LedgerStatus
          row={r}
          side={side}
          byPeriod={byPeriod}
          gap={filters.gap}
          onOpen={() => onOpen(r.id)}
        />
      ),
    },
    {
      title: '最近往来',
      key: 'last',
      hidden: stackDate,
      width: 104,
      render: (_, r) => <span className="ledger-recent">{lastActivity(r)}</span>,
    },
  ];
  const columns: TableProps<Row>['columns'] = [
    {
      title: terms.party + '名称',
      dataIndex: 'name',
      fixed: showAmounts ? 'left' : undefined,
      ellipsis: showAmounts,
      render: (name: string, r) => (
        <>
          <strong title={name}>{name}</strong>
          {!showAmounts && stackDate && <div className="ledger-recent">{lastActivity(r)}</div>}
        </>
      ),
    },
    ...(showAmounts
      ? labels.map((title, index) => ({
          title,
          key: index,
          align: 'right' as const,
          width: narrow ? (index < 3 ? 83 : 95) : index < 3 ? 108 : 122,
          render: (_: unknown, r: Row) => renderers[index](r),
        }))
      : briefColumns),
    {
      title: '操作',
      key: 'actions',
      width: actionWidth,
      align: 'center',
      fixed: showAmounts ? 'right' : undefined,
      render: (_, r) => actions(r),
    },
  ];
  const listProps = {
    pagination,
    loading: query.isFetching,
    isError: query.isError,
    onRetry: () => void query.refetch(),
    emptyTitle: result?.total ? '当前页没有记录' : '没有符合条件的' + terms.party,
    emptyAction: result?.total ? (
      <Button onClick={() => update({ page: 1 })}>返回第一页</Button>
    ) : (
      <Button onClick={reset}>重置筛选</Button>
    ),
  };
  return (
    <div className="party-ledger">
      <FilterBar
        onReset={reset}
        search={{
          value: filters.keyword,
          width: 254,
          placeholder: terms.party + '名称、税号或联系人',
          onSearch: (keyword) => update({ keyword }),
        }}
        activeCount={
          [filters.keyword, filters.categoryId, filters.gap, byPeriod].filter(Boolean).length
        }
      >
        <PeriodFilter value={period} onChange={setPeriod} />
        <CategoryFilter
          value={filters.categoryId}
          onChange={(categoryId) => update({ categoryId })}
          placeholder={terms.party + '分类'}
        />
        <Select
          aria-label="台账排序"
          value={filters.sort ?? 'recent'}
          options={[
            { value: 'recent', label: '最近往来优先' },
            { value: 'gap', label: '差额较大优先' },
            { value: 'name', label: '名称排序' },
          ]}
          onChange={(sort) => update({ sort })}
          style={{ width: 142 }}
        />
        <Select
          aria-label="差额类型"
          allowClear
          style={{ width: narrow ? 125 : 140 }}
          value={filters.gap}
          placeholder="差额类型"
          onChange={(gap) => update({ gap })}
          options={gapOptions}
        />
      </FilterBar>
      <SectionCard
        noPadding
        className={'table-card ledger-sheet ' + (showAmounts ? 'is-comparison' : 'is-brief')}
      >
        <div className="ledger-caption">
          <Segmented
            size="small"
            aria-label="台账视图"
            value={showAmounts ? 'amounts' : 'brief'}
            options={[
              { label: '简明台账', value: 'brief' },
              { label: '金额对比', value: 'amounts' },
            ]}
            onChange={(value) =>
              update({ view: value === 'amounts' ? 'amounts' : undefined }, { resetPage: false })
            }
          />
          <strong>
            {showAmounts ? '筛选合计 · ' : '共 '}
            {result?.total ?? '—'} 家
          </strong>
          <span>
            {byPeriod ? period.from + ' 至 ' + period.to + ' · 期间差额' : '全部时间 · 累计差额'}
          </span>
          <Button size="small" href={'/api/ledger/sheet?' + toQuery({ side, ...filters })}>
            导出台账
          </Button>
          {showAmounts && <span>单位：元</span>}
          {filters.gap && <span>{gapOptions.find((opt) => opt.value === filters.gap)?.label}</span>}
          {filters.keyword && <span>搜索「{filters.keyword}」</span>}
        </div>
        {showAmounts && (
          <div
            className="ledger-sums"
            style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}
            aria-busy={query.isFetching}
          >
            {labels.map((label, i) => (
              <div key={label}>
                <span>{i === 2 ? '票多于款' : label}</span>
                <strong className={i >= 2 && values[i] ? 'ledger-due' : ''}>
                  {values[i] == null ? '—' : amount(values[i])}
                </strong>
                {!!reverse[i] && (
                  <small className="ledger-over">
                    {excess} {amount(reverse[i])}
                  </small>
                )}
              </div>
            ))}
          </div>
        )}
        {mobile ? (
          <MobileList
            {...listProps}
            data={rows}
            rowKey={(r) => r.id}
            renderItem={(r) => (
              <div onClick={() => onOpen(r.id)}>
                <div className="mobile-card__head">
                  <strong>{r.name}</strong>
                </div>
                {showAmounts ? (
                  <div className="ledger-mobile-values">
                    {renderers.map((render, i) => (
                      <div key={labels[i]}>
                        <span>{labels[i]}</span>
                        <b>{render(r)}</b>
                      </div>
                    ))}
                  </div>
                ) : (
                  <LedgerStatus row={r} side={side} byPeriod={byPeriod} gap={filters.gap} />
                )}
                <small className="text-muted">最近往来 {lastActivity(r)}</small>
                {actions(r)}
              </div>
            )}
          />
        ) : (
          <DataTable<Row>
            {...listProps}
            rowKey="id"
            columns={columns}
            dataSource={rows}
            scroll={showAmounts ? { x: (narrow ? 430 : 550) + actionWidth } : undefined}
            onRow={(r) => ({ className: 'clickable-row', onClick: () => onOpen(r.id) })}
          />
        )}
      </SectionCard>
      <Collapse
        onChange={(keys) => setChartOpen(keys.length > 0)}
        items={[
          {
            key: 'chart',
            label: (
              <Space>
                <BarChartOutlined />
                本页{terms.party}台账 Top 8
              </Space>
            ),
            children: chartOpen && (
              <PartyTopBarChart
                title="金额对比"
                rows={rows}
                labels={[labels[0], labels[1]]}
                loading={query.isFetching}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
