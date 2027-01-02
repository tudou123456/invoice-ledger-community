import { App, Modal, Form, Row, Col, Input } from 'antd';
import { useState } from 'react';
import { ClassificationFields } from '@/features/catalog/Classification';
import { useQueryClient } from '@tanstack/react-query';
import { api, invalidate, requestKey, type Party } from '@/api/client';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
export function CustomerFormModal({
  side,
  open,
  onClose,
  onSaved,
  record,
}: {
  side: BusinessSide;
  open: boolean;
  record?: Party | null;
  onClose: () => void;
  onSaved: (unit: Party) => void;
}) {
  const [form] = Form.useForm(),
    [saving, setSaving] = useState(false),
    [key, setKey] = useState(requestKey);
  const client = useQueryClient(),
    { message } = App.useApp(),
    terms = SIDE_TERMS[side];
  const submit = async () => {
    if (saving) return;
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    setSaving(true);
    try {
      const unit = await api<Party>(
        '/api/v1/' + terms.directory + (record ? '/' + record.id : ''),
        {
          method: record ? 'PUT' : 'POST',
          body: { ...values, categoryId: values.categoryId ?? null },
          headers: { 'Idempotency-Key': key },
        },
      );
      setKey(requestKey());
      await invalidate(client);
      message.success('档案已保存');
      onSaved(unit);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={open}
      title={(record ? '编辑' : '新建') + terms.party}
      width={720}
      rootClassName="app-modal"
      onCancel={() => {
        if (!saving) {
          setKey(requestKey());
          onClose();
        }
      }}
      onOk={() => void submit()}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      maskClosable={false}
      destroyOnHidden
    >
      <Form
        form={form}
        initialValues={record ?? {}}
        onValuesChange={() => setKey(requestKey())}
        layout="vertical"
        requiredMark="optional"
        preserve={false}
      >
        <Row gutter={16}>
          <Col xs={24}>
            <div className="form-section-title">基本信息</div>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="name"
              label={terms.party + '名称'}
              rules={[{ required: true, message: '请填写完整名称' }]}
            >
              <Input placeholder="公司全称" maxLength={200} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="taxNo" label="纳税人识别号">
              <Input placeholder="选填" maxLength={60} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="contact" label="联系人">
              <Input placeholder="选填" maxLength={60} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="phone" label="联系电话">
              <Input placeholder="选填" maxLength={40} />
            </Form.Item>
          </Col>
          <Col span={24}>
            <ClassificationFields />
          </Col>
          <Col span={24}>
            <Form.Item name="note" label="备注">
              <Input.TextArea maxLength={1000} rows={2} />
            </Form.Item>
          </Col>
        </Row>
      </Form>
    </Modal>
  );
}
