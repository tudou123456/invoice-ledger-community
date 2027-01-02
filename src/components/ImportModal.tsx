import { Button, Checkbox, Modal, Upload, Table, Space, Select, Alert, Input, Steps } from 'antd';
import { FileExcelOutlined, InboxOutlined } from '@ant-design/icons';
import { useEffect, useState, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, invalidate, requestKey } from '@/api/client';
import { formatMoney } from '@/lib/money';
import { useRouteAction, useActionParam } from '@/lib/urlState';
import { methods } from './InvoiceFormModal';
import { Presets, downloadRule } from './TemplatePanel';
import { InvoiceDetailDrawer } from './InvoiceDetailDrawer';
import { ClassificationSummary } from '@/features/catalog/Classification';
const { Dragger } = Upload;
const labels: Record<string, string> = {
  party: '往来单位',
  paidAt: '发生日期',
  amountCents: '金额（元）',
  method: '方式',
  note: '备注（可选）',
};
export function ImportButton({ resource }: { resource: string }) {
  const [open, setOpen] = useState(false),
    [file, setFile] = useState<File>();
  const [take, clear] = useActionParam('import');
  const direct = useRouteAction(take, clear);
  if (direct) setOpen(true);
  useEffect(() => {
    const drag = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      drag(e);
      if (
        open ||
        document.querySelector('.ant-modal-wrap:not([style*="display: none"])') ||
        !e.dataTransfer?.files.length
      )
        return;
      const f = e.dataTransfer.files[0];
      if (f.name.toLowerCase().endsWith('.xlsx')) {
        setFile(f);
        setOpen(true);
      }
    };
    window.addEventListener('dragover', drag);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', drag);
      window.removeEventListener('drop', drop);
    };
  }, [open]);
  return (
    <>
      <Button icon={<FileExcelOutlined />} onClick={() => setOpen(true)}>
        批量导入
      </Button>
      {open && (
        <ImportModal
          resource={resource}
          initial={file}
          onClose={() => {
            setOpen(false);
            setFile(undefined);
          }}
        />
      )}
    </>
  );
}
function ImportModal({
  resource,
  initial,
  onClose,
}: {
  resource: string;
  initial?: File;
  onClose: () => void;
}) {
  const client = useQueryClient(),
    url = '/api/v1/' + resource + '/import';
  const [busy, wait] = useState(''),
    [error, fail] = useState(''),
    [file, setFile] = useState<File>(),
    [p, show] = useState<any>(),
    [result, done] = useState<any>();
  const [rule, setRule] = useState(''),
    [checked, accept] = useState(false),
    [dirty, setDirty] = useState(false),
    [retry, setRetry] = useState(false),
    [doc, setDoc] = useState(0);
  const [columns, map] = useState<any>({}),
    [aliases, rename] = useState<[string, string][]>([]);
  const key = useRef(requestKey()),
    started = useRef(false),
    payment = resource.endsWith('payments'),
    invoice = resource.endsWith('invoices'),
    side = resource.startsWith('purchase-') ? 'purchase' : 'sales';
  const send = (f: File, s: string) => {
    const data = new FormData();
    data.append('file', f);
    if (s) data.append(payment ? 'rule' : 'mapping', s);
    return data;
  };
  async function handleAnalyze(f: File, text = '') {
    wait('analyze');
    fail('');
    show(undefined);
    setFile(f);
    setRule(text);
    accept(false);
    try {
      if (!/\.xlsx$/i.test(f.name) || f.size > 4 * 1024 * 1024)
        throw Error('请使用 4 MB 以内的 XLSX 工作簿');
      const preview = await api(url + '/preview', { method: 'POST', body: send(f, text) });
      key.current = requestKey();
      show(preview);
      setDirty(false);
      map(payment ? (preview.columns ?? {}) : preview.fields.map((v: any) => v.index ?? -1));
      rename(
        Object.entries(
          preview.rule?.methodMap ?? (payment && text ? JSON.parse(text).methodMap : null) ?? {},
        ),
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait('');
    }
  }
  useEffect(() => {
    if (initial && !started.current) {
      started.current = true;
      void handleAnalyze(initial);
    }
  }, [initial]);
  const issues = p?.issues ?? [],
    warnings = p?.warnings ?? [];
  const step = result ? 3 : !p ? 0 : dirty || !p.previewId ? 1 : 2;
  const again = () => {
    try {
      if (
        aliases.some(([f, v]) => !f.trim() || !v) ||
        new Set(aliases.map(([f]) => f.trim())).size !== aliases.length
      )
        throw Error('方式映射需填写完整且不能重名');
      const text = dirty
        ? JSON.stringify(
            payment
              ? {
                  protocol: '1.0',
                  id: 'local.' + resource,
                  version: '1.0.0',
                  title: '我的收付模板',
                  kind: 'import-map',
                  target: resource,
                  columns: Object.fromEntries(Object.entries(columns).filter(([, v]) => v)),
                  amountUnit: 'yuan',
                  dateFormat: 'YYYY-MM-DD',
                  methodMap: Object.fromEntries(aliases),
                }
              : Array.from(columns as number[]),
          )
        : rule;
      if (file) void handleAnalyze(file, text);
    } catch (e) {
      fail((e as Error).message);
    }
  };
  const confirm = async () => {
    if (!file || !p?.previewId || dirty || busy) return;
    wait('confirm');
    fail('');
    try {
      const body = send(file, rule);
      body.append('previewId', p.previewId);
      if (warnings.length) body.append('acceptWarnings', '1');
      const data = await api(url, {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': key.current },
      });
      done(data);
      setRetry(false);
      await invalidate(client);
    } catch (e: any) {
      const uncertain = !e.status || e.status >= 500;
      setRetry(uncertain);
      if (!uncertain) show({ ...p, previewId: null });
      fail(uncertain ? '未收到确认结果，请重试确认，避免重复导入。' : e.message);
    } finally {
      wait('');
    }
  };
  const fields = payment
    ? Object.entries(labels).map(([key, label]) => ({ key, label }))
    : (p?.fields ?? []).map((v: any, key: number) => ({
        key,
        label: v.label + (v.required ? ' *' : ''),
      }));
  return (
    <Modal
      open
      rootClassName="app-modal"
      width={960}
      title="批量导入"
      maskClosable={false}
      onCancel={() => {
        if (!busy) onClose();
      }}
      footer={
        <Space wrap>
          <Button disabled={!!busy} onClick={onClose}>
            {result ? '完成' : '取消'}
          </Button>
          {p && !result && (
            <Button
              disabled={!!busy || step !== 2 || (!!warnings.length && !checked)}
              loading={busy === 'confirm'}
              type="primary"
              onClick={confirm}
            >
              {retry ? '重试确认' : '确认导入'}
            </Button>
          )}
        </Space>
      }
    >
      <Steps
        current={step}
        size="small"
        style={{ margin: '8px 0 22px' }}
        items={[
          { title: '上传文件' },
          { title: '字段对应' },
          { title: '预览确认' },
          { title: '导入结果' },
        ]}
      />

      {step === 0 ? (
        <>
          <div className="dropzone">
            <Dragger
              accept=".xlsx"
              showUploadList={false}
              beforeUpload={(selected) => {
                void handleAnalyze(selected as File);
                return Upload.LIST_IGNORE;
              }}
              disabled={busy === 'analyze'}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined style={{ color: '#1d4ed8' }} />
              </p>
              <p className="ant-upload-text">点击或拖拽 WPS / Excel 台账到这里</p>
              <p className="ant-upload-hint">
                支持单页 .xlsx 文件，上传后核对字段和预览，确认前不写入账本。
              </p>
            </Dragger>
          </div>
          <Button type="link" href={'/api/v1/' + resource + '/sheet?template=1'}>
            下载空白模板
          </Button>
          {busy && '正在预览…'}
        </>
      ) : null}
      {error && <Alert message={error} type="error" showIcon />}
      {p && !result && (
        <div className="stack-16">
          <Space wrap>
            <b>{file?.name}</b> 已识别 {p.count} 条{' '}
            {(invoice || payment) && <b>{formatMoney(p.amountCents)}</b>}
            {!retry && (
              <Button
                disabled={!!busy}
                onClick={() => {
                  show(null);
                  fail('');
                }}
              >
                重新选择
              </Button>
            )}
            {p.rule && <Button onClick={() => downloadRule(p.rule)}>下载规则模板</Button>}
          </Space>
          {!retry && (
            <details open={step === 1}>
              <summary>调整列或选用模板</summary>
              {payment && (
                <Space wrap>
                  <Presets
                    target={resource}
                    choose={(t) => file && handleAnalyze(file, JSON.stringify(t))}
                  />
                  <Upload
                    showUploadList={false}
                    accept=".json"
                    beforeUpload={(f) => {
                      if (file) void f.text().then((s) => handleAnalyze(file, s));
                      return false;
                    }}
                  >
                    <Button>选择 JSON 模板</Button>
                  </Upload>
                </Space>
              )}
              <div className="mapping-grid">
                {fields.map(({ key: k, label }: any) => (
                  <div key={k} className="mapping-field">
                    <label>{label}</label>
                    <Select
                      allowClear
                      aria-label={label}
                      value={columns[k] === -1 ? undefined : columns[k]}
                      placeholder="请选择列"
                      options={p.headers.map((h: string, i: number) => ({
                        value: payment ? h : i,
                        label: i + 1 + ' · ' + h,
                      }))}
                      onChange={(v) => {
                        const next = payment ? { ...columns } : [...columns];
                        next[k] = v ?? (payment ? '' : -1);
                        map(next);
                        setDirty(true);
                      }}
                    />
                  </div>
                ))}
              </div>
              {payment && (
                <div>
                  {aliases.map(([from, to], i) => (
                    <Space key={i} wrap>
                      <Input
                        placeholder="原表方式"
                        value={from}
                        onChange={(e) => {
                          const next = [...aliases];
                          next[i] = [e.target.value, to];
                          rename(next);
                          setDirty(true);
                        }}
                      />
                      <Select
                        style={{ width: 130 }}
                        value={to}
                        options={Object.entries(methods).map(([value, label]) => ({
                          value,
                          label,
                        }))}
                        onChange={(v) => {
                          const next = [...aliases];
                          next[i] = [from, v];
                          rename(next);
                          setDirty(true);
                        }}
                      />
                      <Button
                        onClick={() => {
                          rename(aliases.filter((_, j) => j !== i));
                          setDirty(true);
                        }}
                      >
                        移除
                      </Button>
                    </Space>
                  ))}
                  <Button
                    onClick={() => {
                      rename([...aliases, ['', '']]);
                      setDirty(true);
                    }}
                  >
                    添加方式对应
                  </Button>
                </div>
              )}
              <Button style={{ marginTop: 12 }} onClick={again} loading={!!busy}>
                重新预览
              </Button>
            </details>
          )}
          {!!p.newParties?.length && (
            <details>
              <summary>核对新增单位 · {p.newParties.length} 家</summary>
              {p.newParties.join('、')}
            </details>
          )}
          {[issues, warnings].map(
            (items, i) =>
              !!items.length && (
                <Alert
                  key={i}
                  type={i ? 'warning' : 'error'}
                  message={i ? '疑似重复，请先核实' : '整批暂不能导入'}
                  description={
                    <div style={{ maxHeight: 140, overflow: 'auto' }}>
                      {items.map((r: any, j: number) => (
                        <p key={j}>
                          第 {r.line} 行 · {r.message}
                        </p>
                      ))}
                    </div>
                  }
                />
              ),
          )}
          {!!warnings.length && (
            <Checkbox checked={checked} onChange={(e) => accept(e.target.checked)}>
              已逐笔核对，同日同额属于不同业务
            </Checkbox>
          )}
        </div>
      )}
      {(p || result) && (
        <Table<any>
          size="small"
          rowKey="line"
          dataSource={result?.records ?? p.rows}
          pagination={{ pageSize: 10 }}
          scroll={{ x: 540 }}
          columns={[
            { title: '原表行', dataIndex: 'line' },
            { title: '往来单位', render: (_, r) => r.party ?? r.name },
            { title: '日期 / 联系人', render: (_, r) => r.issueDate ?? r.paidAt ?? r.contact },
            {
              title: '票号 / 方式 / 税号',
              render: (_, r) => r.invoiceNo ?? methods[r.method] ?? r.taxNo,
            },
            {
              title: '金额',
              render: (_, r) =>
                r.amountCents != null || r.amountInclTaxCents != null
                  ? formatMoney(
                      r.amountCents ?? r.amountInclTaxCents * (r.invoiceStatus === 'red' ? -1 : 1),
                    )
                  : '—',
            },
            { title: '备注', dataIndex: 'note' },
            {
              title: '分类 / 标签',
              hidden: !!result || !p.rows?.some((row: any) => row.categoryId || row.tagIds?.length),
              render: (_, row) => <ClassificationSummary item={row} full />,
            },
            {
              title: '原单',
              hidden: !result || (!invoice && !payment),
              render: (_, r) => (
                <Button size="small" onClick={() => setDoc(r.id)}>
                  查看原单
                </Button>
              ),
            },
          ]}
        />
      )}
      {result && (
        <Alert type="success" message={'已导入 ' + result.count + ' 条 · 批次 ' + result.batchId} />
      )}
      {!!doc && (
        <InvoiceDetailDrawer id={doc} invoice={invoice} side={side} onClose={() => setDoc(0)} />
      )}
    </Modal>
  );
}
