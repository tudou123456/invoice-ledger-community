import { useSearchParams } from 'react-router-dom';
import { periodRange, type PeriodValue } from './ledgerPeriod';
import { readNumber, readPage, readString, useUpdateSearchParams } from './urlState';

export function useLedgerScope() {
  const [params] = useSearchParams();
  const update = useUpdateSearchParams();
  const from = readString(params, 'from');
  const to = readString(params, 'to');
  const preset = params.get('period');
  const period: PeriodValue =
    preset === 'month' || preset === 'year'
      ? { preset, ...periodRange(preset) }
      : from && to
        ? { preset: 'custom', from, to }
        : { preset: 'all' };
  const setPeriod = (next: PeriodValue) =>
    update({
      period: next.preset === 'all' ? undefined : next.preset,
      from: next.preset === 'custom' ? next.from : undefined,
      to: next.preset === 'custom' ? next.to : undefined,
    });
  const filters = {
    keyword: readString(params, 'keyword'),
    categoryId: readString(params, 'categoryId'),
    gap: readString(params, 'gap'),
    sort: readString(params, 'sort'),
    from: period.from,
    to: period.to,
    page: readPage(params),
    pageSize: readNumber(params, 'pageSize') ?? 20,
  };
  return { period, setPeriod, filters, update, showAmounts: params.get('view') === 'amounts' };
}
