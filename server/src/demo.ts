import type { AppContext } from './db/index.js';
import { withTransaction } from './db/index.js';
import { save } from './records.js';

export function populate(ctx: AppContext) {
  const now = ctx.now();
  withTransaction(ctx, () => {
    for (const purchase of [false, true]) {
      const names = purchase
        ? ['纸坊样本', '彩墨样本', '印务样本']
        : ['远山书屋', '云杉文具', '湖畔书店'];
      for (let offset = 5; offset >= 0; offset--) {
        const time = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const month = time.getFullYear() + '-' + String(time.getMonth() + 1).padStart(2, '0');
        names.forEach((party, i) => {
          const amount =
            (purchase ? 62000 : 110000) * (1 + i) + (offset % 3) * 39000 + offset * 8700;
          const day = (d: number) =>
            month + '-' + String(offset === 0 ? Math.min(d, now.getDate()) : d).padStart(2, '0');
          save(ctx, purchase ? 'purchase-invoices' : 'invoices', {
            party,
            issueDate: day(2 + i),
            invoiceNo: 'DEMO-' + (purchase ? 'P' : 'S') + '-' + month + '-' + i,
            taxRateBp: 1300,
            amountInclTaxCents: amount,
          });
          save(ctx, purchase ? 'purchase-payments' : 'payments', {
            party,
            paidAt: day(7 + i),
            method: i === 2 ? 'cash' : 'corporate',
            amountCents:
              amount +
              (i - 1) * (offset % 2 ? -12000 : 26000) +
              (i === 1 ? [0, -32000, 18300, -51000, 25400, -73000][offset] : 0),
          });
        });
      }
    }
  });
}
