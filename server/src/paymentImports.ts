import type { AppContext } from './db/index.js';
import type { PaymentTarget } from '../../shared/paymentRules.js';

import { paymentImports as handlers } from './services/paymentImports.js';
import { sheetCatalog } from './sheets.js';
import { audit, parseInput, save } from './records.js';
import { assertWriter } from './auth/http/gate.js';
export { isPaymentTarget } from './services/paymentImports.js';
export function importSource(ctx: AppContext, key: PaymentTarget, id: number) {
  return ctx.db
    .prepare(
      `SELECT b.id AS batchId,o.line,b.sheet,b.rule_title AS ruleTitle,
    b.rule_version AS ruleVersion,b.created_at AS createdAt
    FROM payment_origins o JOIN payment_imports b ON b.id=o.batch_id AND o.target=b.target
    WHERE o.target=? AND o.record_id=?`,
    )
    .get(key, id);
}

export function paymentImports(ctx: AppContext) {
  return handlers(ctx, {
    review(source, result) {
      const indexes = source.headers.flatMap((name, i) => (name.trim() === '业务分类' ? [i] : []));
      if (!indexes.length) return;
      const index = indexes[0];
      if (indexes.length > 1 || Object.values(result.columns).includes(source.headers[index])) {
        result.issues.push({
          line: 1,
          code: 'CATEGORY',
          field: 'category',
          message: '业务分类列重复或已用于其他字段，请检查表头',
        });
        return;
      }
      const catalog = sheetCatalog(ctx);
      const cells = new Map(source.rows.map((r) => [r.line, r.cells[index]]));
      for (const row of result.rows) {
        try {
          Object.assign(row, catalog.parse(cells.get(row.line)));
        } catch (error) {
          result.issues.push({
            line: row.line,
            code: 'CATEGORY',
            field: 'category',
            message: (error as Error).message,
          });
        }
      }
    },
    authorize(req, id) {
      assertWriter(ctx, req, id);
      return true;
    },
    begin({ key, batchId, sheet, fileHash, rule, ruleHash, userId, count, amountCents }) {
      ctx.db
        .prepare(
          `INSERT INTO payment_imports
        (id,target,sheet,file_hash,rule_id,rule_version,rule_title,rule_hash,user_id,created_at,record_count,amount_cents)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          batchId,
          key,
          sheet,
          fileHash,
          rule.id,
          rule.version,
          rule.title,
          ruleHash,
          userId,
          ctx.now().toISOString(),
          count,
          amountCents,
        );
      const link = ctx.db.prepare(
        'INSERT INTO payment_origins(target,record_id,batch_id,line) VALUES(?,?,?,?)',
      );

      return ({ line, ...values }) => {
        const input = parseInput(key, values);
        const { id } = save(ctx, key, input);
        link.run(key, id, batchId, line);
        audit(ctx, userId, 'import:' + key, id);

        return id;
      };
    },
  });
}
