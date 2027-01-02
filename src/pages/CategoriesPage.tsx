import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { App, Button, Empty, Input, Segmented, Tooltip } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  FolderOpenOutlined,
  PlusOutlined,
  SearchOutlined,
  TagOutlined,
  FileTextOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import type { CategoryEntry, Usage, Tag } from '../../shared/types/catalog';
import { api, invalidate, requestKey } from '@/api/client';
import { Page } from '@/components/ui/Page';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { useConfirm } from '@/components/ui/useConfirm';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useCatalog } from '@/features/catalog/api';
import { CatalogEditor, type Edit } from '@/features/catalog/Classification';
import { useCan } from '@/features/auth/AuthContext';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';

type Row = {
  id: number;
  name: string;
  counts: Usage;
  color?: string | null;
  path?: string;
  depth?: number;
  note?: string | null;
  parentId?: number | null;
};
export default function CategoriesPage({ side }: { side: BusinessSide }) {
  const { data, isError, refetch } = useCatalog(),
    client = useQueryClient(),
    confirm = useConfirm(),
    { message } = App.useApp();
  const can = useCan(),
    editable = can(side + '.categories.create');
  const [params, setParams] = useSearchParams(),
    [text, setText] = useState(''),
    [edit, setEdit] = useState<Edit>();
  const [closed, collapse] = useState<number[]>([]);
  const tab = params.get('tab'),
    kind = tab === 'tags' || tab === 'types' ? tab : 'categories';
  const category = kind === 'categories',
    tags = kind === 'tags',
    noun = category ? '分类' : '标签';
  const field = category ? 'categoryId' : tags ? 'tagId' : 'invoiceTypeId';
  const wide = useMediaQuery('(min-width: 1200px)');
  const other = side === 'sales' ? 'purchase' : 'sales';
  const links = (direction: BusinessSide) => {
    const terms = SIDE_TERMS[direction];
    return [
      ...(category
        ? [{ key: terms.directory, title: terms.party + '档案', path: terms.partyPath }]
        : []),
      {
        key: terms.prefix + 'invoices',
        title: direction === 'sales' ? '已开发票' : '已收发票',
        path: terms.invoicePath,
      },
      ...(category
        ? [
            {
              key: terms.prefix + 'payments',
              title: terms.payment + '记录',
              path: terms.paymentPath,
            },
          ]
        : []),
    ];
  };
  const columns = wide ? [...links(side), ...links(other)] : links(side);
  if (isError) return <ErrorState onRetry={() => void refetch()} />;
  if (!data) return <LoadingBlock rows={6} />;
  const categories = data.categories;
  const hasChildren = new Set(categories.map((c) => c.parentId));
  const query = text.trim().toLowerCase();
  const list: Row[] = data[kind];
  const visible: Row[] = [];
  let folded = Infinity;
  for (const row of list) {
    if (query) {
      if (((row.path ?? row.name) + ' ' + (row.note ?? '')).toLowerCase().includes(query))
        visible.push(row);
    } else {
      if ((row.depth ?? 1) > folded) continue;
      visible.push(row);
      folded = category && closed.includes(row.id) ? row.depth! : Infinity;
    }
  }
  const remove = (row: Row) => {
    const key = requestKey();
    confirm({
      title: '删除' + noun + '「' + row.name + '」？',
      content: '销售与采购共用这份资料，删除后两侧都会移除。',
      danger: true,
      okText: '删除',
      onOk: async () => {
        try {
          await api('/api/v1/' + kind + '/' + row.id, {
            method: 'DELETE',
            headers: { 'Idempotency-Key': key },
          });
          await invalidate(client);
          message.success('已删除');
        } catch (e) {
          message.error((e as Error).message);
          await invalidate(client);
        }
      },
    });
  };
  const renderRow = (row: Row) => {
    const group = category && hasChildren.has(row.id),
      virtual = row.id === 0;
    const reason = group
      ? '请先移动或删除子分类'
      : Object.values(row.counts).some((n) => n > 0)
        ? '销售或采购中仍有引用，请先转移记录'
        : '';
    const Icon = category ? FolderOpenOutlined : tags ? TagOutlined : FileTextOutlined;
    return (
      <div className={'catalog-row' + (virtual ? ' catalog-unassigned' : '')} key={row.id}>
        <div
          className="catalog-name"
          style={{ paddingInlineStart: query ? 0 : Math.min(5, (row.depth ?? 1) - 1) * 16 }}
        >
          {group && !query ? (
            <button
              className="catalog-fold"
              aria-expanded={!closed.includes(row.id)}
              aria-label={'展开或折叠' + row.name}
              onClick={() =>
                collapse((old) =>
                  old.includes(row.id) ? old.filter((n) => n !== row.id) : [...old, row.id],
                )
              }
            >
              <RightOutlined rotate={closed.includes(row.id) ? 0 : 90} />
            </button>
          ) : category ? (
            <span className="catalog-spacer" />
          ) : null}
          <Icon style={{ color: row.color ?? '#71839c' }} />
          <div>
            <strong title={row.path ?? row.name}>{query && row.path ? row.path : row.name}</strong>
            {row.note && <small>{row.note}</small>}
          </div>
        </div>
        {columns.map((col) => (
          <Link
            key={col.key}
            className="catalog-count"
            data-empty={!row.counts[col.key]}
            aria-label={row.name + ' ' + col.title + ' ' + (row.counts[col.key] ?? 0)}
            to={col.path + '?' + field + '=' + row.id}
          >
            <span>{col.title}</span>
            {(row.counts[col.key] ?? 0).toLocaleString('zh-CN')}
          </Link>
        ))}
        {editable && kind !== 'types' && (
          <div className="catalog-actions">
            {!virtual && (
              <>
                {category && row.depth! < 6 && (
                  <Button
                    type="link"
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() => setEdit({ kind: 'categories', parentId: row.id })}
                  >
                    子分类
                  </Button>
                )}
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  aria-label={'编辑' + row.name}
                  title="编辑"
                  onClick={() => setEdit({ kind, item: row as CategoryEntry | Tag })}
                />
                <Tooltip title={reason || '删除'}>
                  <span>
                    <Button
                      type="text"
                      danger
                      size="small"
                      disabled={!!reason}
                      icon={<DeleteOutlined />}
                      aria-label={'删除' + row.name}
                      onClick={() => remove(row)}
                    />
                  </span>
                </Tooltip>
              </>
            )}
          </div>
        )}
      </div>
    );
  };
  return (
    <Page
      title="分类管理"
      actions={
        editable && kind !== 'types' ? (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEdit({ kind })}>
            新建{noun}
          </Button>
        ) : null
      }
    >
      <section
        className={
          'catalog-panel ' +
          (category ? 'catalog-tree' : 'catalog-labels') +
          (editable && kind !== 'types' ? ' catalog-editable' : '')
        }
      >
        <div className="catalog-tools">
          <Segmented
            value={kind}
            block
            options={[
              { value: 'categories', label: '业务分类' },
              { value: 'tags', label: '发票标签' },
              { value: 'types', label: '发票类型' },
            ]}
            onChange={(value) => {
              setText('');
              setParams({ tab: String(value) });
            }}
          />
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder={category ? '搜索分类名称、路径或说明' : tags ? '搜索标签' : '搜索类型'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="catalog-hint">
          {category
            ? '销售和采购共用分类。上级包含下级，点数量查看明细。'
            : tags
              ? '每张发票可使用多个标签。点数量查看对应发票。'
              : '票种由系统内置。点数量查看对应发票。'}
          {!wide && (
            <Link to={(other === 'purchase' ? '/purchase' : '') + '/categories?tab=' + kind}>
              查看{other === 'purchase' ? '采购' : '销售'}数据 →
            </Link>
          )}
        </div>
        <div className="catalog-row catalog-heading">
          <span>
            {category ? '分类名称' : tags ? '标签名称' : '发票类型'} ·{' '}
            {query ? visible.length : list.length}
          </span>
          {columns.map((c) => (
            <span key={c.key}>{c.title}</span>
          ))}
          {editable && kind !== 'types' && <span>操作</span>}
        </div>
        {category &&
          (!query || '未分类'.includes(query)) &&
          renderRow({ id: 0, name: '未分类', counts: data.unassigned })}
        {visible.map(renderRow)}
        {!visible.length && !(category && query && '未分类'.includes(query)) && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              query
                ? '没有匹配的结果'
                : category
                  ? '还没有分类，可按项目、部门或业务用途建立分类'
                  : '还没有发票标签'
            }
          >
            {query ? (
              <Button onClick={() => setText('')}>清除搜索</Button>
            ) : editable && kind !== 'types' ? (
              <Button onClick={() => setEdit({ kind })}>添加第一个{noun}</Button>
            ) : null}
          </Empty>
        )}
      </section>
      {edit && (
        <CatalogEditor
          edit={edit}
          close={() => setEdit(undefined)}
          saved={() => {
            setText('');
            collapse([]);
          }}
        />
      )}
    </Page>
  );
}
