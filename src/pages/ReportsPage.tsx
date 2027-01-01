import { useState } from 'react';
import {
  App,
  Button,
  DatePicker,
  Checkbox,
  Select,
  Space,
  Tag,
  Drawer,
  Table,
  Row,
  Col,
  Statistic,
} from 'antd';
import { ExportOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Page } from '@/components/ui/Page';
import { PageActions } from '@/components/ui/PageActions';
import { FilterBar } from '@/components/ui/FilterBar';
import { DataTable } from '@/components/ui/DataTable';
import { SectionCard } from '@/components/ui/SectionCard';
import { Statement, type Scope } from '@/components/Statement';
import { InvoiceDetailDrawer, type Doc } from '@/components/InvoiceDetailDrawer';
import { Presets } from '@/components/TemplatePanel';
import { formatMoney } from '@/lib/money';
import { api, useData, query, invalidate } from '@/api/client';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
export default function ReportsPage({ side }: { side: BusinessSide }) {
  const terms = SIDE_TERMS[side],
    [params] = useSearchParams(),
    client = useQueryClient(),
    { message } = App.useApp();
  const current = dayjs().format('YYYY-MM');
  const [month, setMonth] = useState(current),
    [check, setCheck] = useState(params.get('check') || ''),
    [keyword, setKeyword] = useState(''),
    [sort, setSort] = useState('gap');
  const [page, setPage] = useState(1),
    [selected, open] = useState<any>(),
    [recordPage, setRecord] = useState(1),
    [all, expand] = useState(false),
    [doc, setDoc] = useState<Doc | null>(null),
    [printing, print] = useState<Scope | null>(null);
  const q = query({ side, month, check, keyword, sort, page, pageSize: 15 }),
    list = useData('/api/insights?' + q),
    t = list.data?.totals;
  const detailMonth = all ? 'all' : month;
  const details = useData(
    '/api/insights/records?' +
      query({ side, partyId: selected?.id, month: detailMonth, page: recordPage, pageSize: 15 }),
    !!selected,
  );
  const reset = () => {
    setPage(1);
    setMonth(current);
    setCheck('');
    setKeyword('');
    setSort('gap');
  };
  const refresh = async () => {
    try {
      await api('/api/insights?' + q + '&refresh=1');
      await invalidate(client);
      message.success('已复查原件');
    } catch (e) {
      message.error((e as Error).message);
    }
  };
  const statement = (partyId: number, period: string) =>
    print({
      partyId,
      side,
      ...(period === 'all'
        ? {}
        : {
            from: period + '-01',
            to: dayjs(period + '-01')
              .endOf('month')
              .format('YYYY-MM-DD'),
          }),
    });
  const metrics: [string, number][] = t
    ? [
        [terms.invoice + '净额', t.invoiceCents],
        [terms.payment + '合计', t.paidCents],
        ['票多于款', t.positiveCents],
        ['款多于票', t.negativeCents],
      ]
    : [];
  return (
    <Page
      title="经营月报"
      actions={
        <PageActions
          onRefresh={() => void refresh()}
          refreshLabel="重新检查"
          primary={
            <Button type="primary" icon={<ExportOutlined />} href={'/api/insights/sheet?' + q}>
              导出月报
            </Button>
          }
        />
      }
    >
      <FilterBar
        search={{
          value: keyword,
          placeholder: terms.party + '名称或税号',
          onSearch: (v) => {
            setKeyword(v ?? '');
            setPage(1);
          },
        }}
        onReset={reset}
      >
        <DatePicker
          picker="month"
          disabled={month === 'all'}
          value={month === 'all' ? null : dayjs(month + '-01')}
          allowClear={false}
          onChange={(v) => {
            setMonth(v.format('YYYY-MM'));
            setPage(1);
          }}
        />
        <Checkbox
          checked={month === 'all'}
          onChange={(e) => {
            setMonth(e.target.checked ? 'all' : current);
            setPage(1);
          }}
        >
          全部期间
        </Checkbox>
        <Select
          value={check}
          style={{ width: 155 }}
          onChange={(v) => {
            setCheck(v);
            setPage(1);
          }}
          options={[
            { value: '', label: '全部单位' },
            { value: 'invoice', label: '缺发票原件' },
            { value: 'payment', label: '缺流水凭证' },
          ]}
        />
        <Select
          value={sort}
          style={{ width: 150 }}
          options={[
            { value: 'gap', label: '差额较大优先' },
            { value: 'missing', label: '待补较多优先' },
            { value: 'name', label: '按名称排序' },
          ]}
          onChange={(v) => {
            setSort(v);
            setPage(1);
          }}
        />
        <Presets
          side={side}
          choose={(item) => {
            reset();
            setMonth(
              item.period === 'all'
                ? 'all'
                : item.period === 'previous'
                  ? dayjs().subtract(1, 'month').format('YYYY-MM')
                  : current,
            );
            setCheck(item.check || '');
          }}
        />
      </FilterBar>
      <Row gutter={[12, 12]}>
        {metrics.map(([key, value]) => (
          <Col key={key} xs={12} lg={6}>
            <SectionCard>
              <Statistic
                valueStyle={{ fontSize: 'clamp(16px,1.6vw,24px)', overflowWrap: 'anywhere' }}
                title={key}
                value={formatMoney(value)}
              />
            </SectionCard>
          </Col>
        ))}
      </Row>
      <SectionCard className="table-card" noPadding>
        <DataTable<any>
          rowKey="id"
          dataSource={list.data?.units ?? []}
          loading={list.isFetching}
          scroll={{ x: 940 }}
          isError={list.isError}
          onRetry={() => void list.refetch()}
          pagination={{
            current: page,
            pageSize: 15,
            total: list.data?.total ?? 0,
            onChange: (p) => setPage(p),
            showSizeChanger: false,
          }}
          columns={[
            {
              title: terms.party,
              dataIndex: 'name',
              fixed: 'left',
              width: 155,
              render: (n, r) => (
                <Button
                  type="link"
                  style={{ paddingInline: 0, whiteSpace: 'normal', height: 'auto' }}
                  onClick={() => {
                    setRecord(1);
                    expand(false);
                    open(r);
                  }}
                >
                  {n}
                </Button>
              ),
            },
            ...[terms.invoice + '净额', terms.payment + '合计', '本期差额', '全期差额'].map(
              (title, i) => ({
                title,
                align: 'right' as const,
                render: (_: unknown, r: any) =>
                  formatMoney(r[['invoiceCents', 'paidCents', 'gapCents', 'allGapCents'][i]]),
              }),
            ),
            { title: '待补发票', render: (_, r) => r.missingInvoices + r.unavailableInvoices },
            { title: '待补流水', render: (_, r) => r.missingPayments + r.unavailablePayments },
            {
              title: '操作',
              render: (_, r) => (
                <Button type="link" onClick={() => statement(r.id, month)}>
                  对账单
                </Button>
              ),
            },
          ]}
        />
      </SectionCard>
      <Drawer
        open={!!selected}
        title={selected?.name}
        width="min(860px,100%)"
        onClose={() => open(undefined)}
      >
        <Space wrap>
          {month !== 'all' && (
            <Button
              onClick={() => {
                expand(!all);
                setRecord(1);
              }}
            >
              {all ? '回到本月' : '查看全部月份'}
            </Button>
          )}
          <Button onClick={() => statement(selected.id, detailMonth)}>对账单</Button>
        </Space>
        <p>票款差额按所选期间的发票净额减去{terms.payment}合计计算，跨期收付请结合全期差额核对。</p>
        <Table<any>
          rowKey={(r) => r.kind + r.id}
          size="small"
          scroll={{ x: 620 }}
          loading={details.isLoading}
          dataSource={details.data?.items ?? []}
          pagination={{
            current: recordPage,
            pageSize: 15,
            total: details.data?.total ?? 0,
            onChange: (p) => setRecord(p),
            showSizeChanger: false,
          }}
          columns={[
            { title: '日期', dataIndex: 'date' },
            { title: '类型', dataIndex: 'type' },
            { title: '票号或方式', dataIndex: 'description' },
            { title: '金额', render: (_, r) => formatMoney(r.amountCents) },
            {
              title: '原件',
              render: (_, r) => (
                <Tag>
                  {r.originalStatus === 'missing'
                    ? '未上传'
                    : r.originalStatus === 'unavailable'
                      ? '失效'
                      : '已上传'}
                </Tag>
              ),
            },
            {
              title: '操作',
              render: (_, r) => (
                <Button
                  type="link"
                  onClick={() => setDoc({ side, id: r.id, invoice: r.kind === 'invoice' })}
                >
                  查看原单
                </Button>
              ),
            },
          ]}
        />
      </Drawer>
      {printing && <Statement scope={printing} onClose={() => print(null)} />}
      {doc && <InvoiceDetailDrawer {...doc} onClose={() => setDoc(null)} />}
    </Page>
  );
}
