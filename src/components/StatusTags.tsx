import { Tag } from 'antd';
type InvoiceStatus = 'normal' | 'void' | 'red';
const INVOICE_STATUS_META = {
  normal: { label: '正常', color: 'green' },
  void: { label: '作废', color: 'default' },
  red: { label: '红票', color: 'red' },
};
function statusMeta<T extends { label: string; color: string }>(
  meta: T | undefined,
  key: string,
): T {
  return meta ?? ({ label: key || '未知状态', color: 'default' } as T);
}

export function InvoiceStatusTag({ status }: { status: InvoiceStatus }) {
  const meta = statusMeta(INVOICE_STATUS_META[status], status);
  return (
    <Tag color={meta.color} bordered={false} className="status-tag">
      {meta.label}
    </Tag>
  );
}
