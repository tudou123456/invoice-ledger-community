import { useState } from 'react';
import { Button, Descriptions, Drawer, List, Space, Tabs } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Page } from '@/components/ui/Page';
import { PageActions } from '@/components/ui/PageActions';
import { PartyLedger, LedgerDetailSummary } from '@/components/PartyLedger';
import { useLedgerScope } from '@/lib/useLedgerScope';
import { SectionCard } from '@/components/ui/SectionCard';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { ErrorState } from '@/components/ui/ErrorState';
import { PeriodFilter } from '@/components/ui/PeriodFilter';
import { CustomerFormModal } from '@/components/CustomerFormModal';
import { InvoiceFormModal } from '@/components/InvoiceFormModal';
import { InvoiceDetailDrawer, type Doc } from '@/components/InvoiceDetailDrawer';
import { useCan } from '@/features/auth/AuthContext';
import { useIsMobile } from '@/lib/useMediaQuery';
import { useData, type Party } from '@/api/client';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { useStatement, Statement, type Line } from '@/components/Statement';
import { formatMoney } from '@/lib/money';
import { periodSectionLabel } from '@/lib/ledgerPeriod';
import { readNumber, useUpdateSearchParams } from '@/lib/urlState';
export default function CustomerLedgerPage({ side }: { side: BusinessSide }) {
  const sales = side === 'sales',
    terms = SIDE_TERMS[side],
    isMobile = useIsMobile(),
    navigate = useNavigate(),
    can = useCan();
  const editable = can(side + '.invoices.create');
  const [params] = useSearchParams(),
    update = useUpdateSearchParams();
  const selectedId = readNumber(params, terms.idKey) ?? null;
  const [printing, setPrinting] = useState(false),
    [creating, setCreating] = useState(false);
  const [entry, setEntry] = useState<{
    invoice: boolean;
    unit: { id: number; name: string };
  } | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const setSelectedId = (id: number | null) => {
    setPrinting(false);
    setDoc(null);
    update({ [terms.idKey]: id ?? undefined }, { resetPage: false });
  };
  const selectedQuery = useData<Party>(
      '/api/v1/' + terms.directory + '/' + selectedId,
      !!selectedId,
    ),
    selected = selectedQuery.data;
  const { period, setPeriod } = useLedgerScope();
  const scope = { side, partyId: selectedId ?? 0, from: period.from, to: period.to };
  const list = useStatement(scope);
  const rows = (list.data?.rows ?? []).slice().reverse();
  const invoices = rows.filter((r) => r.kind === 'invoice'),
    payments = rows.filter((r) => r.kind === 'payment');
  const billed = list.data?.billed ?? 0,
    paid = list.data?.paid ?? 0,
    gapCents = billed - paid;
  const summary = selected
    ? {
        ...selected,
        invoiceCents: billed,
        paidCents: paid,
        invoiceCount: invoices.length,
        paymentCount: payments.length,
        lastInvoiceDate: invoices[0]?.day,
        lastPaidAt: payments[0]?.day,
        lastDate: rows[0]?.day,
        gapCents,
        state: rows.length ? 'active' : 'empty',
        label: gapCents > 0 ? '票多于款' : gapCents < 0 ? '款多于票' : '票款持平',
      }
    : null;
  return (
    <Page
      title={terms.party + '台账'}
      actions={
        <PageActions
          primary={
            editable ? (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
                新建{terms.party}
              </Button>
            ) : undefined
          }
        >
          <Button onClick={() => navigate(terms.partyPath)}>{terms.party}档案</Button>
        </PageActions>
      }
    >
      <PartyLedger
        side={side}
        onOpen={setSelectedId}
        onInvoice={(unit) => setEntry({ invoice: true, unit })}
        onPayment={(unit) => setEntry({ invoice: false, unit })}
      />
      <Drawer
        rootClassName="ledger-drawer"
        open={selectedId !== null}
        onClose={() => {
          setSelectedId(null);
        }}
        width={isMobile ? '100%' : 'min(880px, 96vw)'}
        title={selected ? `${terms.party}台账 · ${selected.name}` : terms.party + '台账'}
        extra={
          selected ? (
            <Space wrap>
              <Button onClick={() => setPrinting(true)}>对账单</Button>
              {editable ? (
                <Button onClick={() => setEntry({ invoice: true, unit: selected })}>
                  {sales ? '登记发票' : '登记收票'}
                </Button>
              ) : null}
              {editable ? (
                <Button onClick={() => setEntry({ invoice: false, unit: selected })}>
                  {terms.registerPayment}
                </Button>
              ) : null}
            </Space>
          ) : null
        }
      >
        {selectedQuery.isError || list.isError ? (
          <ErrorState
            onRetry={() => {
              void list.refetch();
              void selectedQuery.refetch();
            }}
          />
        ) : !summary || !selected || !list.data ? (
          <LoadingBlock rows={8} />
        ) : (
          <div className="stack-16">
            <PeriodFilter value={period} onChange={setPeriod} />
            <LedgerDetailSummary side={side} summary={summary} period={period} />
            <div className="text-muted">
              期初差额 {formatMoney(list.data.opening)} · 期末差额 {formatMoney(list.data.balance)}{' '}
              · 已扣红票，不计作废票
            </div>
            <details>
              <summary>{terms.party}档案</summary>
              <Descriptions bordered size="small" column={isMobile ? 1 : 2}>
                {[
                  ['税号', selected.taxNo],
                  ['联系人', selected.contact],
                  ['电话', selected.phone],
                  ['备注', selected.note],
                ].map(([key, val]) => (
                  <Descriptions.Item key={key} label={key}>
                    {val || '—'}
                  </Descriptions.Item>
                ))}
              </Descriptions>
            </details>
            <Tabs
              key={selected.id}
              items={[
                { key: 'all', label: '全部往来', items: rows },
                { key: 'invoice', label: '发票', items: invoices },
                { key: 'payment', label: terms.payment, items: payments },
              ].map(({ key, label, items }) => ({
                key,
                label,
                children: (
                  <SectionCard
                    title={
                      periodSectionLabel(period, label === '全部往来' ? '往来' : label) +
                      ' (' +
                      items.length +
                      ')'
                    }
                  >
                    <List<Line>
                      className="ledger-record-list"
                      dataSource={items}
                      pagination={items.length > 10 ? { pageSize: 10 } : false}
                      renderItem={(r) => (
                        <List.Item
                          actions={[
                            <Button
                              key="detail"
                              type="link"
                              onClick={() =>
                                setDoc({ side, id: r.id, invoice: r.kind === 'invoice' })
                              }
                            >
                              查看原单
                            </Button>,
                          ]}
                        >
                          <List.Item.Meta
                            title={r.day + ' · ' + r.title}
                            description={r.description}
                          />
                          <div>
                            <b>{formatMoney(r.billed ?? r.paid)}</b>
                            <div className="text-muted">累计差额 {formatMoney(r.balance)}</div>
                          </div>
                        </List.Item>
                      )}
                    />
                  </SectionCard>
                ),
              }))}
            />
          </div>
        )}
      </Drawer>
      {entry && <InvoiceFormModal side={side} {...entry} onClose={() => setEntry(null)} />}
      {creating && (
        <CustomerFormModal
          open
          side={side}
          onClose={() => setCreating(false)}
          onSaved={(u) => {
            setCreating(false);
            setSelectedId(u.id);
          }}
        />
      )}
      {printing && selectedId && <Statement scope={scope} onClose={() => setPrinting(false)} />}
      {doc && <InvoiceDetailDrawer {...doc} onClose={() => setDoc(null)} />}
    </Page>
  );
}
