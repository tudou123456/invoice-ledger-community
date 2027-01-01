import { useRef, useState, type ReactNode } from 'react';
import { Button, Drawer, Input, type InputRef } from 'antd';
import { FilterOutlined } from '@ant-design/icons';
import { useIsMobile } from '@/lib/useMediaQuery';

interface FilterBarProps {
  children: ReactNode;
  onReset?: () => void;
  search?: {
    value?: string;
    placeholder: string;
    width?: number;
    onSearch: (keyword: string | undefined) => void;
  };
  extra?: ReactNode;
  advanced?: ReactNode;
  advancedCount?: number;
  activeCount?: number;
}

export function FilterBar({
  children,
  onReset,
  search,
  extra,
  activeCount = 0,
  advanced,
  advancedCount = 0,
}: FilterBarProps) {
  const isMobile = useIsMobile();
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const input = useRef<InputRef>(null);
  const [resetId, setResetId] = useState(0);
  const reset = () => {
    // 即使从未提交过搜索，也要清掉输入框里的草稿。
    setResetId((id) => id + 1);
    onReset?.();
    setOpen(false);
  };
  const submitSearch = (value: string) => {
    const keyword = value.trim() || undefined;
    if (search && keyword !== (search.value || undefined)) search.onSearch(keyword);
  };
  const fields = (
    <>
      {search && (
        <Input.Search
          ref={input}
          key={resetId + ':' + (search.value ?? '')}
          defaultValue={search.value}
          allowClear
          aria-label={search.placeholder}
          placeholder={search.placeholder}
          style={{ width: search.width ?? 260 }}
          onSearch={(value, _, info) => {
            submitSearch(value);
            if (isMobile && info?.source !== 'clear') setOpen(false);
          }}
        />
      )}
      {children}
    </>
  );

  return (
    <div className="filter-bar ui-filter-bar">
      {!isMobile ? <div className="ui-filter-bar__items">{fields}</div> : null}
      <div className="ui-filter-bar__actions">
        {!isMobile && advanced && (
          <Button type="text" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? '收起筛选' : '高级筛选'}
            {advancedCount ? ' (' + advancedCount + ')' : ''}
          </Button>
        )}
        {!isMobile && onReset ? (
          <Button type="text" onClick={reset}>
            重置
          </Button>
        ) : null}
        {isMobile ? (
          <>
            <Button
              className="filter-trigger"
              icon={<FilterOutlined />}
              onClick={() => setOpen(true)}
            >
              {activeCount > 0 ? `筛选 (${activeCount})` : search ? '搜索与筛选' : '筛选'}
              {search?.value && <span className="filter-keyword">{search.value}</span>}
            </Button>
            {activeCount > 0 && onReset && (
              <Button type="text" onClick={reset}>
                重置
              </Button>
            )}
          </>
        ) : null}
      </div>
      {!isMobile && expanded && advanced && (
        <div className="ui-filter-bar__items advanced-fields">{advanced}</div>
      )}
      {extra ? <div className="ui-filter-bar__extra">{extra}</div> : null}

      {isMobile ? (
        <Drawer
          open={open}
          destroyOnHidden
          onClose={() => setOpen(false)}
          placement="bottom"
          height="auto"
          title="筛选条件"
          rootClassName="filter-sheet"
          styles={{ body: { maxHeight: '68dvh', overflowY: 'auto', paddingBottom: 12 } }}
          footer={
            <div className="filter-sheet__footer">
              <Button block onClick={reset}>
                重置
              </Button>
              <Button
                block
                type="primary"
                onClick={() => {
                  if (input.current?.input) submitSearch(input.current.input.value);
                  setOpen(false);
                }}
              >
                查看结果
              </Button>
            </div>
          }
        >
          <div className="filter-sheet__body">
            {fields}
            {advanced}
          </div>
        </Drawer>
      ) : null}
    </div>
  );
}
