import { useMemo, useRef, useState } from 'react';
import { Empty, Input, List, Modal, Tag } from 'antd';
import type { InputRef } from 'antd';
import { FileTextOutlined, SearchOutlined, TeamOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useCan } from '@/features/auth/AuthContext';
import {
  useInvoices,
  usePurchaseInvoices,
  useCustomerOptions,
  useSupplierOptions,
} from '@/api/client';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { formatMoney } from '@/lib/money';
import { commandsOf, type AppSide } from '@/lib/navigation';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  side?: AppSide;
}

interface Command {
  key: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({ open, onClose, side = 'sales' }: CommandPaletteProps) {
  const navigate = useNavigate();
  const can = useCan();
  const inputRef = useRef<InputRef>(null);
  const [keyword, setKeyword] = useState('');
  const debounced = useDebouncedValue(keyword.trim(), 250);
  // 没有对应权限就不发请求：发了也是 403
  const canSearchInvoices = can(
    side === 'purchase' ? 'purchase.invoices.view' : 'sales.invoices.view',
  );
  const canSearchParties = can(
    side === 'purchase' ? 'purchase.suppliers.view' : 'sales.customers.view',
  );
  const customersQuery = useCustomerOptions(
    debounced,
    open && side === 'sales' && canSearchParties && debounced.length > 0,
  );
  const suppliersQuery = useSupplierOptions(
    debounced,
    open && side === 'purchase' && canSearchParties && debounced.length > 0,
  );
  const invoicesQuery = useInvoices(
    { keyword: debounced || undefined, page: 1, pageSize: 5 },
    open && side === 'sales' && canSearchInvoices && debounced.length >= 2,
  );
  const purchaseInvoicesQuery = usePurchaseInvoices(
    { keyword: debounced || undefined, page: 1, pageSize: 5 },
    open && side === 'purchase' && canSearchInvoices && debounced.length >= 2,
  );

  const run = (action: () => void) => {
    onClose();
    setKeyword('');
    action();
  };

  const commands: Command[] = useMemo(
    () =>
      commandsOf(side, can).map((item) => ({
        key: item.key,
        label: item.label,
        hint: item.hint,
        icon: item.icon,
        run: () => navigate(item.path),
      })),
    [navigate, side, can],
  );

  const partyTarget = (party: { id: number }) =>
    side === 'purchase'
      ? '/purchase/suppliers/ledger?supplierId=' + party.id
      : '/customers/ledger?customerId=' + party.id;

  const normalized = keyword.trim().toLowerCase();
  const visibleCommands = normalized
    ? commands.filter((command) => command.label.toLowerCase().includes(normalized))
    : commands;
  const customerItems = side === 'sales' ? (customersQuery.data?.items ?? []) : [];
  const supplierItems = side === 'purchase' ? (suppliersQuery.data?.items ?? []) : [];
  const invoiceItems = side === 'sales' ? (invoicesQuery.data?.items ?? []) : [];
  const purchaseInvoiceItems = side === 'purchase' ? (purchaseInvoicesQuery.data?.items ?? []) : [];
  const hasResults =
    visibleCommands.length > 0 ||
    customerItems.length > 0 ||
    supplierItems.length > 0 ||
    invoiceItems.length > 0 ||
    purchaseInvoiceItems.length > 0;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={600}
      rootClassName="app-modal command-modal"
      title={null}
      destroyOnHidden
      afterOpenChange={(value) => {
        if (value) inputRef.current?.focus();
      }}
      styles={{ body: { paddingTop: 8 } }}
    >
      <Input
        ref={inputRef}
        size="large"
        allowClear
        prefix={<SearchOutlined />}
        placeholder={side === 'purchase' ? '搜索操作、供应商或发票号…' : '搜索操作、客户或发票号…'}
        value={keyword}
        onChange={(event) => setKeyword(event.target.value)}
        onPressEnter={() => {
          const first = visibleCommands[0];
          if (first) run(first.run);
        }}
      />
      <div className="command-results">
        {!hasResults ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              side === 'purchase' ? '没有匹配的操作、供应商或发票' : '没有匹配的操作、客户或发票'
            }
          />
        ) : null}
        {visibleCommands.length > 0 ? (
          <List
            size="small"
            split={false}
            dataSource={visibleCommands}
            renderItem={(command) => (
              <List.Item className="command-item" onClick={() => run(command.run)}>
                <span className="command-item__icon">{command.icon}</span>
                <span className="command-item__label">{command.label}</span>
                {command.hint ? <Tag bordered={false}>{command.hint}</Tag> : null}
              </List.Item>
            )}
          />
        ) : null}
        {customerItems.length > 0 ? (
          <>
            <div className="command-group">客户</div>
            <List
              size="small"
              split={false}
              dataSource={customerItems}
              renderItem={(customer) => (
                <List.Item
                  className="command-item"
                  onClick={() => run(() => navigate(partyTarget(customer)))}
                >
                  <span className="command-item__icon">
                    <TeamOutlined />
                  </span>
                  <span className="command-item__label">{customer.name}</span>
                  <span className="command-item__meta">{customer.taxNo || '未登记税号'}</span>
                </List.Item>
              )}
            />
          </>
        ) : null}
        {supplierItems.length > 0 ? (
          <>
            <div className="command-group">供应商</div>
            <List
              size="small"
              split={false}
              dataSource={supplierItems}
              renderItem={(supplier) => (
                <List.Item
                  className="command-item"
                  onClick={() => run(() => navigate(partyTarget(supplier)))}
                >
                  <span className="command-item__icon">
                    <TeamOutlined />
                  </span>
                  <span className="command-item__label">{supplier.name}</span>
                  <span className="command-item__meta">{supplier.taxNo || '未登记税号'}</span>
                </List.Item>
              )}
            />
          </>
        ) : null}
        {invoiceItems.length > 0 ? (
          <>
            <div className="command-group">发票</div>
            <List
              size="small"
              split={false}
              dataSource={invoiceItems}
              renderItem={(invoice) => (
                <List.Item
                  className="command-item"
                  onClick={() =>
                    run(() =>
                      navigate(
                        `/invoices?detail=${invoice.id}&keyword=${encodeURIComponent(invoice.invoiceNo)}`,
                      ),
                    )
                  }
                >
                  <span className="command-item__icon">
                    <FileTextOutlined />
                  </span>
                  <span className="command-item__label">{invoice.invoiceNo}</span>
                  <span className="command-item__meta">
                    {invoice.customerName} · {formatMoney(invoice.amountInclTaxCents)}
                  </span>
                </List.Item>
              )}
            />
          </>
        ) : null}
        {purchaseInvoiceItems.length > 0 ? (
          <>
            <div className="command-group">发票</div>
            <List
              size="small"
              split={false}
              dataSource={purchaseInvoiceItems}
              renderItem={(invoice) => (
                <List.Item
                  className="command-item"
                  onClick={() =>
                    run(() =>
                      navigate(
                        `/purchase/invoices?detail=${invoice.id}&keyword=${encodeURIComponent(invoice.invoiceNo)}`,
                      ),
                    )
                  }
                >
                  <span className="command-item__icon">
                    <FileTextOutlined />
                  </span>
                  <span className="command-item__label">{invoice.invoiceNo}</span>
                  <span className="command-item__meta">
                    {invoice.supplierName} · {formatMoney(invoice.amountInclTaxCents)}
                  </span>
                </List.Item>
              )}
            />
          </>
        ) : null}
      </div>
    </Modal>
  );
}
