import { useState } from 'react';
import { Button, Segmented, Select, Space, Tag, type TableProps } from 'antd';
import dayjs from 'dayjs';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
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
import {
  AmountFilter,
  amountLabel,
  DocumentExport,
  OriginalCell,
  originalOptions,
} from '@/components/DocumentTools';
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
import {
  CategoryFilter,
  InvoiceClassificationFilter,
  ClassificationSummary,
  ClassifyButton,
} from '@/features/catalog/Classification';
import { useCatalog } from '@/features/catalog/api';
export default function InvoicesPage({ side, invoice }: { side: BusinessSide; invoice: boolean }) {
  const terms = SIDE_TERMS[side],
    sales = side === 'sales',
    action = terms.payment;
  const resource = terms.prefix + (invoice ? 'invoices' : 'payments'),
    url = '/api/v1/' + resource;
  const title = invoice ? (sales ? '已开发票' : '已收发票') : terms.payment + '管理';
  const can = useCan(),
    editable = can(side + '.' + (invoice ? 'invoices' : 'payments') + '.create');
  const [params] = useSearchParams(),
    update = useUpdateSearchParams();
  const partyId = readNumber(params, terms.idKey);
  const { data: catalog } = useCatalog();
  const filters = {
    categoryId: readString(params, 'categoryId'),
    tagId: invoice ? readNumber(params, 'tagId') : undefined,
    invoiceTypeId: invoice ? readNumber(params, 'invoiceTypeId') : undefined,
    keyword: readString(params, 'keyword'),
    dateFrom: readString(params, 'dateFrom'),
    dateTo: readString(params, 'dateTo'),
    [terms.idKey]: partyId,
    status: invoice ? readString(params, 'status') : undefined,
    method: invoice ? undefined : readString(params, 'method'),
    original: readString(params, 'original'),
    minCents: readString(params, 'minCents'),
    maxCents: readString(params, 'maxCents'),
    page: readPage(params),
    pageSize: Math.min(readNumber(params, 'pageSize') ?? 20, 200),
  };
  const selectedId = readNumber(params, 'detail');
  const setSelectedId = (id: number | null) => update({ detail: id }, { resetPage: false });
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
    narrowTable = useMediaQuery('(max-width: 1179px)'),
    compactColumns = useMediaQuery('(max-width: 1300px)'),
    showExtendedColumns = !compactColumns;
  const rows: any[] = list.data?.items ?? [];
  const originalCell = (r: any) => (
    <OriginalCell row={r} editable={editable} onOpen={() => setSelectedId(r.id)} />
  );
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
      width: narrowTable ? 190 : 202,
      render: (_: unknown, record) => (
        <div className="cell-stack">
          <span className="cell-strong invoice-number">{record.invoiceNo}</span>
          <span className="cell-muted">
            {narrowTable && <InvoiceStatusTag status={record.invoiceStatus} />}
            {record.invoiceTypeName}
            {record.invoiceCode ? ` · ${record.invoiceCode}` : ''}
          </span>
        </div>
      ),
    },
    {
      title: terms.party,
      dataIndex: sales ? 'customerName' : 'supplierName',
      render: (_: unknown, record) => (
        <div className="cell-stack">
          <span
            className="cell-strong document-party"
            title={record.customerName ?? record.supplierName}
          >
            {record.customerName ?? record.supplierName}
          </span>
          <span className="cell-muted">
            {record.customerTaxNo || record.supplierTaxNo || '未登记税号'}
          </span>
          <ClassificationSummary item={record} />
        </div>
      ),
    },
    {
      title: narrowTable ? '价税合计 / 开票日期' : '价税合计',
      dataIndex: 'amountInclTaxCents',
      width: compactColumns ? 148 : 162,
      align: 'right',
      render: (value: number, record) => (
        <div className="cell-stack">
          <Money
            value={value}
            strong
            className={Math.abs(value) >= 100000000000 ? 'large-amount' : ''}
          />
          {narrowTable && <span className="cell-muted">{formatDate(record.issueDate)}</span>}
          {record.note && (
            <span className="cell-muted record-note" title={record.note}>
              {record.note}
            </span>
          )}
        </div>
      ),
    },
    ...(showExtendedColumns
      ? [
          {
            title: '税额',
            dataIndex: 'taxCents',
            width: 120,
            align: 'right' as const,
            render: (value: number) => (
              <Money
                value={value}
                tone="muted"
                className={Math.abs(value) >= 100000000 ? 'large-amount' : ''}
              />
            ),
          },
        ]
      : []),
    {
      title: '开票日期',
      dataIndex: 'issueDate',
      hidden: narrowTable,
      width: 112,
      render: (value: string) => <span className="nowrap">{formatDate(value)}</span>,
    },
    {
      title: '状态',
      dataIndex: 'invoiceStatus',
      hidden: narrowTable,
      width: compactColumns ? 68 : 78,
      render: (_: unknown, record) => <InvoiceStatusTag status={record.invoiceStatus} />,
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
          <span className="cell-strong document-party" title={name}>
            {name}
          </span>
          {row.note && (
            <span className="cell-muted record-note" title={row.note}>
              {row.note}
            </span>
          )}
          <ClassificationSummary item={row} />
        </div>
      ),
    },
    {
      title: action + (compactColumns ? '金额 / 方式' : '金额'),
      dataIndex: 'amountCents',
      width: compactColumns ? 148 : 162,
      align: 'right',
      render: (value: number, row) => (
        <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
          <Money
            value={value}
            tone="positive"
            strong
            className={value >= 100000000000 ? 'large-amount' : ''}
          />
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
  ];
  const columns: TableProps<any>['columns'] = [
    ...(invoice ? invoiceColumns : paymentColumns),
    {
      title: invoice ? '原件' : '凭证',
      width: compactColumns ? 90 : 105,
      render: (_, r) => originalCell(r),
    },
    { title: '操作', width: editable ? 157 : 75, fixed: 'right', render: (_, r) => cells(r) },
  ];
  const clear = () =>
    update({
      keyword: undefined,
      dateFrom: undefined,
      dateTo: undefined,
      status: undefined,
      categoryId: undefined,
      tagId: undefined,
      invoiceTypeId: undefined,
      method: undefined,
      original: undefined,
      minCents: undefined,
      maxCents: undefined,
      [terms.idKey]: undefined,
    });
  const pending = filters.original === 'pending';
  const statusOptions = [
    { value: 'normal', label: '正常' },
    { value: 'red', label: '红票' },
    { value: 'void', label: '作废', disabled: pending },
  ];
  const dates = filters.dateFrom || filters.dateTo;
  const count = [
    partyId,
    filters.keyword,
    dates,
    filters.status,
    filters.categoryId,
    filters.invoiceTypeId,
    filters.tagId,
    filters.method,
    filters.original,
    filters.minCents || filters.maxCents,
  ].filter(Boolean).length;
  const active =
    (isMobile && count > Number(!!filters.keyword)) ||
    (invoice && (filters.categoryId || filters.tagId || filters.invoiceTypeId)) ? (
      <div className="document-chips">
        {filters.categoryId && (
          <Tag closable onClose={() => update({ categoryId: undefined })}>
            {filters.categoryId === '0'
              ? '未分类'
              : (catalog?.categories.find((c) => String(c.id) === filters.categoryId)?.path ??
                '所选分类')}
          </Tag>
        )}
        {filters.tagId && (
          <Tag closable onClose={() => update({ tagId: undefined })}>
            {catalog?.tags.find((c) => c.id === filters.tagId)?.name ?? '所选标签'}
          </Tag>
        )}
        {filters.invoiceTypeId && (
          <Tag closable onClose={() => update({ invoiceTypeId: undefined })}>
            {catalog?.types.find((c) => c.id === filters.invoiceTypeId)?.name ?? '所选票种'}
          </Tag>
        )}
        {dates && (
          <Tag closable onClose={() => update({ dateFrom: undefined, dateTo: undefined })}>
            {filters.dateFrom && filters.dateTo
              ? filters.dateFrom + ' 至 ' + filters.dateTo
              : filters.dateFrom
                ? filters.dateFrom + ' 起'
                : '截至 ' + filters.dateTo}
          </Tag>
        )}
        {filters.status && (
          <Tag closable onClose={() => update({ status: undefined })}>
            {statusOptions.find((o) => o.value === filters.status)?.label}
          </Tag>
        )}
        {filters.method && (
          <Tag closable onClose={() => update({ method: undefined })}>
            {methods[filters.method]}
          </Tag>
        )}
        {filters.original && (
          <Tag closable onClose={() => update({ original: undefined })}>
            {originalOptions.find((o) => o.value === filters.original)?.label}
          </Tag>
        )}
        {(filters.minCents || filters.maxCents) && (
          <Tag closable onClose={() => update({ minCents: undefined, maxCents: undefined })}>
            {amountLabel(filters)}
          </Tag>
        )}
        {partyId && (
          <Tag closable onClose={() => update({ [terms.idKey]: undefined })}>
            {unit.data?.name ?? partyId}
          </Tag>
        )}
      </div>
    ) : null;
  const listProps = {
    isError: list.isError,
    loading: list.isFetching,
    onRetry: () => void list.refetch(),
    emptyTitle: pending
      ? '当前范围没有待补记录'
      : count
        ? '没有符合条件的记录'
        : '还没有' + (invoice ? '发票' : action) + '记录',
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
      title={title}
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
          <DocumentExport
            url={url}
            params={query(filters)}
            title={invoice ? title : action}
            total={list.isError ? 0 : (list.data?.total ?? 0)}
          />
        </PageActions>
      }
    >
      <FilterBar
        search={{
          value: filters.keyword,
          width: invoice ? 222 : 205,
          placeholder: invoice ? '发票号码、单位或备注' : '单位或备注',
          onSearch: (keyword) => update({ keyword }),
        }}
        onReset={clear}
        activeCount={count}
        extra={active}
      >
        <div className="document-months" role="group" aria-label="常用日期">
          {['本月', '上月'].map((label, index) => {
            const month = dayjs().subtract(index, 'month');
            const dateFrom = month.startOf('month').format('YYYY-MM-DD');
            const dateTo = month.endOf('month').format('YYYY-MM-DD');
            const chosen = filters.dateFrom === dateFrom && filters.dateTo === dateTo;
            return (
              <button
                type="button"
                key={label}
                aria-pressed={chosen}
                onClick={() =>
                  update(chosen ? { dateFrom: undefined, dateTo: undefined } : { dateFrom, dateTo })
                }
              >
                {label}
              </button>
            );
          })}
        </div>
        <DateRangeFilter
          from={filters.dateFrom}
          to={filters.dateTo}
          desktopWidth={236}
          onChange={(dateFrom, dateTo) => update({ dateFrom, dateTo })}
        />
        {invoice && isMobile && (
          <Select
            allowClear
            aria-label="发票状态"
            style={{ width: 110 }}
            placeholder="发票状态"
            value={filters.status}
            onChange={(status) => update({ status })}
            options={statusOptions}
          />
        )}
        {!invoice && (
          <Select
            allowClear
            aria-label={action + '方式'}
            style={{ width: 120 }}
            placeholder={action + '方式'}
            value={filters.method}
            options={Object.entries(methods).map(([value, label]) => ({ value, label }))}
            onChange={(method) => update({ method })}
          />
        )}
        <Select
          allowClear
          aria-label={invoice ? '原件状态' : '凭证状态'}
          style={{ width: 120 }}
          placeholder={invoice ? '原件状态' : '凭证状态'}
          options={originalOptions}
          value={filters.original}
          onChange={(original) =>
            update({
              original,
              ...(original === 'pending' && filters.status === 'void' ? { status: undefined } : {}),
            })
          }
        />
        <AmountFilter invoice={invoice} value={filters} onApply={(range) => update(range)} />
        {invoice ? (
          <InvoiceClassificationFilter filters={filters} apply={(v) => update({ ...v })} />
        ) : (
          <CategoryFilter
            value={filters.categoryId}
            onChange={(categoryId) => update({ categoryId })}
          />
        )}
        {editable && <ClassifyButton resource={resource} items={list.data?.items} />}
        {partyId && (
          <Tag closable color="blue" onClose={() => update({ [terms.idKey]: undefined })}>
            {terms.party} · {unit.data?.name ?? partyId}
          </Tag>
        )}
      </FilterBar>
      {totals && (
        <SectionCard className="summary-strip invoice-summary document-summary">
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
            {pending && (
              <span className="pending-hint">待补{invoice ? ' · 不含作废票' : '凭证'}</span>
            )}
            {invoice && !isMobile && list.data.summary ? (
              <Segmented
                aria-label="发票状态"
                value={filters.status ?? 'all'}
                options={[{ value: 'all', label: '全部' }, ...statusOptions].map((option) => ({
                  ...option,
                  label: option.label + ' ' + list.data.summary[option.value],
                }))}
                onChange={(v) => update({ status: v === 'all' ? undefined : v })}
              />
            ) : (
              <span>
                共 <b>{list.data.total}</b> {invoice ? '张' : '笔'}
              </span>
            )}
            <Button
              type="text"
              size="small"
              aria-label="刷新列表"
              title="刷新列表"
              loading={list.isFetching}
              icon={<ReloadOutlined />}
              onClick={() => void list.refetch()}
            />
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
              <div
                className={r.invoiceStatus === 'void' ? 'is-void' : ''}
                onClick={() => setSelectedId(r.id)}
              >
                <div className="mobile-card__head">
                  <b className="cell-strong document-party">{r.customerName ?? r.supplierName}</b>
                  <Money value={r.amountInclTaxCents ?? r.amountCents} strong />
                </div>
                <div className="mobile-card__meta">
                  {r.issueDate ?? r.paidAt} · {r.invoiceNo ?? methods[r.method]}{' '}
                  {invoice && <InvoiceStatusTag status={r.invoiceStatus} />}
                </div>
                {r.note && <div className="mobile-card__meta record-note">{r.note}</div>}
                <ClassificationSummary item={r} />
                <div className="mobile-card__actions document-actions">
                  {originalCell(r)}
                  {cells(r)}
                </div>
              </div>
            )}
          />
        ) : (
          <DataTable<any>
            {...listProps}
            columns={columns}
            rowKey="id"
            dataSource={rows}
            scroll={{ x: narrowTable ? 710 : invoice ? (compactColumns ? 930 : 1060) : 730 }}
            onRow={(r) => ({
              className: 'clickable-row' + (r.invoiceStatus === 'void' ? ' is-void' : ''),
              onClick: () => setSelectedId(r.id),
            })}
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
          key={selectedId}
          showLedger
          invoice={invoice}
          side={side}
          id={selectedId}
          onClose={() => setSelectedId(null)}
        />
      )}
    </Page>
  );
}
