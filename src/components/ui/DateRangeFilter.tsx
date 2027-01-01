import { DatePicker } from 'antd';
import dayjs from 'dayjs';
import { useIsMobile } from '@/lib/useMediaQuery';

interface DateRangeFilterProps {
  from?: string;
  to?: string;
  onChange: (from?: string, to?: string) => void;
  placeholder?: [string, string];
  allowClear?: boolean;
  desktopWidth?: number;
}

/**
 * 桌面用区间选择器；手机端拆成两个单日期选择，避免双月面板超出屏幕。
 */
export function DateRangeFilter({
  from,
  to,
  onChange,
  placeholder = ['开始日期', '结束日期'],
  allowClear = true,
  desktopWidth,
}: DateRangeFilterProps) {
  const isMobile = useIsMobile();

  if (!isMobile) {
    return (
      <DatePicker.RangePicker
        value={from || to ? [from ? dayjs(from) : null, to ? dayjs(to) : null] : null}
        onChange={(values) =>
          onChange(values?.[0]?.format('YYYY-MM-DD'), values?.[1]?.format('YYYY-MM-DD'))
        }
        placeholder={placeholder}
        allowClear={allowClear}
        style={desktopWidth ? { width: desktopWidth } : undefined}
      />
    );
  }

  const changeRange = (start?: string, end?: string) => {
    if (start && end && start > end) onChange(end, start);
    else onChange(start, end);
  };

  return (
    <div className="date-range-mobile">
      <DatePicker
        inputReadOnly
        value={from ? dayjs(from) : null}
        onChange={(value) => changeRange(value?.format('YYYY-MM-DD'), to)}
        placeholder={placeholder[0]}
        allowClear={allowClear}
      />
      <DatePicker
        inputReadOnly
        value={to ? dayjs(to) : null}
        onChange={(value) => changeRange(from, value?.format('YYYY-MM-DD'))}
        placeholder={placeholder[1]}
        allowClear={allowClear}
      />
    </div>
  );
}
