import { useState } from 'react';
import { App, Button, Dropdown, Input, Modal, Segmented } from 'antd';
import {
  DownloadOutlined,
  DownOutlined,
  ExportOutlined,
  FileZipOutlined,
  PaperClipOutlined,
  UploadOutlined,
  WarningOutlined,
  CalculatorOutlined,
} from '@ant-design/icons';
import { formatMoney, parseAmountToCents } from '@/lib/money';
import { useIsMobile } from '@/lib/useMediaQuery';

export const originalOptions = [
  { value: 'pending', label: '待补' },
  { value: 'missing', label: '未上传' },
  { value: 'unavailable', label: '文件失效' },
  { value: 'ready', label: '原件齐全' },
];

type AmountRange = { minCents?: string; maxCents?: string };
export function amountLabel({ minCents, maxCents }: AmountRange) {
  const min = formatMoney(Number(minCents)),
    max = formatMoney(Number(maxCents));
  if (minCents && maxCents) return minCents === maxCents ? min : min + ' – ' + max;
  if (minCents) return '≥ ' + min;
  if (maxCents) return '≤ ' + max;
  return '';
}

export function AmountFilter({
  value,
  invoice,
  onApply,
}: {
  value: AmountRange;
  invoice: boolean;
  onApply: (range: AmountRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [exact, setExact] = useState(true);
  const [lower, setLower] = useState('');
  const [upper, setUpper] = useState('');
  const [error, setError] = useState('');
  const title = amountLabel(value);
  const show = () => {
    const yuan = (v?: string) => (v ? (Number(v) / 100).toFixed(2) : '');
    setLower(yuan(value.minCents));
    setUpper(yuan(value.maxCents));
    setExact(value.minCents === value.maxCents);
    setError('');
    setOpen(true);
  };
  function apply(min?: number, max?: number) {
    onApply({ minCents: min?.toString(), maxCents: max?.toString() });
    setOpen(false);
  }
  function submit() {
    const parse = (raw: string) => {
      const text = raw.trim().replace(/^[¥￥]\s*/, '');
      if (!text) return undefined;
      if (!/^(?:\d+|\d{1,3}(?:[,，]\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null;
      const cents = parseAmountToCents(text);
      return cents != null && cents <= 9999999999999 ? cents : null;
    };
    const min = parse(lower),
      max = exact ? min : parse(upper);
    if (min === null || max === null) return setError('请输入有效金额，最多保留两位小数');
    if (min == null && max == null) return setError('请填写金额');
    if (min != null && max != null && min > max) return setError('最低金额不能高于最高金额');
    apply(min, max);
  }
  const field = (label: string, text: string, change: (v: string) => void) => (
    <Input
      aria-label={label}
      prefix="¥"
      placeholder={label}
      inputMode="decimal"
      value={text}
      maxLength={24}
      allowClear
      onPressEnter={submit}
      onChange={(e) => {
        change(e.target.value);
        setError('');
      }}
    />
  );
  return (
    <>
      <Button
        className="amount-trigger"
        type={title ? 'primary' : 'default'}
        ghost={!!title}
        icon={<CalculatorOutlined />}
        onClick={show}
        title={title || '金额筛选'}
      >
        {title || '金额筛选'}
      </Button>
      <Modal
        title="金额筛选"
        open={open}
        width={400}
        onCancel={() => setOpen(false)}
        footer={
          <div className="amount-footer">
            <Button type="text" onClick={() => apply()}>
              清除金额
            </Button>
            <Button onClick={() => setOpen(false)}>取消</Button>
            <Button type="primary" onClick={submit}>
              应用筛选
            </Button>
          </div>
        }
      >
        <div className="amount-form">
          <Segmented
            block
            value={exact ? 'exact' : 'range'}
            options={[
              { value: 'exact', label: '精确金额' },
              { value: 'range', label: '金额范围' },
            ]}
            onChange={(v) => {
              setExact(v === 'exact');
              setError('');
            }}
          />
          <div className="amount-fields">
            {field(exact ? '金额（元）' : '最低金额', lower, setLower)}
            {!exact && <>至{field('最高金额', upper, setUpper)}</>}
          </div>
          {error && <div role="alert">{error}</div>}
          <div className="text-muted">
            {invoice ? '按价税合计查找，红票也填正数。' : '按单笔金额查找。'}
            {!exact && '包含边界，可只填一端。'}
          </div>
        </div>
      </Modal>
    </>
  );
}

type Original = {
  originalStatus: 'ready' | 'missing' | 'unavailable';
  originalId?: number;
  originalCount: number;
  invoiceStatus?: string;
  previewable: boolean;
};
export function OriginalCell({
  row,
  editable,
  onOpen,
}: {
  row: Original;
  editable: boolean;
  onOpen: () => void;
}) {
  const ready = row.originalStatus === 'ready';
  const failed = row.originalStatus === 'unavailable';
  const canSupply = editable && (failed || row.invoiceStatus !== 'void');
  const fileUrl = '/api/files/' + row.originalId;
  return (
    <div className={'original-cell is-' + row.originalStatus} onClick={(e) => e.stopPropagation()}>
      {ready && row.originalId ? (
        <>
          {row.previewable && (
            <a href={fileUrl + '?view=1'} target="_blank" rel="noopener">
              查看
            </a>
          )}
          <a href={fileUrl} download aria-label="下载这份原件" title="下载这份原件">
            <DownloadOutlined />
            {!row.previewable && ' 下载'}
          </a>
        </>
      ) : ready ? (
        <button type="button" onClick={onOpen}>
          <PaperClipOutlined />
          {row.originalCount} 份
        </button>
      ) : canSupply ? (
        <button
          type="button"
          onClick={onOpen}
          title={failed ? '文件失效，打开单据修复' : '尚未上传，打开单据补传'}
        >
          {failed ? (
            <>
              <WarningOutlined />
              修复
            </>
          ) : (
            <>
              <UploadOutlined />
              补传
            </>
          )}
        </button>
      ) : (
        <span>{failed ? '文件失效' : '未上传'}</span>
      )}
    </div>
  );
}

export function DocumentExport({
  url,
  params,
  title,
  total,
}: {
  url: string;
  params: string;
  title: string;
  total: number;
}) {
  const { message, modal } = App.useApp();
  const [busy, setBusy] = useState(false);
  const mobile = useIsMobile();
  const excel = url + '/sheet?' + params;
  const bundle = () =>
    modal.confirm({
      title: '打包' + title + '原件',
      content: (
        <div>
          <p>
            包含当前筛选的全部 <b>{total}</b> 条记录，跨页一起导出。
          </p>
          <p>ZIP 内附 Excel 清单，标出未上传和失效文件。每次最多 1,000 条、100 MB。</p>
        </div>
      ),
      okText: '下载原件包',
      cancelText: '取消',
      onOk: async () => {
        setBusy(true);
        try {
          const res = await fetch(url + '/originals?' + params);
          if (res.status === 401) window.dispatchEvent(new Event('session-expired'));
          if (!res.ok) throw Error((await res.json()).error || '原件打包失败');
          const link = document.createElement('a');
          link.href = URL.createObjectURL(await res.blob());
          link.download = title + '-原件及清单.zip';
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(link.href), 60000);
          const missing = Number(res.headers.get('X-Incomplete-Records'));
          const info = '已打包 ' + res.headers.get('X-Original-Files') + ' 份原件';
          if (missing) message.warning(info + '，有 ' + missing + ' 条记录缺件，详见清单', 6);
          else message.success(info + '及 Excel 清单');
        } catch (e) {
          message.error(
            e instanceof TypeError ? '下载中断，请检查网络后重试' : (e as Error).message,
          );
        } finally {
          setBusy(false);
        }
      },
    });
  if (mobile)
    return (
      <Dropdown
        trigger={['click']}
        disabled={!total || busy}
        menu={{
          items: [
            { key: 'excel', label: <a href={excel}>导出 Excel</a>, icon: <ExportOutlined /> },
            { key: 'zip', label: '打包原件', icon: <FileZipOutlined />, onClick: bundle },
          ],
        }}
      >
        <Button className="document-export-menu" disabled={!total} loading={busy}>
          导出
          <DownOutlined />
        </Button>
      </Dropdown>
    );
  return (
    <div className="document-exports">
      <Button icon={<ExportOutlined />} href={excel} disabled={!total}>
        导出 Excel
      </Button>
      <Button icon={<FileZipOutlined />} onClick={bundle} disabled={!total} loading={busy}>
        打包原件
      </Button>
    </div>
  );
}
