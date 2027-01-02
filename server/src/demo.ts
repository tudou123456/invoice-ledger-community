import type { AppContext } from './db/index.js';
import { withTransaction } from './db/index.js';
import { save } from './records.js';
import { createCategory } from './services/categories.js';
import { createTag } from './services/tags.js';

export function populate(ctx: AppContext) {
  const now = ctx.now();
  withTransaction(ctx, () => {
    const sample = createTag(ctx, { name: '月结', color: '#2454ad' });
    const project = createTag(ctx, { name: '项目用票', color: '#008269' });
    for (const purchase of [false, true]) {
      const color = purchase ? '#008269' : '#2454ad';
      const root = createCategory(ctx, {
        name: purchase ? '材料采购' : '图书销售',
        color,
        sort: purchase ? 2 : 1,
      });
      const groups = (
        purchase ? ['纸张', '印刷', '装订'] : ['门店零售', '渠道批发', '团体订购']
      ).map(
        (name, index) => createCategory(ctx, { name, parentId: root.id, color, sort: index }).id,
      );
      const names = purchase
        ? ['纸坊样本', '彩墨样本', '印务样本']
        : ['远山书屋', '云杉文具', '湖畔书店'];
      for (let offset = 5; offset >= 0; offset--) {
        const time = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const month = time.getFullYear() + '-' + String(time.getMonth() + 1).padStart(2, '0');
        names.forEach((party, i) => {
          const categoryId = i === 2 && offset === 0 ? null : groups[i];
          if (offset === 5)
            save(ctx, purchase ? 'suppliers' : 'customers', { name: party, categoryId });
          const amount =
            (purchase ? 62000 : 110000) * (1 + i) + (offset % 3) * 39000 + offset * 8700;
          const day = (d: number) =>
            month + '-' + String(offset === 0 ? Math.min(d, now.getDate()) : d).padStart(2, '0');
          save(ctx, purchase ? 'purchase-invoices' : 'invoices', {
            party,
            categoryId,
            tagIds: i === 1 ? [sample.id] : i === 2 ? [project.id] : [],
            issueDate: day(2 + i),
            invoiceNo: 'DEMO-' + (purchase ? 'P' : 'S') + '-' + month + '-' + i,
            taxRateBp: 1300,
            amountInclTaxCents: amount,
          });
          save(ctx, purchase ? 'purchase-payments' : 'payments', {
            party,
            categoryId,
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
