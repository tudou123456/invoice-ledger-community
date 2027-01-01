import fs from 'node:fs';
import { createRequire } from 'node:module';
import type { DatabaseSync } from 'node:sqlite';

const sqlite = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

/** SQLite 自己合并 WAL 和主库。失败时不退回到单独复制可能过期的 app.db。 */
export function writeSnapshot(
  db: DatabaseSync,
  target: string,
  inspect?: (db: DatabaseSync) => void,
): void {
  if (fs.existsSync(target)) throw new Error('备份快照已经存在，不能覆盖');
  try {
    db.prepare('VACUUM INTO ?').run(target);
    const snapshot = new sqlite.DatabaseSync(target, { readOnly: true });
    try {
      if (snapshot.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
        throw new Error('数据库备份完整性检查失败');
      }
      inspect?.(snapshot);
    } finally {
      snapshot.close();
    }
  } catch (error) {
    fs.rmSync(target, { force: true });
    throw error;
  }
}
