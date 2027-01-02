import {
  App,
  Alert,
  AutoComplete,
  Button,
  Col,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Row,
  Select,
  Upload,
} from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useRef } from 'react';
import { api, requestKey, invalidate, useCustomerOptions, useSupplierOptions } from '@/api/client';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { invoiceFormAmounts, formatMoney } from '@/lib/money';
import { ClassificationFields } from '@/features/catalog/Classification';
export const methods: Record<string, string> = {
  corporate: '对公转账',
  cash: '现金',
  acceptance: '承兑',
  other: '其他',
};
const METHOD_OPTIONS = Object.entries(methods).map(([value, label]) => ({ value, label }));
export type EditEntry = {
  side: BusinessSide;
  invoice: boolean;
  unit?: { id: number; name: string };
  record?: any;
  amountCents?: number;
  red?: boolean;
  onClose: () => void;
  onSaved?: (id: number) => void;
};
export function InvoiceFormModal({
  side,
  invoice,
  unit,
  record,
  red,
  amountCents,
  onClose,
  onSaved,
}: EditEntry) {
  const terms = SIDE_TERMS[side],
    client = useQueryClient(),
    { message } = App.useApp(),
    key = useRef(requestKey());
  const [form] = Form.useForm(),
    [saving, setSaving] = useState(false),
    [file, setFile] = useState<File>();
  const [amount, setAmount] = useState<number | null>(
    record?.amountCents ? record.amountCents / 100 : amountCents ? amountCents / 100 : null,
  );
  const [paidAt, setPaidAt] = useState(dayjs(record?.paidAt)),
    [method, setMethod] = useState<string>(record?.method ?? 'corporate');
  const initialValues = {
    categoryId: record?.categoryId ?? undefined,
    tagIds: record?.tags?.map((t: { id: number }) => t.id) ?? [],
    party: unit?.name ?? record?.customerName ?? record?.supplierName,
    invoiceTypeId: record?.invoiceTypeId ?? 1,
    invoiceNo: red ? '' : record?.invoiceNo,
    invoiceCode: record?.invoiceCode,
    issueDate: red ? dayjs() : dayjs(record?.issueDate),
    invoiceStatus: red ? 'red' : (record?.invoiceStatus ?? 'normal'),
    amount: record?.amountInclTaxCents ? Math.abs(record.amountInclTaxCents) / 100 : undefined,
    rate: (record?.taxRateBp ?? 1300) / 100,
    note: red ? '红冲 ' + record?.invoiceNo : record?.note,
  };
  const name = Form.useWatch('party', form) ?? initialValues.party ?? '';
  const keyword = useDebouncedValue(name, 180);
  const sales = side === 'sales';
  const customers = useCustomerOptions(keyword, !unit && sales),
    suppliers = useSupplierOptions(keyword, !unit && !sales);
  const units = (sales ? customers : suppliers).data?.items ?? [];
  const invoiceStatus = Form.useWatch('invoiceStatus', form) ?? initialValues.invoiceStatus;
  const cents = Math.round((Form.useWatch('amount', form) ?? initialValues.amount ?? 0) * 100);
  const bp = Math.round((Form.useWatch('rate', form) ?? initialValues.rate) * 100);
  const parts = invoiceFormAmounts('incl', cents, bp);
  const editing = record && !red;
  const busy = useRef(false);
  async function submit() {
    if (busy.current) return;
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    if (!invoice && (!amount || amount <= 0)) {
      message.warning('请填写本次' + terms.payment + '金额');
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      const input = {
        party: values.party.trim(),
        note: values.note,
        categoryId: values.categoryId ?? null,
        ...(invoice
          ? {
              invoiceNo: values.invoiceNo,
              tagIds: values.tagIds ?? [],
              invoiceCode: values.invoiceCode,
              issueDate: values.issueDate.format('YYYY-MM-DD'),
              invoiceTypeId: values.invoiceTypeId,
              invoiceStatus: values.invoiceStatus,
              amountInclTaxCents: Math.round(values.amount * 100),
              taxRateBp: Math.round(values.rate * 100),
            }
          : {
              paidAt: paidAt.format('YYYY-MM-DD'),
              amountCents: Math.round(amount! * 100),
              method,
            }),
      };
      const body = new FormData();
      body.append('payload', JSON.stringify(input));
      if (file) body.append('file', file);
      const resource = terms.prefix + (invoice ? 'invoices' : 'payments');
      const saved = await api('/api/v1/' + resource + (editing ? '/' + record.id : ''), {
        method: editing ? 'PUT' : 'POST',
        body,
        headers: {
          'Idempotency-Key': key.current,
          ...(unit ? { 'X-Party-Id': String(unit.id) } : {}),
        },
      });
      await invalidate(client);
      if (saved.receipt) {
        const info = saved.receipt;
        message.success(
          info.party +
            ' · ' +
            (invoice ? terms.invoice : terms.payment) +
            '已登记 · 累计差额 ' +
            formatMoney(info.invoiceCents - info.paidCents),
        );
      } else message.success('已保存');
      onSaved?.(saved.id);
      onClose();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      title={
        (editing ? '编辑' : red ? '登记红冲' : '登记') +
        (invoice ? (sales ? '已开发票' : '已收发票') : terms.payment)
      }
      width={920}
      rootClassName="app-modal"
      onCancel={() => {
        if (!saving) onClose();
      }}
      onOk={() => void submit()}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      maskClosable={false}
      destroyOnHidden
    >
      {invoiceStatus === 'red' && !record ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="当前为红冲发票"
          description="请填写正数金额，保存后系统会按负数记录红冲金额。"
        />
      ) : null}
      <Form
        initialValues={initialValues}
        form={form}
        onValuesChange={() => {
          key.current = requestKey();
        }}
        layout="vertical"
        requiredMark="optional"
        preserve={false}
      >
        <div className="form-section-title">{terms.party}信息</div>
        <Form.Item
          name="party"
          label={terms.party + '名称'}
          rules={[{ required: true, whitespace: true, message: '请填写完整名称' }]}
        >
          {unit ? (
            <Input readOnly />
          ) : (
            <AutoComplete
              placeholder={'选择' + terms.party + '或填写全称自动建档'}
              options={units.map((p) => ({
                value: p.name,
                label: (
                  <span className="party-option">
                    {p.name} <small>{p.taxNo}</small>
                  </span>
                ),
              }))}
            />
          )}
        </Form.Item>
        {invoice ? (
          <>
            <div className="form-section-title">发票信息</div>
            <Row gutter={16}>
              <Col xs={24} md={8}>
                <Form.Item
                  name="invoiceNo"
                  label="发票号码"
                  rules={[{ required: true, message: '请填写发票号码' }]}
                >
                  <Input placeholder="数电票 20 位号码" maxLength={60} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item name="invoiceCode" label="发票代码">
                  <Input placeholder="数电票可留空" maxLength={60} />
                </Form.Item>
              </Col>

              <Col xs={24} md={8}>
                <Form.Item name="issueDate" label="开票日期" rules={[{ required: true }]}>
                  <DatePicker style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="invoiceTypeId" label="发票类型" rules={[{ required: true }]}>
                  <Select
                    options={['普通发票', '专用发票', '其他发票'].map((label, i) => ({
                      label,
                      value: i + 1,
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="invoiceStatus" label="发票状态">
                  <Radio.Group
                    options={[
                      { value: 'normal', label: '正常' },
                      { value: 'red', label: '红票' },
                    ]}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="amount"
                  label="价税合计"
                  rules={[{ required: true, message: '请填写价税合计' }]}
                >
                  <InputNumber
                    style={{ width: '100%' }}
                    min={0.01}
                    max={99999999999.99}
                    precision={2}
                    prefix="¥"
                    placeholder="含税金额"
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="rate" label="税率" rules={[{ required: true }]}>
                  <InputNumber
                    style={{ width: '100%' }}
                    min={0}
                    max={100}
                    precision={2}
                    suffix="%"
                  />
                </Form.Item>
              </Col>
            </Row>
            <div className="amount-calc-box">
              不含税金额 {formatMoney(parts.exclCents)} 税额 {formatMoney(parts.taxCents)} 价税合计{' '}
              {formatMoney(parts.inclCents)}
            </div>
          </>
        ) : (
          <>
            <div className="mapping-grid">
              <div className="mapping-field">
                <label htmlFor="payment-amount">
                  本次{terms.payment}金额<span className="mapping-required">*</span>
                </label>
                <InputNumber
                  id="payment-amount"
                  style={{ width: '100%' }}
                  min={0.01}
                  precision={2}
                  value={amount}
                  onChange={(v) => {
                    key.current = requestKey();
                    setAmount(v);
                  }}
                  prefix="¥"
                  placeholder="例如 20000"
                />
              </div>
              <div className="mapping-field">
                <label htmlFor="payment-date">
                  {terms.payment}日期<span className="mapping-required">*</span>
                </label>
                <DatePicker
                  id="payment-date"
                  style={{ width: '100%' }}
                  value={paidAt}
                  onChange={(value) => {
                    if (value) {
                      key.current = requestKey();
                      setPaidAt(value);
                    }
                  }}
                />
              </div>
              <div className="mapping-field">
                <label htmlFor="payment-method">
                  {terms.payment}方式<span className="mapping-required">*</span>
                </label>
                <Select
                  id="payment-method"
                  value={method}
                  onChange={(v) => {
                    key.current = requestKey();
                    setMethod(v);
                  }}
                  options={METHOD_OPTIONS}
                />
              </div>
            </div>
          </>
        )}
        <ClassificationFields invoice={invoice} />
        <Form.Item name="note" label="备注">
          <Input.TextArea rows={2} maxLength={1000} />
        </Form.Item>
        {(invoice || !record?.attachment) && (
          <Upload
            maxCount={1}
            accept=".jpg,.jpeg,.webp,.png,.pdf,.ofd"
            beforeUpload={(f) => {
              key.current = requestKey();
              setFile(f);
              return false;
            }}
            onRemove={() => {
              setFile(undefined);
              key.current = requestKey();
            }}
          >
            <Button icon={<UploadOutlined />}>
              添加{invoice ? '发票原件' : terms.payment + '凭证'}（最多 20 MB）
            </Button>
          </Upload>
        )}
      </Form>
    </Modal>
  );
}
