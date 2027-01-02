import { LedgerSearch, PriorityParties } from '@/components/dashboard/LedgerShortcuts';
import { Button, Col, Row } from 'antd';
import { FileExcelOutlined, PlusOutlined, TeamOutlined, WalletOutlined } from '@ant-design/icons';
import type { EChartsOption } from 'echarts';
import { useNavigate } from 'react-router-dom';
import { useCan } from '@/features/auth/AuthContext';
import { Page } from '@/components/ui/Page';
import { PageActions } from '@/components/ui/PageActions';
import { ChartCard } from '@/components/ui/ChartCard';
import { SectionCard } from '@/components/ui/SectionCard';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { InvoiceStatusTag } from '@/components/StatusTags';
import {
  ActionInbox,
  MonthCockpitCard,
  type WorkbenchKpis,
} from '@/components/dashboard/WorkbenchPanels';
import { formatMoney, formatMoneyShort } from '@/lib/money';
import { useIsMobile } from '@/lib/useMediaQuery';
import { FLOW_COLORS, TOOLTIP_STYLE } from '@/lib/chartTheme';

import { useData } from '@/api/client';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
interface Overview {
  totals: Record<string, number>;
  months: { month: string; billed: number; paid: number }[];
  top: { name: string; amountCents: number; count: number }[];
  recent: {
    id: number;
    invoiceNo: string;
    name: string;
    issueDate: string;
    invoiceStatus: 'normal' | 'void' | 'red';
    amountInclTaxCents: number;
  }[];
}
export default function DashboardPage({ side }: { side: BusinessSide }) {
  const terms = SIDE_TERMS[side],
    sales = side === 'sales';
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { data, isLoading, isError, refetch } = useData<Overview>('/api/overview?side=' + side);
  // 工作台按钮按目标模块的权限显示；接口那一层还有服务端把关
  const can = useCan();
  const actions = (
    <PageActions
      primary={
        can(side + '.invoices.create') ? (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate(terms.invoicePath + '?new=1')}
          >
            {sales ? '登记发票' : '登记收票'}
          </Button>
        ) : undefined
      }
    >
      {can(sales ? 'sales.customers.view' : 'purchase.suppliers.view') ? (
        <Button icon={<TeamOutlined />} onClick={() => navigate(terms.partyPath + '/ledger')}>
          {terms.party}台账
        </Button>
      ) : null}
      {can(side + '.invoices.create') ? (
        <Button
          icon={<FileExcelOutlined />}
          onClick={() => navigate(terms.invoicePath + '?import=1')}
        >
          批量导入
        </Button>
      ) : null}
      {can(side + '.payments.create') ? (
        <Button icon={<WalletOutlined />} onClick={() => navigate(terms.paymentPath + '?new=1')}>
          {terms.registerPayment}
        </Button>
      ) : null}
    </PageActions>
  );
  // 手机端这些操作已收进底部「+」快速登记面板，避免首屏被按钮占满。
  const pageActions = isMobile ? undefined : actions;

  if (isLoading) {
    return (
      <Page title="工作台" actions={pageActions}>
        <LoadingBlock rows={10} />
      </Page>
    );
  }

  if (isError || !data) {
    return (
      <Page title="工作台">
        <ErrorState message="请确认服务正在运行，然后重试。" onRetry={() => void refetch()} />
      </Page>
    );
  }

  const { totals: kpis, top: topCustomers, recent: recentInvoices } = data;
  const trend = data.months.map((r) => ({
    label: Number(r.month.slice(-2)) + '月',
    amountCents: r.billed,
    paidCents: r.paid,
  }));
  const workbenchKpis: WorkbenchKpis = {
    month: data.months[data.months.length - 1].month,
    monthAmountCents: kpis.invoiceCents,
    monthCount: kpis.invoiceCount,
    monthPaidCents: kpis.paidCents,
    pending: kpis.positiveCents,
    excess: kpis.negativeCents,
    bills: kpis.unavailableInvoices + kpis.missingInvoices,
    proofs: kpis.unavailablePayments + kpis.missingPayments,
  };
  const maxCustomer = Math.max(1, ...topCustomers.map((item) => item.amountCents));
  // 「最近开票」的跳转入口按发票页的查看权限显示
  const canOpenInvoices = can(side + '.invoices.view');

  const trendOption: EChartsOption = {
    color: [FLOW_COLORS.invoice, FLOW_COLORS.payment],
    tooltip: {
      trigger: 'axis',
      ...TOOLTIP_STYLE,
      formatter: (params) => {
        const list = Array.isArray(params) ? params : [params];
        return list
          .map(
            (item) => `${item.marker}${item.seriesName}：${formatMoney(Number(item.value) * 100)}`,
          )
          .join('<br/>');
      },
    },
    legend: {
      data: [terms.invoiceAmount, terms.paymentAmount],
      right: 0,
      top: 0,
      itemWidth: 12,
      itemHeight: 8,
      textStyle: { color: '#64748b', fontSize: 12 },
    },
    grid: { left: 6, right: 12, top: 38, bottom: 4, containLabel: true },
    xAxis: {
      type: 'category',
      data: trend.map((point) => point.label),
      axisLine: { lineStyle: { color: '#e2e8f0' } },
      axisTick: { show: false },
      axisLabel: { color: '#94a3b8', fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: '#f1f5f9' } },
      axisLabel: {
        color: '#94a3b8',
        fontSize: 11,
        formatter: (value: number) => formatMoneyShort(value * 100),
      },
    },
    series: [
      {
        name: terms.invoiceAmount,
        type: 'bar',
        barWidth: 18,
        z: 2,
        data: trend.map((point) => point.amountCents / 100),
        itemStyle: { color: FLOW_COLORS.invoice, borderRadius: [4, 4, 0, 0] },
      },
      {
        name: terms.paymentAmount,
        type: 'line',
        z: 3,
        symbol: 'circle',
        symbolSize: 6,
        data: trend.map((point) => point.paidCents / 100),
        lineStyle: { width: 2, type: 'dashed', color: FLOW_COLORS.payment },
        itemStyle: { color: FLOW_COLORS.payment, borderColor: '#fff', borderWidth: 2 },
      },
    ],
  };

  return (
    <Page title="工作台" actions={pageActions}>
      <LedgerSearch side={side} />
      <MonthCockpitCard side={side} kpis={workbenchKpis} trend={trend} onNavigate={navigate} />
      <ActionInbox side={side} kpis={workbenchKpis} onNavigate={navigate} />
      <PriorityParties side={side} />
      <ChartCard
        title={'近 6 个月' + terms.invoiceAmount + '与' + terms.paymentAmount}
        extra={<span className="text-muted">两组独立 · 按发生日期</span>}
        option={trendOption}
        height={isMobile ? 250 : 300}
        empty={trend.every((point) => !point.amountCents && !point.paidCents)}
      />

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <SectionCard
            title={terms.party + terms.invoiceAmount + ' Top 5'}
            extra={<span className="text-muted">近 6 个月</span>}
          >
            {topCustomers.length === 0 ? (
              <EmptyState compact title={'暂无' + terms.party + terms.invoice + '数据'} />
            ) : (
              <div className="rank-list">
                {topCustomers.map((item, index) => (
                  <div className="rank-item" key={item.name}>
                    <span className="rank-index">{index + 1}</span>
                    <div className="rank-main">
                      <div className="rank-name" title={item.name}>
                        {item.name}
                        <span className="text-muted" style={{ marginLeft: 6, fontSize: 11 }}>
                          {item.count} 张
                        </span>
                      </div>
                      <div className="rank-bar">
                        <span
                          style={{
                            width: `${Math.max(6, (item.amountCents / maxCustomer) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                    <span className="rank-value">{formatMoneyShort(item.amountCents)}</span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </Col>
        <Col xs={24} xl={12}>
          <SectionCard
            title={'最近' + terms.invoice}
            extra={
              canOpenInvoices ? (
                <Button type="link" size="small" onClick={() => navigate(terms.invoicePath + '')}>
                  查看全部
                </Button>
              ) : null
            }
          >
            {recentInvoices.length === 0 ? (
              <EmptyState compact title="还没有发票记录" />
            ) : (
              <div>
                {recentInvoices.map((invoice) => (
                  <div
                    key={invoice.id}
                    className="recent-invoice-row"
                    // 没有发票查看权限时只展示，不做跳转（跳过去会被页面守卫拦下）
                    role={canOpenInvoices ? 'button' : undefined}
                    tabIndex={canOpenInvoices ? 0 : undefined}
                    onClick={
                      canOpenInvoices
                        ? () =>
                            navigate(
                              `${terms.invoicePath}?detail=${invoice.id}&keyword=${encodeURIComponent(invoice.invoiceNo)}`,
                            )
                        : undefined
                    }
                    onKeyDown={
                      canOpenInvoices
                        ? (event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              navigate(
                                `${terms.invoicePath}?detail=${invoice.id}&keyword=${encodeURIComponent(invoice.invoiceNo)}`,
                              );
                            }
                          }
                        : undefined
                    }
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="recent-invoice-row__name">{invoice.name}</div>
                      <div className="recent-invoice-row__meta">
                        {invoice.invoiceNo} · {invoice.issueDate}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div className="money">{formatMoney(invoice.amountInclTaxCents)}</div>
                      <div style={{ marginTop: 3 }}>
                        <InvoiceStatusTag status={invoice.invoiceStatus} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </Col>
      </Row>

      <div className="page-footnote">
        红票扣减，作废发票不计入。差额按{terms.party}逐户汇总，跨期票款请结合原单核对。
      </div>
    </Page>
  );
}
