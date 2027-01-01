import { DatePicker, Segmented } from 'antd';
import dayjs from 'dayjs';
import {
  PERIOD_OPTIONS,
  periodRange,
  type PeriodPreset,
  type PeriodValue,
} from '@/lib/ledgerPeriod';

interface PeriodFilterProps {
  value: PeriodValue;
  onChange: (value: PeriodValue) => void;
}

/** 台账详情抽屉里的时间范围选择：全部 / 本月 / 本年 / 自定义。 */
export function PeriodFilter({ value, onChange }: PeriodFilterProps) {
  const changePreset = (preset: PeriodPreset) => {
    if (preset !== 'custom') {
      onChange({ preset, ...periodRange(preset) });
      return;
    }
    const fallback = dayjs().startOf('month').format('YYYY-MM-DD');
    const today = dayjs().format('YYYY-MM-DD');
    onChange({
      preset: 'custom',
      from: value.from ?? fallback,
      to: value.to ?? today,
    });
  };

  const changeFrom = (from: string) => {
    const to = value.to && value.to < from ? from : (value.to ?? from);
    onChange({ preset: 'custom', from, to });
  };

  const changeTo = (to: string) => {
    const from = value.from && value.from > to ? to : (value.from ?? to);
    onChange({ preset: 'custom', from, to });
  };

  return (
    <div className="period-filter">
      <div className="period-filter__head">
        <span className="period-filter__label">时间范围</span>
        <span className="period-filter__hint">指标与下方记录同步</span>
      </div>
      <Segmented
        block
        value={value.preset}
        options={PERIOD_OPTIONS}
        onChange={(preset) => changePreset(preset as PeriodPreset)}
      />
      {value.preset === 'custom' ? (
        <div className="period-filter__dates">
          <DatePicker
            value={value.from ? dayjs(value.from) : null}
            format="YYYY-MM-DD"
            allowClear={false}
            placeholder="开始日期"
            onChange={(date) => {
              if (date) changeFrom(date.format('YYYY-MM-DD'));
            }}
          />
          <DatePicker
            value={value.to ? dayjs(value.to) : null}
            format="YYYY-MM-DD"
            allowClear={false}
            placeholder="结束日期"
            onChange={(date) => {
              if (date) changeTo(date.format('YYYY-MM-DD'));
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
