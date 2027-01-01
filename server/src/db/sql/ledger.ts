export function netAmountSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status IN ('normal','red') THEN ${p}amount_incl_tax_cents ELSE 0 END), 0)`;
}

export function netTaxSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status IN ('normal','red') THEN ${p}tax_cents ELSE 0 END), 0)`;
}

export function netCountSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status IN ('normal','red') THEN 1 ELSE 0 END), 0)`;
}

export function voidCountSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status = 'void' THEN 1 ELSE 0 END), 0)`;
}

export function redCountSql(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `COALESCE(SUM(CASE WHEN ${p}invoice_status = 'red' THEN 1 ELSE 0 END), 0)`;
}
