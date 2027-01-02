import { useRouteAction } from '@/lib/urlState';
import { useMemo, useState } from 'react';
import { App as AntApp, Button, Space } from 'antd';
import type { TableProps } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined, SwapOutlined } from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Page } from '@/components/ui/Page';
import { PageActions } from '@/components/ui/PageActions';
import { FilterBar } from '@/components/ui/FilterBar';
import { DataTable } from '@/components/ui/DataTable';
import { MobileList } from '@/components/ui/MobileList';
import { SectionCard } from '@/components/ui/SectionCard';
import { useConfirm } from '@/components/ui/useConfirm';
import { CustomerFormModal } from '@/components/CustomerFormModal';
import { useCan } from '@/features/auth/AuthContext';
import { useIsMobile } from '@/lib/useMediaQuery';
import {
  readNumber,
  readPage,
  readString,
  useActionParam,
  useUpdateSearchParams,
} from '@/lib/urlState';

import { api, query, useData, invalidate, type Party as Customer } from '@/api/client';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { useQueryClient } from '@tanstack/react-query';
import { ImportButton } from '@/components/ImportModal';
import { formatMoney } from '@/lib/money';
import {
  CategoryFilter,
  ClassificationSummary,
  ClassifyButton,
} from '@/features/catalog/Classification';
export default function CustomersPage({ side }: { side: BusinessSide }) {
  const terms = SIDE_TERMS[side],
    title = terms.party,
    dir = terms.directory;
  const client = useQueryClient(),
    url = '/api/v1/' + dir;

  const navigate = useNavigate();
  const { message } = AntApp.useApp();
  const isMobile = useIsMobile();
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();
  const update = useUpdateSearchParams();
  const can = useCan(),
    allowed = can(side + '.' + dir + '.create');
  const access = { create: allowed, edit: allowed, delete: allowed };
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [newParam, clearNew] = useActionParam('new');

  const createFromUrl = useRouteAction(newParam, clearNew);
  if (createFromUrl && access.create) {
    setEditing(null);
    setFormOpen(true);
  }

  const filters = useMemo(
    () => ({
      keyword: readString(searchParams, 'keyword'),
      categoryId: readString(searchParams, 'categoryId'),
      page: readPage(searchParams),
      pageSize: readNumber(searchParams, 'pageSize') ?? 20,
    }),
    [searchParams],
  );

  const { data, isLoading, isFetching, isError, refetch } = useData<{
    items: Customer[];
    total: number;
  }>(url + '?' + query(filters));

  const remove = (record: Customer) => {
    confirm({
      title: '删除' + title + '？',
      content: `将删除${title}“${record.name}”。已有往来记录的单位无法删除。`,
      okText: '删除',
      danger: true,
      onOk: async () => {
        try {
          await api(url + '/' + record.id, { method: 'DELETE' });
          await invalidate(client);
          message.success(title + '已删除');
        } catch (error) {
          message.error(error instanceof Error ? error.message : '删除失败');
        }
      },
    });
  };

  const columns: TableProps<Customer>['columns'] = [
    {
      title: title + '名称 / 税号',
      dataIndex: 'name',
      width: 240,
      render: (value: string, record) => (
        <div className="cell-stack">
          <span className="cell-strong" title={value}>
            {value}
          </span>
          <span className="cell-muted">{record.taxNo || '未登记税号'}</span>
          <ClassificationSummary item={record} />
        </div>
      ),
    },
    {
      title: '联系人 / 电话',
      width: 160,
      render: (_: unknown, record: Customer) => (
        <div className="cell-stack">
          <span>{record.contact || '—'}</span>
          <span className="cell-muted">{record.phone || ''}</span>
        </div>
      ),
    },
    {
      title: terms.invoice + '净额',
      align: 'right',
      render: (_, r) => formatMoney(r.invoiceCents),
    },
    { title: terms.payment + '合计', align: 'right', render: (_, r) => formatMoney(r.paidCents) },
    { title: '备注', responsive: ['xl'], dataIndex: 'note', ellipsis: true },
    {
      title: '操作',
      width: 190,
      fixed: 'right',
      render: (_: unknown, record: Customer) => (
        <Space size={2}>
          <Button
            type="link"
            size="small"
            onClick={() => navigate(terms.partyPath + '/ledger?' + terms.idKey + '=' + record.id)}
          >
            {title}台账
          </Button>
          {access.edit ? (
            <Button
              type="link"
              size="small"
              icon={<EditOutlined />}
              aria-label={'编辑' + title}
              onClick={() => {
                setEditing(record);
                setFormOpen(true);
              }}
            >
              编辑
            </Button>
          ) : null}
          {access.delete ? (
            <Button
              type="text"
              size="small"
              danger
              icon={<DeleteOutlined />}
              aria-label={'删除' + title}
              onClick={() => remove(record)}
            />
          ) : null}
        </Space>
      ),
    },
  ];

  const filterCount = [filters.keyword, filters.categoryId].filter(Boolean).length;
  const reset = () => update({ keyword: undefined, categoryId: undefined, page: 1 });
  const empty = filterCount
    ? {
        emptyTitle: '没有符合条件的' + title,
        emptyAction: <Button onClick={reset}>清除筛选</Button>,
      }
    : {
        emptyTitle: '还没有' + title + '档案',
        emptyDescription: access.create
          ? '新建档案，或在登记发票时输入完整单位名称自动建档。'
          : undefined,
        emptyAction: access.create ? (
          <Button
            type="primary"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            新建{title}
          </Button>
        ) : undefined,
      };
  return (
    <Page
      title={title + '档案'}
      actions={
        <PageActions
          primary={
            access.create ? (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                新建{title}
              </Button>
            ) : undefined
          }
        >
          {allowed && <ImportButton resource={dir} />}
          {can(side + '.' + dir + '.view') ? (
            <Button icon={<SwapOutlined />} onClick={() => navigate(terms.partyPath + '/ledger')}>
              {title}台账
            </Button>
          ) : null}
        </PageActions>
      }
    >
      <FilterBar
        search={{
          value: filters.keyword,
          placeholder: '搜索' + title + '名称、税号、联系人',
          onSearch: (keyword) => update({ keyword }),
        }}
        activeCount={filterCount}
        onReset={reset}
      >
        <CategoryFilter
          value={filters.categoryId}
          onChange={(categoryId) => update({ categoryId })}
          placeholder={title + '分类'}
        />
        {allowed && <ClassifyButton resource={dir} items={data?.items} />}
        <Button href={url + '/sheet?' + query(filters)}>导出档案</Button>
      </FilterBar>

      <SectionCard className="table-card" noPadding>
        {isMobile ? (
          <MobileList<Customer>
            data={data?.items ?? []}
            rowKey={(record) => record.id}
            loading={isLoading || isFetching}
            isError={isError}
            onRetry={() => void refetch()}
            {...empty}
            pagination={{
              current: filters.page,
              pageSize: filters.pageSize,
              total: data?.total ?? 0,
              onChange: (page, pageSize) => update({ page, pageSize }, { resetPage: false }),
            }}
            renderItem={(record) => (
              <div>
                <div className="mobile-card__head">
                  <span className="cell-strong">{record.name}</span>
                </div>
                <div className="mobile-card__meta">
                  {record.taxNo || '未登记税号'}
                  {record.contact ? ` · ${record.contact}` : ''}
                  {record.phone ? ` · ${record.phone}` : ''}
                </div>
                <ClassificationSummary item={record} />
                <div className="mobile-card__actions">
                  <Button
                    type="link"
                    size="small"
                    onClick={() =>
                      navigate(terms.partyPath + '/ledger?' + terms.idKey + '=' + record.id)
                    }
                  >
                    {title}台账
                  </Button>
                  {access.edit ? (
                    <Button
                      type="link"
                      size="small"
                      aria-label={'编辑' + title}
                      onClick={() => {
                        setEditing(record);
                        setFormOpen(true);
                      }}
                    >
                      编辑
                    </Button>
                  ) : null}
                  {access.delete ? (
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label={'删除' + title}
                      onClick={() => remove(record)}
                    />
                  ) : null}
                </div>
              </div>
            )}
          />
        ) : (
          <DataTable<Customer>
            rowKey="id"
            columns={columns}
            dataSource={data?.items ?? []}
            loading={isLoading || isFetching}
            isError={isError}
            onRetry={() => void refetch()}
            {...empty}
            scroll={{ x: 800 }}
            pagination={{
              current: filters.page,
              pageSize: filters.pageSize,
              total: data?.total ?? 0,
              onChange: (page, pageSize) => update({ page, pageSize }, { resetPage: false }),
            }}
          />
        )}
      </SectionCard>

      <CustomerFormModal
        side={side}
        open={formOpen}
        record={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={() => {
          setFormOpen(false);
          setEditing(null);
        }}
      />
    </Page>
  );
}
