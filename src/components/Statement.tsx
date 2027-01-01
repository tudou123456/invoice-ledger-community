import { Button, DatePicker, Modal, Space, Table, Statistic, Row, Col } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useData, query } from '@/api/client';
import { type BusinessSide, SIDE_TERMS } from '@/lib/businessTerms';
import { formatMoney } from '@/lib/money';
import { ErrorState } from './ui/ErrorState';
export type Line = {
  id: number;
  day: string;
  title: string;
  kind: 'invoice' | 'payment';
  description: string;
  billed: number | null;
  paid: number | null;
  balance: number;
};
export type StatementData = {
  name: string;
  opening: number;
  balance: number;
  billed: number;
  paid: number;
  rows: Line[];
};
export type Scope = { side: BusinessSide; partyId: number; from?: string; to?: string };
export function useStatement(scope: Scope) {
  return useData<StatementData>('/api/statement?' + query(scope), !!scope.partyId);
}
export function Statement({ scope, onClose }: { scope: Scope; onClose: () => void }) {
  const [current, set] = useState(scope);
  const terms = SIDE_TERMS[scope.side];
  const { data, isLoading, isError, refetch } = useStatement(current);
  return (
    <Modal
      open
      width={950}
      rootClassName="app-modal statement-modal"
      title={terms.party + '往来对账单'}
      onCancel={onClose}
      footer={
        <Space wrap>
          <Button onClick={onClose}>关闭</Button>
          <Button disabled={!data || isError} href={'/api/statement/sheet?' + query(current)}>
            导出 Excel
          </Button>
          <Button type="primary" disabled={!data || isError} onClick={() => window.print()}>
            打印 / PDF
          </Button>
        </Space>
      }
    >
      <Space wrap className="statement-options">
        <DatePicker.RangePicker
          value={current.from && current.to ? [dayjs(current.from), dayjs(current.to)] : null}
          onChange={(dates) =>
            set({
              ...current,
              from: dates?.[0]?.format('YYYY-MM-DD'),
              to: dates?.[1]?.format('YYYY-MM-DD'),
            })
          }
        />
        <Button onClick={() => set({ ...scope, from: undefined, to: undefined })}>全部期间</Button>
      </Space>
      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <section className="printed-statement">
          <h2>
            {data?.name} · {terms.party}往来对账单
          </h2>
          <p>
            {current.from || '最早记录'} 至 {current.to || '最新记录'}
          </p>
          <Row gutter={[12, 12]}>
            {[
              ['期初差额', data?.opening],
              [terms.invoice + '净额', data?.billed],
              [terms.payment + '合计', data?.paid],
              ['期末差额', data?.balance],
            ].map(([title, v]) => (
              <Col key={title} xs={12} md={6}>
                <Statistic title={title} value={formatMoney(Number(v ?? 0))} />
              </Col>
            ))}
          </Row>
          <Table<Line>
            size="small"
            rowKey={(r) => r.kind + r.id}
            style={{ marginBlock: 14 }}
            pagination={false}
            loading={isLoading}
            dataSource={data?.rows}
            columns={[
              { title: '日期', dataIndex: 'day' },
              { title: '类型', dataIndex: 'title' },
              { title: '票号或方式', dataIndex: 'description' },
              {
                title: terms.invoice,
                render: (_, r) => (r.billed == null ? '—' : formatMoney(r.billed)),
              },
              {
                title: terms.payment,
                render: (_, r) => (r.paid == null ? '—' : formatMoney(r.paid)),
              },
              { title: '累计差额', render: (_, r) => formatMoney(r.balance) },
            ]}
          />
          <small>
            按发票净额减去{terms.payment}合计。红票扣减，作废票排除。票款差额需结合实际往来核对。
          </small>
        </section>
      )}
    </Modal>
  );
}
