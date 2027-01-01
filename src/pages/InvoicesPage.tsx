import { useState } from 'react';
import { Button, Select, Space, Tag, type TableProps } from 'antd';
import { PlusOutlined, ExportOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { Page } from '@/components/ui/Page';
import { PageActions } from '@/components/ui/PageActions';
import { FilterBar } from '@/components/ui/FilterBar';
import { DateRangeFilter } from '@/components/ui/DateRangeFilter';
import { SectionCard } from '@/components/ui/SectionCard';
import { DataTable } from '@/components/ui/DataTable';
import { MobileList } from '@/components/ui/MobileList';
import { Money } from '@/components/ui/Money';
import { InvoiceStatusTag } from '@/components/StatusTags';
import { InvoiceDetailDrawer } from '@/components/InvoiceDetailDrawer';
import { InvoiceFormModal, methods } from '@/components/InvoiceFormModal';
import { ImportButton } from '@/components/ImportModal';
import { useCan } from '@/features/auth/AuthContext';
import { useIsMobile, useMediaQuery } from '@/lib/useMediaQuery';
import {
  readNumber,
  readString,
  readPage,
  useActionParam,
  useRouteAction,
  useUpdateSearchParams,
} from '@/lib/urlState';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { useData, query, type Party } from '@/api/client';
import { formatDate } from '@/lib/format';
export default function InvoicesPage({ side, invoice }: { side: BusinessSide; invoice: boolean }) {
  const terms = SIDE_TERMS[side],
    sales = side === 'sales',
    action = terms.payment;
  const resource = terms.prefix + (invoice ? 'invoices' : 'payments'),
    url = '/api/v1/' + resource;
  const can = useCan(),
    editable = can(side + '.' + (invoice ? 'invoices' : 'payments') + '.create');
  const [params] = useSearchParams(),
    update = useUpdateSearchParams();
  const partyId = readNumber(params, terms.idKey);
  const filters = {
    keyword: readString(params, 'keyword'),
    dateFrom: readString(params, 'dateFrom'),
    dateTo: readString(params, 'dateTo'),
    [terms.idKey]: partyId,
    status: invoice ? readString(params, 'status') : undefined,
    page: readPage(params),
    pageSize: readNumber(params, 'pageSize') ?? 20,
  };
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editRecord, setEditRecord] = useState<any>(null),
    [redSource, setRedSource] = useState(false),
    [formOpen, setFormOpen] = useState(false);
  const [isNew, clearNew] = useActionParam('new'),
    openNew = useRouteAction(isNew, clearNew);
  const unitId = readNumber(params, sales ? 'prefillCustomerId' : 'prefillSupplierId') ?? partyId;
  const [prefill, setPrefill] = useState<number>(),
    [prefillAmount, setPrefillAmount] = useState<number>();
  if (openNew && editable) {
    setPrefill(unitId);
    setPrefillAmount(readNumber(params, 'prefillAmountCents'));
    setFormOpen(true);
    setEditRecord(null);
    setRedSource(false);
  }
  const selectedUnit = prefill ?? partyId;
  const unit = useData<Party>('/api/v1/' + terms.directory + '/' + selectedUnit, !!selectedUnit);
  const list = useData(url + '?' + query(filters)),
    totals = list.data?.totals;
  const isMobile = useIsMobile(),
    compactColumns = useMediaQuery('(max-width: 1300px)'),
    showExtendedColumns = !compactColumns;
  const rows: any[] = list.data?.items ?? [];
  const cells = (r: any) => (
    <Space size={4} onClick={(e) => e.stopPropagation()}>
      <Button type="link" size="small" onClick={() => setSelectedId(r.id)}>
        详情
      </Button>
      {editable && r.invoiceStatus !== 'void' && (
        <Button
          type="link"
          size="small"
          onClick={() => {
            setEditRecord(r);
            setRedSource(false);
            setFormOpen(true);
          }}
        >
          编辑
        </Button>
      )}
      {editable && invoice && r.invoiceStatus === 'normal' && (
        <Button
          type="link"
          size="small"
          onClick={() => {
            setEditRecord(r);
            setRedSource(true);
            setFormOpen(true);
          }}
        >
          红冲
        </Button>
      )}
    </Space>
  );
  const invoiceColumns: NonNullable<TableProps<any>['columns']> = [
    {
      title: '发票',
      dataIndex: 'invoiceNo',
      width: compactColumns ? 162 : 200,
      render: (_: unknown, record) => (
        <div className="cell-stack">
          <span className="cell-strong">{record.invoiceNo}</span>
          <span className="cell-muted">
            {record.invoiceTypeName}
            {record.invoiceCode ? ` · ${record.invoiceCode}` : ''}
          </span>
        </div>
      ),
    },
    {
      title: terms.party,
      dataIndex: sales ? 'customerName' : 'supplierName',
      width: compactColumns ? 170 : 210,
      render: (_: unknown, record) => (
        <div className="cell-stack">
          <span className="cell-strong">{record.customerName ?? record.supplierName}</span>
          <span className="cell-muted">
            {record.customerTaxNo || record.supplierTaxNo || '未登记税号'}
          </span>
        </div>
      ),
    },
    {
      title: '价税合计',
      dataIndex: 'amountInclTaxCents',
      width: compactColumns ? 142 : 158,
      align: 'right',
      render: (value: number, record) => (
        <div className="cell-stack">
          <Money value={value} strong />
          <span className="cell-muted">{record.note || ''}</span>
        </div>
      ),
    },
    ...(showExtendedColumns
      ? [
          {
            title: '税额',
            dataIndex: 'taxCents',
            width: 110,
            align: 'right' as const,
            render: (value: number) => <Money value={value} tone="muted" />,
          },
        ]
      : []),
    {
      title: '开票日期',
      dataIndex: 'issueDate',
      width: compactColumns ? 100 : 110,
      render: (value: string) => formatDate(value),
    },
    {
      title: '状态',
      dataIndex: 'invoiceStatus',
      width: compactColumns ? 86 : 160,
      render: (_: unknown, record) => (
        <Space
          size={compactColumns ? 2 : 4}
          direction={compactColumns ? 'vertical' : 'horizontal'}
          wrap
        >
          <InvoiceStatusTag status={record.invoiceStatus} />
        </Space>
      ),
    },
  ];
  const paymentColumns: NonNullable<TableProps<any>['columns']> = [
    {
      title: action + '日期',
      dataIndex: 'paidAt',
      width: 110,
      render: (date: string, row) => (
        <div className="cell-stack">
          <span className="nowrap">{formatDate(date)}</span>
          {compactColumns && <span className="cell-muted">#{row.id}</span>}
        </div>
      ),
    },
    {
      title: '编号',
      dataIndex: 'id',
      hidden: compactColumns,
      width: 75,
      render: (id: number) => <span className="cell-muted">#{id}</span>,
    },
    {
      title: sales ? '客户' : '供应商',
      dataIndex: sales ? 'customerName' : 'supplierName',
      render: (name: string, row) => (
        <div className="cell-stack">
          <span className="cell-strong" title={name}>
            {name}
          </span>
          {row.note && (
            <span className="cell-muted" title={row.note}>
              {row.note}
            </span>
          )}
        </div>
      ),
    },
    {
      title: action + (compactColumns ? '金额 / 方式' : '金额'),
      dataIndex: 'amountCents',
      width: compactColumns ? 130 : 150,
      align: 'right',
      render: (value: number, row) => (
        <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
          <Money value={value} tone="positive" strong />
          {compactColumns && <Tag>{methods[row.method]}</Tag>}
        </div>
      ),
    },
    {
      title: '方式',
      dataIndex: 'method',
      hidden: compactColumns,
      width: 90,
      render: (_, row) => <Tag>{methods[row.method]}</Tag>,
    },
    {
      title: '凭证',
      dataIndex: 'attachment',
      width: compactColumns ? 58 : 75,
      render: (_, row) =>
        row.attachment ? (
          <Button
            type="link"
            size="small"
            style={{ padding: 0 }}
            href={'/api/files/' + row.attachment.id + '?view=1'}
            target="_blank"
            rel="noopener"
          >
            查看
          </Button>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
  ];
  const columns: TableProps<any>['columns'] = [
    ...(invoice ? invoiceColumns : paymentColumns),
    { title: '操作', width: editable ? 157 : 75, fixed: 'right', render: (_, r) => cells(r) },
  ];
  const clear = () =>
    update({
      keyword: undefined,
      dateFrom: undefined,
      dateTo: undefined,
      status: undefined,
      [terms.idKey]: undefined,
    });
  const count = [partyId, filters.keyword, filters.dateFrom, filters.dateTo, filters.status].filter(
    Boolean,
  ).length;
  const listProps = {
    isError: list.isError,
    loading: list.isFetching,
    onRetry: () => void list.refetch(),
    emptyTitle: count ? '没有符合条件的记录' : '还没有' + (invoice ? '发票' : action) + '记录',
    emptyAction: count ? (
      <Button onClick={clear}>清除筛选</Button>
    ) : editable ? (
      <Button onClick={() => setFormOpen(true)}>开始登记</Button>
    ) : undefined,
    pagination: {
      current: filters.page,
      pageSize: filters.pageSize,
      total: list.data?.total ?? 0,
      onChange: (page: number, pageSize: number) =>
        update({ page, pageSize }, { resetPage: false }),
    },
  };
  return (
    <Page
      title={invoice ? (sales ? '已开发票' : '已收发票') : terms.payment + '管理'}
      actions={
        <PageActions
          primary={
            editable ? (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => {
                  setEditRecord(null);
                  setRedSource(false);
                  setFormOpen(true);
                }}
              >
                {invoice ? (sales ? '登记发票' : '登记收票') : terms.registerPayment}
              </Button>
            ) : undefined
          }
        >
          {editable && <ImportButton resource={resource} />}
          <Button icon={<ExportOutlined />} href={url + '/sheet?' + query(filters)}>
            导出 Excel
          </Button>
        </PageActions>
      }
    >
      <FilterBar
        search={{
          value: filters.keyword,
          placeholder: invoice ? '发票号码、单位或备注' : '单位或备注',
          onSearch: (keyword) => update({ keyword }),
        }}
        onReset={clear}
        activeCount={count}
      >
        <DateRangeFilter
          from={filters.dateFrom}
          to={filters.dateTo}
          desktopWidth={245}
          onChange={(dateFrom, dateTo) => update({ dateFrom, dateTo })}
        />
        {invoice && (
          <Select
            allowClear
            aria-label="发票状态"
            style={{ width: 132 }}
            placeholder="发票状态"
            value={filters.status}
            onChange={(status) => update({ status })}
            options={[
              { value: 'normal', label: '正常' },
              { value: 'red', label: '红票' },
              { value: 'void', label: '作废' },
            ]}
          />
        )}
        {partyId && (
          <Tag closable color="blue" onClose={() => update({ [terms.idKey]: undefined })}>
            {terms.party} · {unit.data?.name ?? partyId}
          </Tag>
        )}
      </FilterBar>
      {totals && (
        <SectionCard className="summary-strip invoice-summary">
          <div className="invoice-summary__amounts">
            <span>
              {invoice ? '有效金额' : action + '合计'}
              <Money value={totals.amountCents} strong />
            </span>
            {invoice && (
              <span>
                税额
                <Money value={totals.taxCents} />
              </span>
            )}
          </div>
          <div className="invoice-summary__counts">
            <span>
              共 <b>{list.data.total}</b> {invoice ? '张' : '笔'}
            </span>
          </div>
        </SectionCard>
      )}
      <SectionCard className="table-card invoice-table" noPadding>
        {isMobile ? (
          <MobileList<any>
            {...listProps}
            data={rows}
            rowKey={(r) => r.id}
            renderItem={(r) => (
              <div onClick={() => setSelectedId(r.id)}>
                <div className="mobile-card__head">
                  <b>{r.customerName ?? r.supplierName}</b>
                  <Money value={r.amountInclTaxCents ?? r.amountCents} strong />
                </div>
                <div className="mobile-card__meta">
                  {r.issueDate ?? r.paidAt} · {r.invoiceNo ?? methods[r.method]}{' '}
                  {invoice && <InvoiceStatusTag status={r.invoiceStatus} />}
                </div>
                <div className="mobile-card__actions">{cells(r)}</div>
              </div>
            )}
          />
        ) : (
          <DataTable<any>
            {...listProps}
            columns={columns}
            rowKey="id"
            dataSource={rows}
            scroll={{ x: invoice ? 900 : 730 }}
            onRow={(r) => ({ className: 'clickable-row', onClick: () => setSelectedId(r.id) })}
          />
        )}
      </SectionCard>
      {formOpen && (!selectedUnit || unit.data || editRecord) && (
        <InvoiceFormModal
          invoice={invoice}
          side={side}
          record={editRecord}
          unit={editRecord ? undefined : unit.data}
          red={redSource}
          amountCents={prefillAmount}
          onClose={() => {
            setFormOpen(false);
            setPrefill(undefined);
            setPrefillAmount(undefined);
            setEditRecord(null);
            setRedSource(false);
          }}
        />
      )}
      {formOpen && !!selectedUnit && unit.isError && (
        <Button
          onClick={() => {
            setFormOpen(false);
            setPrefill(undefined);
            clear();
          }}
        >
          单位已变化，清除筛选
        </Button>
      )}
      {selectedId && (
        <InvoiceDetailDrawer
          invoice={invoice}
          side={side}
          id={selectedId}
          onClose={() => setSelectedId(null)}
        />
      )}
    </Page>
  );
}
