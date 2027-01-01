import type { AppContext } from './db/index.js';
import type { PaymentTarget } from '../../shared/paymentRules.js';

import { paymentImports as handlers } from './services/paymentImports.js';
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
