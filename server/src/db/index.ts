import type { DatabaseSync as DatabaseSyncInstance } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabase } from './schema.js';

export type DB = DatabaseSyncInstance;

export interface AppContext {
  readOnlyWorker?: boolean;
  db: DB;
  dataDir: string;
  attachmentsDir: string;
  backupsDir: string;
  exportsDir: string;
  port: number;
  now: () => Date;
}

export interface CreateContextOptions {
  dataDir: string;
  dbFileName?: string;
  port?: number;
  now?: () => Date;
}

export function createContext(options: CreateContextOptions): AppContext {
  const dataDir = path.resolve(options.dataDir);
  const attachmentsDir = path.join(dataDir, 'attachments');
  const backupsDir = path.join(dataDir, 'backups');
  const exportsDir = path.join(dataDir, 'exports');
  for (const dir of [dataDir, attachmentsDir, backupsDir, exportsDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const dbFileName = path.join(dataDir, options.dbFileName ?? 'app.db');
  const db = createDatabase(dbFileName, dataDir);
  return {
    db,
    dataDir,
    attachmentsDir,
    backupsDir,
    exportsDir,
    port: options.port ?? 3000,
    now: options.now ?? (() => new Date()),
  };
}

interface TransactionEffects {
  commit: Array<() => void>;
  rollback: Array<() => void>;
}

const transactions = new WeakMap<DB, TransactionEffects>();

export function afterCommit(ctx: AppContext, effect: () => void): void {
  const current = transactions.get(ctx.db);
  if (current) current.commit.push(effect);
  else effect();
}

export function onRollback(ctx: AppContext, effect: () => void): void {
  transactions.get(ctx.db)?.rollback.push(effect);
}

function runEffects(effects: Array<() => void>): void {
  for (const effect of effects) {
    try {
      effect();
    } catch (error) {
      console.warn('[db] 事务结束后的清理失败', error);
    }
  }
}

export function withTransaction<T>(ctx: AppContext, fn: () => T): T {
  const parent = transactions.get(ctx.db);
  const current: TransactionEffects = { commit: [], rollback: [] };
  ctx.db.exec(parent ? 'SAVEPOINT nested_tx' : 'BEGIN IMMEDIATE');
  transactions.set(ctx.db, current);
  let result: T;
  try {
    result = fn();
    ctx.db.exec(parent ? 'RELEASE SAVEPOINT nested_tx' : 'COMMIT');
  } catch (error) {
    try {
      if (ctx.db.isTransaction) {
        ctx.db.exec(
          parent ? 'ROLLBACK TO SAVEPOINT nested_tx; RELEASE SAVEPOINT nested_tx' : 'ROLLBACK',
        );
      }
    } finally {
      runEffects(current.rollback.reverse());
    }
    throw error;
  } finally {
    if (parent) transactions.set(ctx.db, parent);
    else transactions.delete(ctx.db);
  }
  if (parent) {
    for (const effect of current.commit) parent.commit.push(effect);
    for (const effect of current.rollback) parent.rollback.push(effect);
  } else runEffects(current.commit);
  return result;
}
