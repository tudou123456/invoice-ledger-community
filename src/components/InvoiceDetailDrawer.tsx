import { useState, useRef } from 'react';
import { ClassificationSummary } from '@/features/catalog/Classification';
import {
  App,
  Button,
  Drawer,
  Descriptions,
  Space,
  Select,
  Alert,
  Upload,
  Collapse,
  Typography,
} from 'antd';
import {
  DownloadOutlined,
  EyeOutlined,
  PaperClipOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, useData, invalidate, requestKey } from '@/api/client';
import { formatMoney } from '@/lib/money';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { InvoiceStatusTag } from './StatusTags';
import { useIsMobile } from '@/lib/useMediaQuery';
import { useCan } from '@/features/auth/AuthContext';
import { methods, InvoiceFormModal } from './InvoiceFormModal';
import { LoadingBlock } from './ui/LoadingBlock';
import { ErrorState } from './ui/ErrorState';
export type Doc = { side: BusinessSide; id: number; invoice: boolean };
export function InvoiceDetailDrawer({
  side,
  id,
  invoice,
  onClose,
  showLedger,
}: Doc & { onClose: () => void; showLedger?: boolean }) {
  const terms = SIDE_TERMS[side],
    isMobile = useIsMobile(),
    can = useCan(),
    client = useQueryClient(),
    { message, modal } = App.useApp();
  const url = '/api/v1/' + terms.prefix + (invoice ? 'invoices' : 'payments') + '/' + id;
  const { data: r, isError, refetch } = useData(url);
  const [edit, setEdit] = useState(false),
    [saving, setSaving] = useState(false),
    [replace, setReplace] = useState<number>();
  const [file, setFile] = useState<File>(),
    key = useRef(requestKey());
  const canWrite = can(side + (invoice ? '.invoices.edit' : '.payments.edit'));
  const files = r?.attachments ?? (r?.attachment ? [r.attachment] : []);
  const missing = r?.unavailableIds ?? [],
    target = missing.length === 1 ? missing[0] : missing.includes(replace) ? replace : undefined;
  const remove = () =>
    modal.confirm({
      title: invoice ? '作废这张发票？' : '删除这笔' + terms.payment + '？',
      content:
        (r.customerName || r.supplierName) +
        ' · ' +
        formatMoney(r.amountInclTaxCents ?? r.amountCents),
      okType: 'danger',
      okText: invoice ? '作废' : '删除',
      onOk: async () => {
        try {
          await api(url, { method: 'DELETE' });
          onClose();
          await invalidate(client);
          message.success(invoice ? '发票已作废' : '记录已删除');
        } catch (e) {
          message.error((e as Error).message);
        }
      },
    });
  const upload = async () => {
    if (!file || saving) return;
    setSaving(true);
    try {
      const body = new FormData();
      body.append('file', file);
      body.append('originalVersion', r.originalVersion);
      if (target) body.append('replaceId', String(target));
      await api(url + '/original', {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body,
      });
      setFile(undefined);
      setReplace(undefined);
      key.current = requestKey();
      await invalidate(client);
      message.success('原件已补传并复查');
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const actions =
    canWrite && r && r.invoiceStatus !== 'void' ? (
      <Space>
        <Button onClick={() => setEdit(true)}>编辑</Button>
        <Button danger onClick={remove}>
          {invoice ? '作废' : '删除'}
        </Button>
      </Space>
    ) : null;
  return (
    <>
      <Drawer
        rootClassName="document-detail"
        open
        onClose={onClose}
        width={isMobile ? '100%' : 760}
        title={
          invoice && r ? (
            <Space size={8} wrap>
              <span>发票详情</span>
              <Typography.Text
                className="document-number"
                copyable={{ text: r.invoiceNo, tooltips: ['复制票号', '已复制'] }}
              >
                {r.invoiceNo}
              </Typography.Text>
              <InvoiceStatusTag status={r.invoiceStatus} />
            </Space>
          ) : invoice ? (
            '发票详情'
          ) : (
            terms.payment + '详情 · #' + id
          )
        }
        extra={!isMobile ? actions : null}
      >
        {isError ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : !r ? (
          <LoadingBlock rows={6} />
        ) : (
          <div className="stack-16">
            {isMobile && actions}
            <Descriptions bordered column={isMobile ? 1 : 2} size="small">
              <Descriptions.Item label={terms.party} span={isMobile ? 1 : 2}>
                {r.customerName || r.supplierName}
                {showLedger && r.partyId > 0 && (
                  <Link
                    className="document-ledger"
                    to={terms.partyPath + '/ledger?' + terms.idKey + '=' + r.partyId}
                  >
                    查看台账
                  </Link>
                )}
              </Descriptions.Item>
              <Descriptions.Item label={invoice ? '开票日期' : terms.payment + '日期'}>
                {r.issueDate ?? r.paidAt}
              </Descriptions.Item>
              <Descriptions.Item label={invoice ? '价税合计' : terms.payment + '金额'}>
                {formatMoney(r.amountInclTaxCents ?? r.amountCents)}
              </Descriptions.Item>
              {invoice ? (
                <>
                  <Descriptions.Item label="发票类型">{r.invoiceTypeName}</Descriptions.Item>
                  <Descriptions.Item label="发票代码">{r.invoiceCode || '—'}</Descriptions.Item>
                  <Descriptions.Item label="税率">{r.taxRateBp / 100}%</Descriptions.Item>
                  <Descriptions.Item label="税额">{formatMoney(r.taxCents)}</Descriptions.Item>
                </>
              ) : (
                <Descriptions.Item label="方式" span={isMobile ? 1 : 2}>
                  {methods[r.method]}
                </Descriptions.Item>
              )}
              {(r.categoryId || r.tags?.length) > 0 && (
                <Descriptions.Item
                  label={invoice ? '分类与标签' : '业务分类'}
                  span={isMobile ? 1 : 2}
                >
                  <ClassificationSummary item={r} full />
                </Descriptions.Item>
              )}
              <Descriptions.Item label="备注" span={isMobile ? 1 : 2}>
                {r.note || '—'}
              </Descriptions.Item>
              {r.importSource && (
                <Descriptions.Item label="导入来源" span={isMobile ? 1 : 2}>
                  {r.importSource.sheet} · 第 {r.importSource.line} 行 · {r.importSource.ruleTitle}{' '}
                  v{r.importSource.ruleVersion} · {r.importSource.batchId}
                </Descriptions.Item>
              )}
            </Descriptions>
            <div className="form-section-title">
              {invoice ? '发票原件' : terms.payment + '凭证'}
            </div>
            {files.map((f: any) => (
              <div className="document-file" key={f.id}>
                <span>
                  <PaperClipOutlined /> {f.originalName}
                </span>
                {missing.includes(f.id) ? (
                  <b>原件失效</b>
                ) : (
                  <>
                    {f.previewable && (
                      <Button
                        icon={<EyeOutlined />}
                        href={'/api/files/' + f.id + '?view=1'}
                        target="_blank"
                        rel="noopener"
                      >
                        查看原件
                      </Button>
                    )}
                    <Button icon={<DownloadOutlined />} href={'/api/files/' + f.id} download>
                      下载原件
                    </Button>
                  </>
                )}
              </div>
            ))}
            {(r.originalStatus === 'unavailable' || r.originalStatus === 'missing') && (
              <Alert
                type="warning"
                message={missing.length ? '原件失效' : '尚未上传原件'}
                description={
                  canWrite && (r.invoiceStatus !== 'void' || missing.length) ? (
                    <div className="document-upload">
                      <div className="text-muted">PDF、OFD、JPG、PNG 或 WebP，最多 20 MB</div>
                      <Space wrap>
                        {missing.length > 1 && (
                          <Select
                            placeholder="要补回的原件"
                            style={{ width: 170 }}
                            value={target}
                            onChange={(v) => {
                              setReplace(v as number);
                              key.current = requestKey();
                            }}
                            options={files
                              .filter((f: any) => missing.includes(f.id))
                              .map((f: any) => ({ value: f.id, label: f.originalName }))}
                          />
                        )}
                        <Upload
                          accept=".pdf,.ofd,.jpg,.jpeg,.png,.webp"
                          disabled={saving}
                          fileList={file ? [{ uid: 'new', name: file.name }] : []}
                          maxCount={1}
                          beforeUpload={(f) => {
                            if (f.size > 20 * 1024 * 1024) {
                              message.warning('原件不能超过 20 MB');
                              return Upload.LIST_IGNORE;
                            }
                            setFile(f);
                            key.current = requestKey();
                            return false;
                          }}
                          onRemove={() => setFile(undefined)}
                        >
                          <Button icon={<UploadOutlined />}>选择原件</Button>
                        </Upload>
                        <Button
                          loading={saving}
                          disabled={!file || (missing.length > 0 && !target)}
                          onClick={upload}
                        >
                          补传并复查
                        </Button>
                      </Space>
                    </div>
                  ) : null
                }
              />
            )}
            <Collapse
              items={[
                {
                  key: 'history',
                  label: '单位累计与补件记录',
                  children: (
                    <>
                      {[r.registration, r.current].map(
                        (v, i) =>
                          v && (
                            <p key={i}>
                              {i ? '当前' : '登记时'} · {v.party} · {terms.invoice}{' '}
                              {formatMoney(v.invoiceCents)} · {terms.payment}{' '}
                              {formatMoney(v.paidCents)}
                            </p>
                          ),
                      )}
                      {r.repairs?.map((v: any) => (
                        <p key={v.attachmentId}>
                          {v.createdAt} · {v.actor} · 补传原件
                        </p>
                      ))}
                    </>
                  ),
                },
              ]}
            />
          </div>
        )}
      </Drawer>
      {edit && (
        <InvoiceFormModal invoice={invoice} side={side} record={r} onClose={() => setEdit(false)} />
      )}
    </>
  );
}
