import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { writeSnapshot } from './snapshot.js';
import { templateSchema } from '../templateSchema.js';

export const APPLICATION = 0x434c4447;
export const DB_NAME = 'community.db';

function tables(purchase: boolean) {
  const party = purchase ? 'supplier' : 'customer',
    prefix = purchase ? 'purchase_' : '';
  return `
  CREATE TABLE ${party}s (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, short_name TEXT, tax_no TEXT, contact TEXT,
    agent TEXT, phone TEXT, email TEXT, address TEXT, legal_person TEXT, bank_name TEXT, bank_account TEXT, zip TEXT,
    default_item_name TEXT, default_item_model TEXT, category_id INTEGER REFERENCES categories(id),
    source TEXT NOT NULL DEFAULT 'manual', external_id TEXT, note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE ${prefix}invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,invoice_no TEXT NOT NULL,invoice_code TEXT,check_code TEXT,
    invoice_type_id INTEGER NOT NULL REFERENCES invoice_types(id),${party}_id INTEGER REFERENCES ${party}s(id),
    ${party}_name TEXT NOT NULL,${party}_tax_no TEXT,
    category_id INTEGER REFERENCES categories(id),amount_incl_tax_cents INTEGER NOT NULL,
    amount_excl_tax_cents INTEGER NOT NULL,tax_rate_bp INTEGER NOT NULL,tax_cents INTEGER NOT NULL,
    is_mixed_rate INTEGER DEFAULT 0 NOT NULL,issue_date TEXT NOT NULL,invoice_status TEXT NOT NULL,
    payment_method TEXT,
    note TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX ${prefix}number_code ON ${prefix}invoices(invoice_no,ifnull(invoice_code,''));
  CREATE INDEX ${prefix}invoice_party ON ${prefix}invoices(${party}_id,issue_date);
  CREATE TABLE ${prefix}payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,${party}_id INTEGER REFERENCES ${party}s(id),${party}_name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
    method TEXT NOT NULL,kind TEXT NOT NULL,paid_at TEXT NOT NULL,note TEXT,bill_no TEXT,bill_type TEXT,
    bill_issue_date TEXT,bill_due_date TEXT,bill_drawer TEXT,bill_payee TEXT,attachment_id INTEGER,created_at TEXT NOT NULL
  );
  CREATE INDEX ${prefix}payment_party ON ${prefix}payments(${party}_id,paid_at);
  `;
}

