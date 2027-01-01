import { App, Button, Select, Space, Upload, List, Popconfirm, Alert, Tag } from 'antd';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, useData, invalidate } from '@/api/client';
const path = '/api/templates';
export function downloadRule(t: any) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = t.id + '-' + t.version + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function Presets({
  side,
  target,
  choose,
}: {
  side?: string;
  target?: string;
  choose: (item: any) => void;
}) {
  const { data } = useData(path),
    { message } = App.useApp();
  const items = data?.items?.filter(
    (t: any) =>
      t.active &&
      (target
        ? t.target === target
        : t.side === side && ['unit-report', 'original-check'].includes(t.target)),
  );
  if (!items?.length) return null;
  return (
    <Select
      style={{ width: 210 }}
      value={null}
      placeholder={target ? '选用已保存模板' : '常用月报与检查'}
      options={items.map((t: any) => ({ label: t.title, value: t.rowId }))}
      onChange={async (id) => {
        try {
          choose(await api(path + '/' + id));
        } catch (e) {
          message.error((e as Error).message);
        }
      }}
    />
  );
}
export function TemplatePanel() {
  const { data } = useData(path),
    client = useQueryClient(),
    { message } = App.useApp();
  const [preview, set] = useState<any>(),
    [busy, wait] = useState(false);
  const perform = async (fn: () => Promise<void>) => {
    wait(true);
    try {
      await fn();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      wait(false);
    }
  };
  const change = (row: any, action: string) =>
    perform(async () => {
      await api(path + '/' + row.rowId + '/status', { method: 'POST', body: { action } });
      await invalidate(client);
    });
  return (
    <div className="stack-16">
      <Upload
        accept=".json"
        showUploadList={false}
        beforeUpload={(file) => {
          void perform(async () => {
            set(undefined);
            if (file.size > 32768) throw Error('请选择 32 KB 以内的 JSON 文件');
            const body = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
            const info = await api(path + '/preview', { method: 'POST', body });
            set({ body, info });
          });
          return false;
        }}
      >
        <Button loading={busy}>导入本地模板</Button>
      </Upload>
      {preview && (
        <Alert
          message={preview.info.title + ' · v' + preview.info.version}
          description={
            <>
              <pre style={{ whiteSpace: 'pre-wrap' }}>
                {JSON.stringify(preview.info.fields, null, 2)}
              </pre>
              样例检查 {preview.info.checks} 项{' '}
              {preview.info.previous && '· 之前版本 ' + preview.info.previous.version}
              <div>
                <Button
                  loading={busy}
                  type="primary"
                  onClick={() =>
                    perform(async () => {
                      await api(path, { method: 'POST', body: preview.body });
                      set(undefined);
                      await invalidate(client);
                    })
                  }
                >
                  安装为停用版本
                </Button>
              </div>
            </>
          }
        />
      )}
      <List
        dataSource={data?.items ?? []}
        renderItem={(r: any) => (
          <List.Item>
            <Space wrap>
              {r.title} · v{r.version}
              <Tag>{r.active ? '已启用' : '已停用'}</Tag>
              <Button size="small" onClick={() => change(r, r.active ? 'disable' : 'enable')}>
                {r.active ? '停用' : '启用'}
              </Button>
              <Button
                size="small"
                onClick={() => perform(async () => downloadRule(await api(path + '/' + r.rowId)))}
              >
                导出
              </Button>
              {!r.active && (
                <Popconfirm title="移除此版本？" onConfirm={() => change(r, 'remove')}>
                  <Button size="small" danger>
                    移除
                  </Button>
                </Popconfirm>
              )}
            </Space>
          </List.Item>
        )}
      />
    </div>
  );
}
