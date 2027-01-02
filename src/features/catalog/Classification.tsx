import { useState, useRef } from 'react';
import { App, Button, Checkbox, Form, Input, InputNumber, Modal, Select, Space, Tag } from 'antd';
import { FolderOpenOutlined, PlusOutlined, TagsOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import type { CategoryEntry, Tag as Label } from '../../../shared/types/catalog';
import { api, invalidate, requestKey } from '@/api/client';
import { formatMoney } from '@/lib/money';
import { useCatalog } from './api';

export type Edit = { kind: 'categories' | 'tags'; item?: CategoryEntry | Label; parentId?: number };
const colors = ['#2454ad', '#008269', '#af6516', '#9652bc', '#cd4863', '#486078'];
function ColorPicker({ value, onChange }: { value?: string; onChange?: (v: string) => void }) {
  return (
    <div className="catalog-colors">
      {colors.map((color, i) => (
        <button
          type="button"
          key={color}
          aria-label={['蓝色', '青色', '橙色', '紫色', '红色', '灰色'][i]}
          style={{ backgroundColor: color }}
          aria-pressed={color === value}
          onClick={() => onChange?.(color)}
        >
          {color === value ? '✓' : ''}
        </button>
      ))}
    </div>
  );
}
export function CatalogEditor({
  edit,
  close,
  saved,
}: {
  edit: Edit;
  close: () => void;
  saved?: (id: number) => void;
}) {
  const { data } = useCatalog(),
    { message } = App.useApp(),
    client = useQueryClient();
  const [form] = Form.useForm(),
    [saving, setSaving] = useState(false);
  const key = useRef(requestKey());
  const { kind, item } = edit,
    isCategory = kind === 'categories',
    noun = isCategory ? '分类' : '标签';
  const current = item && 'path' in item ? item : undefined;
  const choices = (data?.categories ?? []).filter(
    (c) =>
      c.depth < 6 &&
      (!current || (c.id !== current.id && !c.path.startsWith(current.path + ' / '))),
  );
  async function submit() {
    const values = await form.validateFields().catch(() => null);
    if (!values || saving) return;
    setSaving(true);
    try {
      const body = isCategory
        ? { ...values, parentId: values.parentId ?? null, sort: values.sort ?? 0 }
        : values;
      const result = await api('/api/v1/' + kind + (item ? '/' + item.id : ''), {
        method: item ? 'PUT' : 'POST',
        body,
        headers: { 'Idempotency-Key': key.current },
      });
      await invalidate(client);
      message.success(noun + '已保存');
      saved?.(result.id);
      close();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      width={510}
      title={(item ? '编辑' : edit.parentId ? '新建子' : '新建') + noun}
      onCancel={() => {
        if (!saving) close();
      }}
      maskClosable={false}
      okText="保存"
      cancelText="取消"
      onOk={submit}
      confirmLoading={saving}
      rootClassName="app-modal"
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          name: item?.name,
          color: item?.color ?? colors[0],
          parentId: current?.parentId ?? edit.parentId,
          sort: current?.sort ?? 0,
          note: current?.note,
        }}
        onValuesChange={() => (key.current = requestKey())}
        onFinish={submit}
      >
        <Form.Item
          label={noun + '名称'}
          name="name"
          rules={[
            { required: true, whitespace: true, message: '请填写名称' },
            { pattern: /^[^/、\p{Cc}]+$/u, message: '名称不能包含斜杠、顿号或换行' },
          ]}
        >
          <Input
            autoFocus
            placeholder={isCategory ? '例如 办公用品' : '例如 待报销'}
            maxLength={40}
            showCount
          />
        </Form.Item>
        {isCategory && (
          <Form.Item name="parentId" label="上级分类">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="无上级，作为一级分类"
              options={choices.map((c) => ({ label: c.path, value: c.id }))}
            />
          </Form.Item>
        )}
        <div className="catalog-properties">
          <Form.Item name="color" label="标识颜色">
            <ColorPicker />
          </Form.Item>
          {isCategory && (
            <Form.Item name="sort" label="排序">
              <InputNumber min={0} max={9999} precision={0} />
            </Form.Item>
          )}
        </div>
        {isCategory && (
          <Form.Item label="说明" name="note">
            <Input.TextArea rows={2} maxLength={200} placeholder="可填写归类范围或示例" />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}

export function CategoryFilter({
  value,
  onChange,
  placeholder = '业务分类',
}: {
  value?: string;
  onChange: (value?: string) => void;
  placeholder?: string;
}) {
  const { data, isLoading } = useCatalog();
  return (
    <Select
      aria-label={placeholder}
      className="category-filter"
      value={value}
      allowClear
      showSearch
      optionFilterProp="label"
      loading={isLoading}
      placeholder={placeholder}
      popupMatchSelectWidth={false}
      styles={{ popup: { root: { maxWidth: 'calc(100vw - 32px)' } } }}
      options={[
        { value: '0', label: '未分类' },
        ...(data?.categories ?? []).map((c) => ({ value: String(c.id), label: c.path })),
      ]}
      onChange={onChange}
    />
  );
}

export function ClassificationFields({ invoice = false }: { invoice?: boolean }) {
  const { data, isLoading } = useCatalog(),
    form = Form.useFormInstance();
  const [edit, setEdit] = useState<Edit>();
  const field = (tags: boolean) => {
    const label = tags ? '发票标签' : '业务分类',
      key = tags ? 'tagIds' : 'categoryId';
    const options = tags
      ? data?.tags.map((t) => ({ label: t.name, value: t.id }))
      : data?.categories.map((c) => ({ label: c.path, value: c.id }));
    return (
      <Form.Item label={label} className="catalog-input">
        <Space.Compact block>
          <Form.Item name={key} noStyle>
            <Select
              aria-label={label}
              style={{ width: '100%' }}
              mode={tags ? 'multiple' : undefined}
              allowClear
              options={options}
              loading={isLoading}
              showSearch
              optionFilterProp="label"
              maxCount={tags ? 50 : undefined}
              maxTagCount={3}
              placeholder={tags ? '选填，可多选' : '选填'}
              notFoundContent={'暂无匹配' + label + '，可点右侧 + 新建'}
            />
          </Form.Item>
          <Button
            aria-label={tags ? '新建标签' : '新建分类'}
            icon={<PlusOutlined />}
            onClick={() => setEdit({ kind: tags ? 'tags' : 'categories' })}
          />
        </Space.Compact>
      </Form.Item>
    );
  };
  return (
    <div className="classification-fields">
      {field(false)}
      {invoice && field(true)}
      {edit && (
        <CatalogEditor
          edit={edit}
          close={() => setEdit(undefined)}
          saved={(id) => {
            if (edit.kind === 'tags')
              form.setFieldValue('tagIds', [...(form.getFieldValue('tagIds') ?? []), id]);
            else form.setFieldValue('categoryId', id);
          }}
        />
      )}
    </div>
  );
}

export type InvoiceFilters = { categoryId?: string; tagId?: number; invoiceTypeId?: number };
export function InvoiceClassificationFilter({
  filters,
  apply,
}: {
  filters: InvoiceFilters;
  apply: (v: InvoiceFilters) => void;
}) {
  const { data } = useCatalog();
  const [open, setOpen] = useState(false),
    [value, setValue] = useState<InvoiceFilters>({});
  const count = [filters.categoryId, filters.tagId, filters.invoiceTypeId].filter(Boolean).length;
  const submit = (v: InvoiceFilters) => {
    apply({ categoryId: v.categoryId, tagId: v.tagId, invoiceTypeId: v.invoiceTypeId });
    setOpen(false);
  };
  return (
    <>
      <Button
        className="classification-trigger"
        aria-pressed={count > 0}
        icon={<TagsOutlined />}
        onClick={() => {
          setValue({
            categoryId: filters.categoryId,
            tagId: filters.tagId,
            invoiceTypeId: filters.invoiceTypeId,
          });
          setOpen(true);
        }}
      >
        分类与标签
      </Button>
      <Modal
        open={open}
        title="分类与标签"
        onCancel={() => setOpen(false)}
        width={430}
        footer={
          <div className="catalog-filter-footer">
            <Button type="link" onClick={() => submit({})}>
              清除条件
            </Button>
            <Button type="primary" onClick={() => submit(value)}>
              应用筛选
            </Button>
          </div>
        }
      >
        <Form layout="vertical" component="div" className="catalog-filters">
          <Form.Item label="业务分类">
            <CategoryFilter
              value={value.categoryId}
              placeholder="全部分类，选择上级包含下级"
              onChange={(categoryId) => setValue({ ...value, categoryId })}
            />
          </Form.Item>
          <Form.Item label="发票标签">
            <Select
              aria-label="发票标签"
              placeholder="全部标签"
              value={value.tagId}
              showSearch
              allowClear
              optionFilterProp="label"
              options={data?.tags.map((t) => ({ label: t.name, value: t.id }))}
              onChange={(tagId) => setValue({ ...value, tagId })}
            />
          </Form.Item>
          <Form.Item label="发票类型">
            <Select
              aria-label="发票类型"
              placeholder="全部类型"
              allowClear
              value={value.invoiceTypeId}
              options={data?.types.map((t) => ({ label: t.name, value: t.id }))}
              onChange={(invoiceTypeId) => setValue({ ...value, invoiceTypeId })}
            />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}

export function ClassificationSummary({
  item,
  full = false,
}: {
  item: {
    categoryId?: number | null;
    categoryName?: string | null;
    tags?: Label[];
    tagIds?: number[];
  };
  full?: boolean;
}) {
  const { data } = useCatalog();
  const category = data?.categories.find((c) => c.id === item.categoryId);
  const path = category?.path ?? item.categoryName;
  const tags = item.tags ?? data?.tags.filter((t) => item.tagIds?.includes(t.id)) ?? [];
  if (!path && !tags.length) return null;
  return (
    <div className={'classification-summary' + (full ? ' full' : '')}>
      {path && (
        <span title={path} style={{ color: category?.color ?? undefined }}>
          {path}
        </span>
      )}
      {(full ? tags : tags.slice(0, 2)).map((t) => (
        <Tag color={t.color ?? undefined} key={t.id}>
          {t.name}
        </Tag>
      ))}
      {!full && tags.length > 2 && (
        <span title={tags.map((t) => t.name).join('、')}>+{tags.length - 2}</span>
      )}
    </div>
  );
}

type Row = {
  id: number;
  name?: string;
  customerName?: string;
  supplierName?: string;
  invoiceNo?: string;
  paidAt?: string;
  amountCents?: number;
  categoryId?: number | null;
  categoryName?: string | null;
};
export function ClassifyButton({ resource, items }: { resource: string; items?: Row[] }) {
  const [rows, setRows] = useState<Row[]>(),
    [selection, select] = useState<number[]>([]),
    [target, setTarget] = useState<string>(),
    [saving, setSaving] = useState(false);
  const { message } = App.useApp(),
    client = useQueryClient(),
    key = useRef(requestKey());
  const all = !!rows && rows.length === selection.length;
  const { data } = useCatalog();
  const paths = new Map(data?.categories.map((c) => [c.id, c.path]));
  async function save() {
    if (!rows || !target || !selection.length || saving) return;
    const records = rows
      .filter((r) => selection.includes(r.id))
      .map((r) => ({ id: r.id, categoryId: r.categoryId ?? null }));
    setSaving(true);
    try {
      await api('/api/v1/classify', {
        method: 'POST',
        body: { resource, records, categoryId: Number(target) || null },
        headers: { 'Idempotency-Key': key.current },
      });
      await invalidate(client);
      message.success('已更新 ' + records.length + ' 条记录的分类');
      setRows(undefined);
    } catch (e) {
      message.error((e as Error).message);
      await invalidate(client);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <Button
        disabled={!items?.length}
        icon={<FolderOpenOutlined />}
        onClick={() => {
          setRows(items);
          select([]);
          setTarget(undefined);
          key.current = requestKey();
        }}
      >
        批量归类
      </Button>
      <Modal
        title="批量归类"
        open={!!rows}
        width={620}
        maskClosable={!saving}
        onCancel={() => {
          if (!saving) setRows(undefined);
        }}
        onOk={save}
        okText={'确认归类 (' + selection.length + ')'}
        cancelText="取消"
        confirmLoading={saving}
        okButtonProps={{ disabled: !target || !selection.length }}
        rootClassName="app-modal"
      >
        <div className="batch-classify">
          <CategoryFilter
            placeholder="选择目标分类，选未分类可清除"
            value={target}
            onChange={(v) => {
              setTarget(v);
              key.current = requestKey();
            }}
          />
          <Checkbox
            disabled={saving}
            checked={all}
            indeterminate={!!selection.length && !all}
            onChange={(e) => {
              select(e.target.checked ? rows!.map((r) => r.id) : []);
              key.current = requestKey();
            }}
          >
            全选本页 · 仅修改勾选记录的分类
          </Checkbox>
          <div className="classify-items">
            {rows?.map((r) => (
              <Checkbox
                key={r.id}
                disabled={saving}
                checked={selection.includes(r.id)}
                onChange={(e) => {
                  select(
                    e.target.checked ? [...selection, r.id] : selection.filter((n) => n !== r.id),
                  );
                  key.current = requestKey();
                }}
              >
                <strong>{r.name ?? r.customerName ?? r.supplierName}</strong>{' '}
                {r.invoiceNo ?? (r.paidAt ? r.paidAt + ' · ' + formatMoney(r.amountCents!) : '')}{' '}
                <small>
                  #{r.id} · {paths.get(r.categoryId ?? 0) ?? r.categoryName ?? '未分类'}
                </small>
              </Checkbox>
            ))}
          </div>
        </div>
      </Modal>
    </>
  );
}