// 已发布的迁移保持不变。后续变更只追加，启动时按序执行。
export const migrations = [
  `CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','editor','reader')),enabled INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE sessions(digest TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
  CREATE TABLE business_receipts(user_id INTEGER,side TEXT,request_key TEXT,payload_hash TEXT,response_json TEXT,expires_at INTEGER,
    PRIMARY KEY(user_id,side,request_key));
  CREATE TABLE categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER);
  CREATE TABLE tags(id INTEGER PRIMARY KEY,name TEXT UNIQUE,color TEXT,created_at TEXT);
  CREATE TABLE tag_links(tag_id INTEGER REFERENCES tags(id) ON DELETE CASCADE,entity_type TEXT,entity_id INTEGER,PRIMARY KEY(tag_id,entity_type,entity_id));
  CREATE TABLE invoice_types(id INTEGER PRIMARY KEY,code TEXT,name TEXT,group_name TEXT DEFAULT '发票',default_rate_bp INTEGER DEFAULT 1300,sort INTEGER DEFAULT 0);
  INSERT INTO invoice_types(id,code,name,sort) VALUES(1,'regular','普通发票',1),(2,'special','专用发票',2),(3,'other','其他发票',3);
  CREATE TABLE attachments(id INTEGER PRIMARY KEY AUTOINCREMENT,entity_type TEXT,entity_id INTEGER,side TEXT,
    original_name TEXT,stored_path TEXT UNIQUE,mime TEXT,size INTEGER,uploaded_by INTEGER,created_at TEXT);
  CREATE INDEX files_by_owner ON attachments(side,entity_type,entity_id);
  ${tables(false)}
  ${tables(true)}`,
  `CREATE TABLE audit(id INTEGER PRIMARY KEY,user_id INTEGER,action TEXT,record_id INTEGER,created_at TEXT);
  CREATE INDEX expires ON business_receipts(expires_at);`,
  `CREATE TABLE payment_imports(
    id TEXT PRIMARY KEY, target TEXT NOT NULL CHECK(target IN ('payments','purchase-payments')),
    sheet TEXT NOT NULL, file_hash TEXT NOT NULL, rule_id TEXT NOT NULL, rule_version TEXT NOT NULL,
    rule_title TEXT NOT NULL, rule_hash TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL, record_count INTEGER NOT NULL, amount_cents INTEGER NOT NULL
  );
  CREATE TABLE payment_origins(
    target TEXT NOT NULL, record_id INTEGER NOT NULL, batch_id TEXT NOT NULL REFERENCES payment_imports(id),
    line INTEGER NOT NULL, PRIMARY KEY(target,record_id), UNIQUE(batch_id,line)
  ) WITHOUT ROWID;`,
  `${templateSchema}
  CREATE TABLE registration_snapshots(
    target TEXT NOT NULL, record_id INTEGER NOT NULL, party_id INTEGER NOT NULL, receipt TEXT NOT NULL,
    created_at TEXT NOT NULL, PRIMARY KEY(target,record_id)
  ) WITHOUT ROWID;
  CREATE TABLE original_repairs(
    id INTEGER PRIMARY KEY, target TEXT NOT NULL, record_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id), attachment_id INTEGER NOT NULL,
    previous_metadata TEXT, created_at TEXT NOT NULL
  );
  CREATE INDEX repairs_for_record ON original_repairs(target,record_id,id);`,
  `ALTER TABLE categories ADD COLUMN color TEXT;
  ALTER TABLE categories ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE categories ADD COLUMN note TEXT;
  ALTER TABLE categories ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
  ALTER TABLE categories ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
  ALTER TABLE payments ADD COLUMN category_id INTEGER REFERENCES categories(id);
  ALTER TABLE purchase_payments ADD COLUMN category_id INTEGER REFERENCES categories(id);
  CREATE INDEX category_parent ON categories(parent_id);
  CREATE INDEX category_customers ON customers(category_id);
  CREATE INDEX category_suppliers ON suppliers(category_id);
  CREATE INDEX category_sales ON invoices(category_id);
  CREATE INDEX category_purchase ON purchase_invoices(category_id);
  CREATE INDEX category_receipts ON payments(category_id);
  CREATE INDEX category_disbursements ON purchase_payments(category_id);
  CREATE INDEX tags_by_record ON tag_links(entity_type,entity_id);`,
];
export function inspect(db: DatabaseSync) {
  if (db.prepare('PRAGMA application_id').get()?.application_id !== APPLICATION)
    throw Error('数据文件不属于社区版，已停止');
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (version < 1 || version > migrations.length)
    throw Error('不支持的数据库版本，已停止以保护数据');
  return version;
}
export function createDatabase(filename: string, dataDir: string) {
  if (path.basename(filename) !== DB_NAME || fs.existsSync(path.join(dataDir, 'app.db')))
    throw Error('只允许使用独立的社区数据目录');
  const exists = fs.existsSync(filename);
  if (exists && (!fs.lstatSync(filename).isFile() || fs.lstatSync(filename).isSymbolicLink()))
    throw Error('非法数据文件');
  const db = new DatabaseSync(filename);
  try {
    const version = exists ? inspect(db) : 0;
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL');
    if (version < migrations.length) {
      if (version)
        writeSnapshot(
          db,
          path.join(dataDir, 'backups', `before-v${version + 1}-${randomUUID()}.db`),
        );
      db.exec('BEGIN IMMEDIATE');
      if (Number(db.prepare('PRAGMA user_version').get()?.user_version) !== version)
        throw Error('升级冲突，请重启');
      for (let i = version; i < migrations.length; i++) db.exec(migrations[i]);
      db.exec(
        `PRAGMA application_id=${APPLICATION}; PRAGMA user_version=${migrations.length}; COMMIT`,
      );
    }
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
