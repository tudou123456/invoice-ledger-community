import { useState } from 'react';
import { AutoComplete, Button, Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useCan } from '@/features/auth/AuthContext';
import { useCustomerOptions, useSupplierOptions, useLedger } from '@/api/client';
import { SIDE_TERMS, type BusinessSide } from '@/lib/businessTerms';
import { formatMoney } from '@/lib/money';
import { SectionCard } from '../ui/SectionCard';
import { ErrorState } from '../ui/ErrorState';

function useLedgerAccess(side: BusinessSide) {
  const can = useCan();
  return can(side === 'sales' ? 'sales.customers.view' : 'purchase.suppliers.view');
}

export function LedgerSearch({ side }: { side: BusinessSide }) {
  const [keyword, setKeyword] = useState('');
  const navigate = useNavigate();
  const allowed = useLedgerAccess(side);
  const terms = SIDE_TERMS[side];
  const input = keyword.trim();
  const enabled = allowed && !!input;
  const sales = side === 'sales';
  const customers = useCustomerOptions(input, enabled && sales);
  const suppliers = useSupplierOptions(input, enabled && !sales);
  const query = sales ? customers : suppliers;
  if (!allowed) return null;
  const base = terms.partyPath + '/ledger?';
  const options = enabled
    ? (query.data?.items ?? [])
        .filter((p) =>
          [p.name, p.taxNo, p.contact, p.phone].some((field) =>
            field?.toLowerCase().includes(input.toLowerCase()),
          ),
        )
        .map((p) => ({
          value: String(p.id),
          label: (
            <span className="party-option">
              {p.name} <small>{p.taxNo}</small>
            </span>
          ),
        }))
    : [];
  return (
    <div className="ledger-search">
      <strong>快捷查账</strong>
      <AutoComplete
        value={keyword}
        onChange={setKeyword}
        options={options}
        defaultActiveFirstOption={false}
        onSelect={(id) => navigate(base + (sales ? 'customerId=' : 'supplierId=') + id)}
        notFoundContent={
          enabled
            ? query.isError
              ? '查询失败，请重试'
              : query.isFetching
                ? '正在查找…'
                : '没有匹配的单位'
            : null
        }
      >
        <Input.Search
          allowClear
          size="large"
          enterButton={
            <>
              <SearchOutlined /> 查账
            </>
          }
          placeholder={terms.party + '名称或税号'}
          onSearch={(value, _, info) => {
            if (info?.source !== 'clear')
              navigate(base + 'keyword=' + encodeURIComponent(value.trim()));
          }}
        />
      </AutoComplete>
    </div>
  );
}

export function PriorityParties({ side }: { side: BusinessSide }) {
  const can = useCan();
  const allowed = useLedgerAccess(side);
  const navigate = useNavigate();
  const terms = SIDE_TERMS[side];
  const sales = side === 'sales';
  const query = useLedger(side, { gap: 'moreBills', sort: 'gap', page: 1, pageSize: 5 }, allowed);
  const base = terms.partyPath + '/ledger?';
  if (!allowed || (!query.isError && !query.data?.total)) return null;
  return (
    <SectionCard
      title={'重点往来 · ' + '票多于款'}
      className="priority-parties"
      extra={
        <Button type="link" size="small" onClick={() => navigate(base + 'gap=moreBills')}>
          查看全部
        </Button>
      }
    >
      {query.isError ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : (
        query.data?.items.map((row) => {
          const { id, name } = row;
          const payment = new URLSearchParams({
            new: '1',
            [sales ? 'prefillCustomerId' : 'prefillSupplierId']: String(id),
            prefillAmountCents: String(row.gapCents),
          });
          return (
            <div key={id} className="priority-row">
              <button
                type="button"
                onClick={() => navigate(base + (sales ? 'customerId=' : 'supplierId=') + id)}
              >
                {name}
              </button>
              <strong>{formatMoney(row.gapCents)}</strong>
              {can(side + '.payments.create') && (
                <Button
                  type="link"
                  size="small"
                  onClick={() => navigate(terms.paymentPath + '?' + payment.toString())}
                >
                  {terms.registerPayment}
                </Button>
              )}
            </div>
          );
        })
      )}
    </SectionCard>
  );
}
