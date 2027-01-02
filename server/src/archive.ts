import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { inspect, DB_NAME } from './db/schema.js';
import { writeSnapshot } from './db/snapshot.js';
import type { AppContext } from './db/index.js';
import { attachmentAbsolutePath } from './services/attachments.js';

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const max = 256 * 1024 * 1024;
function files(db: DatabaseSync) {
  inspect(db);
  if (
    db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    throw Error('数据校验失败');
  return db
    .prepare('SELECT stored_path,size FROM attachments')
    .all()
    .map((row) => {
      const file = String(row.stored_path).replaceAll('\\', '/');
      if (!/^attachments\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.(pdf|ofd|png|jpg|jpeg|webp)$/i.test(file))
        throw Error('原件路径无效');
      return { file, size: Number(row.size) };
    });
}
function readSnapshot(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return files(db);
  } finally {
    db.close();
  }
}
export async function archive(ctx: Pick<AppContext, 'db' | 'attachmentsDir'>) {
  inspect(ctx.db);
  const temp = fs.mkdtempSync(path.join(tmpdir(), 'community-backup-'));
  const zip = new JSZip(),
    sums: Record<string, string> = {};
  let total = 0;
  function add(name: string, filename: string, size: number) {
    if ((total += size) > max) throw Error('在线备份超过 256 MiB，请停服后复制完整数据目录');
    const bytes = fs.readFileSync(filename);
    if (bytes.length !== size) throw Error('原件大小不匹配');
    zip.file(name, bytes, { createFolders: false });
    sums[name] = hash(bytes);
  }
  try {
    const snapshot = path.join(temp, DB_NAME);
    writeSnapshot(ctx.db, snapshot);
    const db = new DatabaseSync(snapshot);
    try {
      db.exec('DELETE FROM sessions');
    } finally {
      db.close();
    }
    add(DB_NAME, snapshot, fs.statSync(snapshot).size);
    for (const { file, size } of readSnapshot(snapshot)) {
      add(file, attachmentAbsolutePath(ctx as AppContext, { stored_path: file }), size);
    }
    zip.file('checksums.json', JSON.stringify(sums));
    return await zip.generateAsync({ type: 'nodebuffer' });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
export async function restore(input: Buffer, destination: string) {
  if (fs.existsSync(destination)) throw Error('目标目录已存在，拒绝覆盖');
  if (input.length > max + 8 * 1024 * 1024) throw Error('备份文件过大');
  const zip = await JSZip.loadAsync(input);
  let total = 0;
  async function entry(name: string) {
    const item = zip.file(name);
    if (!item || item.unsafeOriginalName !== name) throw Error('缺少备份项 ' + name);
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const stream = item.nodeStream();
      stream.on('data', (data) => {
        const bytes = Buffer.from(data);
        if ((total += bytes.length) > max + 8 * 1024 * 1024) {
          stream.pause();
          reject(Error('备份容量超限'));
          return;
        }
        chunks.push(bytes);
      });
      stream.on('error', reject);
      stream.on('end', resolve);
    });
    return Buffer.concat(chunks);
  }
  const sums = JSON.parse((await entry('checksums.json')).toString());
  const temp = fs.mkdtempSync(path.join(path.dirname(path.resolve(destination)), '.restore-'));
  try {
    async function save(file: string, size?: number) {
      const data = await entry(file);
      if (hash(data) !== sums[file] || (size != null && data.length !== size))
        throw Error('备份校验失败');
      const full = path.join(temp, file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, data, { flag: 'wx' });
    }
    await save(DB_NAME);
    const rows = readSnapshot(path.join(temp, DB_NAME));
    for (const row of rows) await save(row.file, row.size);
    if (rows.length + 2 !== Object.keys(zip.files).length) throw Error('备份项数量不匹配');
    // Some filesystems briefly keep a handle open after validating the snapshot.
    for (let attempt = 0; ; attempt++) {
      if (fs.existsSync(destination)) throw Error('目标目录已存在，拒绝覆盖');
      try {
        fs.renameSync(temp, destination);
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '')) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
      }
    }
  } catch (e) {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 4 });
    throw e;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [mode, file, directory] = process.argv.slice(2);
  if (!file) throw Error('请指定备份文件');
  if (mode === 'restore' && directory) await restore(fs.readFileSync(file), directory);
  else if (mode === 'backup') {
    const root = path.resolve(process.env.COMMUNITY_DATA_DIR ?? 'storage');
    const db = new DatabaseSync(path.join(root, DB_NAME), { readOnly: true });
    try {
      fs.writeFileSync(
        file,
        await archive({ db, attachmentsDir: path.join(root, 'attachments') }),
        { flag: 'wx' },
      );
    } finally {
      db.close();
    }
  } else throw Error('使用 backup 文件名 或 restore 文件名 新目录');
  console.log('完成', file);
}
