import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { createCommunity } from '../dist/server/src/app.js';
import { populate } from '../dist/server/src/demo.js';
import { restore } from '../dist/server/src/archive.js';
import { APPLICATION, DB_NAME, migrations } from '../dist/server/src/db/schema.js';

const cleanups = new WeakMap();
function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-test-'));
  const steps = [];
  cleanups.set(t, steps);
  t.after(async () => {
    for (const step of steps.reverse()) await step();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return dir;
}
async function run(t, dir, code) {
  const readToken = randomUUID();
  const { app, ctx } = createCommunity(dir, { setupCode: code });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.get(t).push(async () => {
    await new Promise((resolve) => server.close(resolve));
    ctx.db.close();
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  function account() {
    let cookie = '';
    return async (pathname, method = 'GET', body, status = 200, headers = {}) => {
      headers = { 'X-Ledger': 'community', cookie, ...headers };
      if (body && !(body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
      }
      const res = await fetch(url + '/api/' + pathname, { method, body, headers });
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      if (res.status !== status)
        assert.fail(
          `${method} ${pathname} ${res.status}, expected ${status}: ${(await res.text()).slice(0, 250)}`,
        );
      return res.headers.get('content-type')?.includes('application/json')
        ? res.json()
        : Buffer.from(await res.arrayBuffer());
    };
  }
  return { ctx, account, readToken };
}
const admin = { name: 'owner', password: randomUUID() };
test('本地模板校验、启停、切换版本、角色隔离与示例清理', async (t) => {
  const { account, readToken } = await run(t, sandbox(t)),
    a = account(),
    editor = account(),
    reader = account();
  const sample = (name) =>
    JSON.parse(fs.readFileSync(new URL('../examples/' + name + '.json', import.meta.url), 'utf8'));
  await a('setup', 'POST', admin);
  for (const [role, client] of [
    ['editor', editor],
    ['reader', reader],
  ]) {
    const data = { name: role, password: randomUUID(), role };
    await a('users', 'POST', data, 201);
    await client('login', 'POST', data);
    await client('templates', 'POST', sample('unit-month'), 403);
  }
  await account()('templates', 'GET', undefined, 401, { Authorization: 'Bearer ' + readToken });
  const input = sample('sales-payment');
  const reviewed = await a('templates/preview', 'POST', input);
  assert.equal(reviewed.checks, 3);
  await a('templates', 'POST', { ...sample('unit-month'), url: 'unused' }, 400);
  await a('templates', 'POST', { ...sample('purchase-originals'), check: 'other' }, 400);
  const one = await a('templates', 'POST', input, 201);
  assert.equal(one.active, false);
  await a('templates', 'POST', input, 409);
  const status = (id, action, code = 200) =>
    a('templates/' + id + '/status', 'POST', { action }, code);
  await editor('templates/' + one.rowId, 'GET', undefined, 404);
  await status(one.rowId, 'enable');
  assert.equal((await editor('templates/' + one.rowId)).examples, undefined);
  assert.equal((await reader('templates')).items.length, 0);
  const newer = await a('templates', 'POST', { ...input, version: '1.1.0' }, 201);
  await status(newer.rowId, 'enable');
  assert.deepEqual(
    (await editor('templates')).items.map((x) => x.version),
    ['1.1.0'],
  );
  await status(one.rowId, 'enable');
  await status(one.rowId, 'remove', 409);
  await status(newer.rowId, 'remove');
  assert.deepEqual(
    (await editor('templates')).items.map((x) => x.version),
    ['1.0.0'],
  );
  await status(one.rowId, 'disable');
  for (const name of ['unit-month', 'purchase-originals']) {
    const row = await a('templates', 'POST', sample(name), 201);
    await status(row.rowId, 'enable');
  }
  assert.equal((await reader('templates')).items.length, 2);
  const title = '本'.repeat(100);
  const long = await a('templates', 'POST', { ...input, id: 'local.payments', title }, 201);
  await status(long.rowId, 'enable');
  assert.equal((await editor('templates/' + long.rowId)).title, title);
});
const payment = { party: '演示单位甲', amountCents: 2310, method: 'cash', paidAt: '2026-03-16' };
const invoice = {
  party: payment.party,
  issueDate: payment.paidAt,
  invoiceNo: '000120',
  taxRateBp: 1300,
  amountInclTaxCents: 11300,
};
async function sampleSheet(headers, rows) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('交易汇总');
  sheet.addRow(headers);
  rows.forEach((row) => sheet.addRow(row));
  return new Blob([await book.xlsx.writeBuffer()]);
}
function sendSheet(a, path, file, fields = {}, status = 200, id = randomUUID()) {
  const data = new FormData();
  data.set('file', file, 'sample.xlsx');
  for (const [k, v] of Object.entries(fields))
    data.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  return a(path, 'POST', data, status, { 'Idempotency-Key': id });
}
const customHeader = ['到账日期', '实收金额（元）', '客户名称', '收款渠道', '摘要'];
const sampleRow = ['2026-12-31', '30000.00', '示例客户甲', '对公汇入', '上月预收'];
const route = 'v1/payments/import';
test('多级分类、标签和内置票种跨两侧查找，保护引用、只读权限和历史单据', async (t) => {
  const { account } = await run(t, sandbox(t)),
    a = account(),
    reader = account();
  await a('setup', 'POST', admin);
  const credentials = { name: '查看分类', role: 'reader', password: randomUUID() };
  await a('users', 'POST', credentials, 201);
  await reader('login', 'POST', credentials);
  const add = (name, parentId) => a('v1/categories', 'POST', { name, parentId }, 201);
  const root = await add('渠道'),
    leaf = await add('华南', root.id),
    other = await add('部门');
  await a('v1/categories', 'POST', { name: ' 华南 ', parentId: root.id }, 409);
  await a('v1/categories/' + root.id, 'PUT', { name: '渠道', parentId: leaf.id }, 400);
  await a('v1/categories/' + root.id, 'DELETE', undefined, 409);
  await reader('v1/categories', 'POST', { name: '禁止写入' }, 403);
  await a('v1/categories', 'POST', { name: '非法/路径' }, 400);
  const tag = await a('v1/tags', 'POST', { name: '复核' }, 201);
  await a('v1/invoices', 'POST', { ...invoice, tagIds: [99999] }, 400);
  const categoryId = leaf.id;
  for (const [dir, bill, cash, side] of [
    ['customers', 'invoices', 'payments', 'sales'],
    ['suppliers', 'purchase-invoices', 'purchase-payments', 'purchase'],
  ]) {
    const post = (k, p) => a('v1/' + k, 'POST', p, 201);
    const party = await post(dir, { name: payment.party, categoryId });
    await post(dir, { name: '空白档案' });
    const i = await post(bill, { ...invoice, categoryId, tagIds: [tag.id] });
    const p = await post(cash, { ...payment, categoryId });
    await post(cash, { ...payment, party: '空白档案' });
    await post(bill, { ...invoice, invoiceNo: '002', party: '空白档案' });
    for (const [k, body, row] of [
      [dir, { name: payment.party }, party],
      [bill, invoice, i],
      [cash, payment, p],
    ]) {
      const base = 'v1/' + k,
        filtered = await reader(base + '?categoryId=' + root.id);
      assert.equal(filtered.total, 1);
      assert.equal(filtered.items[0].categoryId, leaf.id);
      assert.equal((await a(base + '?categoryId=0')).total, 1);
      assert.equal(
        (await a(base + '/' + row.id, 'PUT', { ...body, note: '旧客户端编辑' })).categoryId,
        leaf.id,
      );
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await reader(base + '/sheet?categoryId=' + root.id));
      const sheet = book.worksheets[0];
      assert.equal(sheet.rowCount, 2);
      assert.ok(sheet.getRow(2).values.includes('渠道 / 华南'));
      if (k === dir) assert.deepEqual(filtered.totals, { invoiceCents: 11300, paidCents: 2310 });
      if (k === bill) assert.ok(sheet.getRow(2).values.includes('复核'));
    }
    assert.equal((await a('ledger?side=' + side + '&categoryId=' + root.id)).total, 1);
    assert.equal(
      (
        await a(
          'v1/' +
            bill +
            '?tagId=' +
            tag.id +
            '&invoiceTypeId=1&categoryId=' +
            root.id +
            '&original=missing',
        )
      ).total,
      1,
    );
    assert.equal((await a('v1/' + bill + '?invoiceTypeId=2')).total, 0);
    assert.equal(
      (await a('v1/' + cash + '?categoryId=' + root.id + '&method=cash&original=pending')).total,
      1,
    );
    const zip = await JSZip.loadAsync(
      await reader('v1/' + bill + '/originals?categoryId=' + root.id),
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await zip.file('原件清单.xlsx').async('nodebuffer'));
    assert.ok(book.worksheets[0].getRow(2).values.includes('渠道 / 华南'));
  }
  await a('v1/tags/' + tag.id, 'DELETE', undefined, 409);
  await a('v1/categories/' + leaf.id, 'DELETE', undefined, 409);
  const info = await reader('v1/catalog');
  assert.equal(info.types.length, 3);
  assert.deepEqual(info.tags[0].counts, { invoices: 1, 'purchase-invoices': 1 });
  assert.deepEqual(
    Object.values(info.categories.find((c) => c.id === root.id).counts),
    [1, 1, 1, 1, 1, 1],
  );
  await a('v1/categories/' + leaf.id, 'PUT', { name: '新分类', parentId: other.id });
  assert.equal((await a('v1/invoices?categoryId=' + root.id)).total, 0);
  assert.equal((await a('v1/purchase-payments?categoryId=' + other.id)).total, 1);
  await a('v1/categories/' + root.id, 'DELETE');
  assert.equal((await a('v1/invoices?categoryId=' + root.id)).total, 0);
});

test('批量归类锁定原分类，冲突整批回滚，重试不重复登记，清空不改变金额', async (t) => {
  const { account } = await run(t, sandbox(t)),
    a = account();
  await a('setup', 'POST', admin);
  const { id } = await a('v1/categories', 'POST', { name: '办公' }, 201);
  const first = await a('v1/payments', 'POST', payment, 201),
    second = await a('v1/payments', 'POST', { ...payment, categoryId: id }, 201);
  const records = [first, second].map((row) => ({ id: row.id, categoryId: null }));
  const body = { resource: 'payments', categoryId: id, records };
  await a('v1/classify', 'POST', body, 409);
  assert.equal((await a('v1/payments/' + first.id)).categoryId, null);
  records.pop();
  const headers = { 'Idempotency-Key': randomUUID() };
  await a('v1/classify', 'POST', body, 200, headers);
  await a('v1/classify', 'POST', body, 200, headers);
  await a('v1/categories/' + id, 'DELETE', undefined, 409);
  assert.equal((await a('v1/payments?categoryId=' + id)).total, 2);
  await a('v1/classify', 'POST', {
    ...body,
    categoryId: null,
    records: [first, second].map((row) => ({ id: row.id, categoryId: id })),
  });
  assert.equal((await a('v1/payments/' + second.id)).amountCents, payment.amountCents);
  await a('v1/categories/' + id, 'DELETE');
});
test('Excel 分类路径和标签预览与确认一致，缺失或变更时拒绝整批写入', async (t) => {
  const { account } = await run(t, sandbox(t)),
    a = account();
  await a('setup', 'POST', admin);
  const parent = await a('v1/categories', 'POST', { name: '运营' }, 201);
  const leaf = await a('v1/categories', 'POST', { name: '文具', parentId: parent.id }, 201);
  const tag = await a('v1/tags', 'POST', { name: '已复核' }, 201);
  const path = '运营/文具';
  for (const [kind, headers, values] of [
    ['customers', ['名称', '业务分类'], ['文具客户', path]],
    [
      'invoices',
      ['往来单位', '开票日期', '发票号码', '价税合计', '税率', '发票标签', '业务分类'],
      ['文具客户', '2026-03-01', '001', '113', '13', '已复核', path],
    ],
    ['payments', [...customHeader, '业务分类'], [...sampleRow, path]],
  ]) {
    const url = 'v1/' + kind + '/import',
      file = await sampleSheet(headers, [values]);
    const preview = await sendSheet(a, url + '/preview', file);
    assert.deepEqual(preview.issues, []);
    assert.equal(preview.rows[0].categoryId, leaf.id);
    if (kind === 'invoices') assert.deepEqual(preview.rows[0].tagIds, [tag.id]);
    await sendSheet(a, url, file, { previewId: preview.previewId }, 201);
    assert.equal((await a('v1/' + kind + '?categoryId=' + parent.id)).total, 1);
  }
  const file = await sampleSheet(['名称', '业务分类'], [['待确认单位', path]]);
  const p = await sendSheet(a, 'v1/suppliers/import/preview', file);
  await a('v1/categories/' + leaf.id, 'PUT', { name: '另一个名称', parentId: parent.id });
  await sendSheet(a, 'v1/suppliers/import', file, { previewId: p.previewId }, 409);
  assert.equal((await a('v1/suppliers')).total, 0);
  assert.equal((await sendSheet(a, 'v1/suppliers/import/preview', file)).issues[0].line, 2);
});
test('可识别带命名空间的单页、ISO 日期与不同来源的工作表，仍拒绝公式、隐藏行和多页', async (t) => {
  const a = (await run(t, sandbox(t))).account();
  await a('setup', 'POST', admin);
  async function source(mode) {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('模拟到账');
    if (mode === 'multi') book.addWorksheet('另一张表');
    sheet.addRow(customHeader);
    const row = sheet.addRow([123, ...sampleRow.slice(1)]);
    row.hidden = mode === 'hidden';
    if (mode === 'formula') row.getCell(2).value = { formula: '2+2', result: 4 };
    const zip = await JSZip.loadAsync(await book.xlsx.writeBuffer());
    for (const part of ['workbook', 'worksheets/sheet1', 'styles', 'sharedStrings']) {
      const file = 'xl/' + part + '.xml';
      let xml = await zip.file(file).async('string');
      if (part === 'worksheets/sheet1')
        xml = xml.replace(
          '<c r="A2"><v>123</v></c>',
          '<c r="A2" t="d"><v>2026-07-30T00:00:00.000+08:00</v></c>',
        );
      if (mode !== 'default')
        xml = xml
          .replace('xmlns="', 'xmlns:doc="')
          .replace(/<(\/?)([a-zA-Z]\w*)(?=[\s/>])/g, '<$1doc:$2');
      zip.file(file, xml);
    }
    return new Blob([await zip.generateAsync({ type: 'nodebuffer' })]);
  }
  for (const mode of ['default', 'qualified']) {
    const preview = await sendSheet(a, route + '/preview', await source(mode));
    assert.equal(preview.rows[0].paidAt, '2026-07-30');
    assert.equal(preview.amountCents, 3000000);
  }
  for (const mode of ['hidden', 'formula', 'multi'])
    await sendSheet(a, route + '/preview', await source(mode), {}, 400);
  assert.equal((await a('v1/payments')).total, 0);
});
test('导入前要求展开隐藏流水，缺少文件时明确提示', async (t) => {
  const a = (await run(t, sandbox(t))).account();
  await a('setup', 'POST', admin);
  await a(route, 'POST', null, 400);
  const book = new ExcelJS.Workbook(),
    ws = book.addWorksheet('流水');
  ws.addRow(customHeader);
  ws.addRow(sampleRow).hidden = true;
  const failure = await sendSheet(
    a,
    route + '/preview',
    new Blob([await book.xlsx.writeBuffer()]),
    {},
    400,
  );
  assert.match(failure.error, /第 2 行已隐藏/);
  assert.equal((await a('v1/payments')).total, 0);
});
test('收付款预览不写账，空行后准确定位，跨账本复用模板，同一回执重放一次', async (t) => {
  const { account, ctx } = await run(t, sandbox(t));
  const a = account();
  await a('setup', 'POST', admin);
  const file = await sampleSheet(customHeader, [
    [],
    sampleRow,
    ['2027/01/03', '70,000.05', sampleRow[2], '现金收款', ''],
  ]);
  const preview = await sendSheet(a, route + '/preview', file);
  assert.deepEqual(preview.issues, []);
  assert.deepEqual(preview.warnings, []);
  assert.deepEqual(preview.newParties, [sampleRow[2]]);
  assert.equal(preview.amountCents, 10000005);
  assert.equal(preview.rows[0].line, 3);
  assert.equal(preview.rows[1].paidAt, '2027-01-03');
  assert.ok(!JSON.stringify(preview.rule).includes(sampleRow[2]));
  assert.equal((await a('v1/customers')).total, 0);
  const fields = { previewId: preview.previewId };
  const key = randomUUID();
  const first = await sendSheet(a, route, file, fields, 201, key);
  assert.deepEqual(await sendSheet(a, route, file, fields, 201, key), first);
  assert.equal(first.count, 2);
  assert.equal(first.amountCents, 10000005);
  assert.equal((await a('v1/payments')).total, 2);
  const source = (await a('v1/payments/' + first.records[0].id)).importSource;
  assert.equal(source.batchId, first.batchId);
  assert.equal(source.line, 3);
  assert.equal(source.sheet, '交易汇总');
  assert.equal(source.ruleVersion, preview.rule.version);
  assert.equal(ctx.db.prepare('SELECT count(*) AS n FROM payment_imports').get().n, 1);
  const other = (await run(t, sandbox(t))).account();
  await other('setup', 'POST', admin);
  await sendSheet(other, route, file, fields, 409);
  const rule = preview.rule;
  const remapped = await sampleSheet([...customHeader].reverse(), [[...sampleRow].reverse()]);
  const p = await sendSheet(other, route + '/preview', remapped, { rule });
  assert.equal(p.amountCents, 3000000);
  await sendSheet(other, route, remapped, { rule, previewId: p.previewId }, 201);
  assert.equal((await other('v1/payments')).total, 1);
});
test('修改文件、规则、操作人或相关台账必须重查，重复提示需确认，批次失败整体回滚', async (t) => {
  const { account, ctx } = await run(t, sandbox(t));
  const a = account();
  await a('setup', 'POST', admin);
  const editor = { name: 'editor', password: randomUUID(), role: 'editor' };
  const reader = { name: 'reader', password: randomUUID(), role: 'reader' };
  await a('users', 'POST', editor, 201);
  await a('users', 'POST', reader, 201);
  const b = account(),
    c = account();
  await b('login', 'POST', editor);
  await c('login', 'POST', reader);
  const file = await sampleSheet(customHeader, [sampleRow, sampleRow]);
  await sendSheet(c, route + '/preview', file, {}, 403);
  const p = await sendSheet(a, route + '/preview', file);
  assert.equal(p.warnings.length, 1);
  const fields = { previewId: p.previewId, acceptWarnings: '1' };
  await sendSheet(a, route, file, { previewId: p.previewId }, 409);
  await sendSheet(b, route, file, fields, 409);
  await sendSheet(a, route, file, { ...fields, rule: p.rule }, 409);
  await sendSheet(a, route, await sampleSheet(customHeader, [sampleRow]), fields, 409);
  await sendSheet(a, route, file, { rule: p.rule }, 400);
  assert.equal((await a('v1/payments')).total, 0);
  await a(
    'v1/payments',
    'POST',
    { party: sampleRow[2], paidAt: sampleRow[0], amountCents: 3000000, method: 'cash' },
    201,
  );
  await sendSheet(a, route, file, fields, 409);
  const again = await sendSheet(a, route + '/preview', file);
  assert.equal(again.warnings.length, 2);
  assert.ok(again.warnings.some((w) => w.message.includes('台账')));
  const checked = { previewId: again.previewId, acceptWarnings: '1' };
  ctx.db.exec(`CREATE TRIGGER interrupt_write BEFORE INSERT ON payment_origins WHEN NEW.line=3
    BEGIN SELECT RAISE(ABORT,'test'); END`);
  await sendSheet(a, route, file, checked, 500);
  ctx.db.exec('DROP TRIGGER interrupt_write');
  assert.equal((await a('v1/payments')).total, 1);
  for (const table of ['payment_imports', 'payment_origins'])
    assert.equal(ctx.db.prepare('SELECT count(*) AS n FROM ' + table).get().n, 0);
  await sendSheet(a, route, file, checked, 201);
  assert.equal((await a('v1/payments')).total, 3);
});
test('付款方向、表头歧义、规则越界、公式及来源权限', async (t) => {
  const { account, readToken } = await run(t, sandbox(t));
  const a = account();
  await a('setup', 'POST', admin);
  const path = 'v1/purchase-payments/import';
  const source = await sampleSheet(
    ['供应商', '付款渠道', '发生日期', '支出'],
    [['示例单位', '现金付款', '20270101', '5.31']],
  );
  const preview = await sendSheet(a, path + '/preview', source);
  assert.equal(preview.amountCents, 531);
  assert.ok((await sendSheet(a, route + '/preview', source)).issues.length);
  for (const rule of [
    preview.rule,
    { ...preview.rule, target: 'payments', script: 'invalid' },
    null,
  ])
    await sendSheet(a, route + '/preview', source, { rule }, 400);
  const result = await sendSheet(a, path, source, { previewId: preview.previewId }, 201);
  const detail = 'v1/purchase-payments/' + result.records[0].id;
  assert.ok((await a(detail)).importSource);
  await account()(detail, 'GET', null, 401, { Authorization: 'Bearer ' + readToken });
  const duplicate = await sampleSheet([...customHeader, customHeader[1]], [[...sampleRow, 40000]]);
  const blocked = await sendSheet(a, route + '/preview', duplicate);
  assert.equal(blocked.previewId, null);
  assert.ok(blocked.issues.some((i) => i.code === 'AMBIGUOUS_HEADER'));
  const invalid = await sampleSheet(customHeader, [
    sampleRow,
    [],
    [sampleRow[0], '1.111', '示例单位', '未知', ''],
  ]);
  const partial = await sendSheet(a, route + '/preview', invalid);
  assert.equal(partial.previewId, null);
  assert.deepEqual(
    partial.issues.map((i) => i.line),
    [4, 4],
  );
  const formula = await sampleSheet(customHeader, [
    [sampleRow[0], { formula: '1+1', result: 2 }, '示例单位', '对公汇入', ''],
  ]);
  await sendSheet(a, route + '/preview', formula, {}, 400);
  assert.equal((await a('v1/payments')).total, 0);
  const old = await sampleSheet(
    ['往来单位', '日期', '金额（元）', '方式', '备注'],
    [['演示客户', '2027-01-03', '12.50', '现金', '']],
  );
  await sendSheet(a, route, old, {}, 201);
  assert.equal((await a('v1/payments')).totals.amountCents, 1250);
});
test('单笔登记回执保留首次累计数据，红票与收付款方向互不影响', async (t) => {
  const a = (await run(t, sandbox(t))).account();
  await a('setup', 'POST', admin);
  for (const prefix of ['v1/', 'v1/purchase-']) {
    const key = { 'Idempotency-Key': randomUUID() };
    const bill = await a(prefix + 'invoices', 'POST', invoice, 201, key);
    assert.deepEqual(bill.receipt, {
      party: payment.party,
      beforePaidCents: 0,
      beforeInvoiceCents: 0,
      invoiceCents: 11300,
      paidCents: 0,
    });
    const pay = await a(prefix + 'payments', 'POST', payment, 201);
    assert.equal(pay.receipt.beforePaidCents, 0);
    assert.equal(pay.receipt.paidCents, 2310);
    const red = await a(
      prefix + 'invoices',
      'POST',
      { ...invoice, invoiceStatus: 'red', invoiceNo: '000121', amountInclTaxCents: 1000 },
      201,
    );
    assert.equal(red.receipt.beforeInvoiceCents, 11300);
    assert.equal(red.receipt.invoiceCents, 10300);
    assert.deepEqual(
      (await a(prefix + 'invoices', 'POST', invoice, 201, key)).receipt,
      bill.receipt,
    );
  }
});
test('管理员初始化、只读权限、成员停用和接口凭据', async (t) => {
  const { account, readToken } = await run(t, sandbox(t), 'demo');
  const a = account(),
    b = account();
  assert.equal((await a('health')).edition, 'community');
  await b('v1/invoices', 'GET', null, 401);
  await a('setup', 'POST', admin, 403);
  await a('setup', 'POST', { ...admin, code: 'demo' }, 200);
  await b('setup', 'POST', { ...admin, code: 'demo' }, 409);
  await a('v1/payments', 'POST', payment, 403, { 'X-Ledger': '' });
  await b('v1/payments', 'GET', null, 401, { Authorization: 'Bearer ' + readToken });
  await b('v1/payments', 'POST', payment, 401, { Authorization: 'Bearer ' + readToken });
  const user = { name: 'audit', password: randomUUID(), role: 'reader' };
  await a('users', 'POST', user, 201);
  await b('login', 'POST', user);
  await b('v1/payments', 'POST', payment, 403);
  await b('backup', 'GET', null, 403);
  await b('users', 'GET', null, 403);
  await b('v1/invoices');
  await a('users/2', 'PATCH', { enabled: false }, 204);
  await b('v1/invoices', 'GET', null, 401);
  await a('logout', 'POST', null, 204);
  await a('v1/invoices', 'GET', null, 401);
});
test('双向发票、流水、重试与往来单位共享同一业务规则', async (t) => {
  const { account } = await run(t, sandbox(t));
  const a = account();
  await a('setup', 'POST', admin);
  for (const side of ['', 'purchase-']) {
    const key = { 'Idempotency-Key': randomUUID() };
    const path = 'v1/' + side + 'payments';
    const paid = await a(path, 'POST', payment, 201, key);
    assert.equal((await a(path, 'POST', payment, 201, key)).id, paid.id);
    await a(path, 'POST', { ...payment, amountCents: 1 }, 409, key);
    assert.equal((await a(path)).total, 1);
    await a(path, 'POST', { ...payment, paidAt: '2026-02-30' }, 400);
    await a(path, 'PUT', { ...payment }, 404);
    const other = await a(path + '/' + paid.id, 'PUT', { ...payment, party: '演示单位乙' });
    assert.equal(other.customerName ?? other.supplierName, '演示单位乙');
    const doc = 'v1/' + side + 'invoices';
    const bill = await a(doc, 'POST', invoice, 201);
    assert.equal(bill.taxCents, 1300);
    await a(doc, 'POST', invoice, 409);
    await a(doc, 'POST', { ...invoice, attachmentIds: [4] }, 400);
    const updated = await a(doc + '/' + bill.id, 'PUT', { ...invoice, invoiceStatus: 'red' });
    assert.equal(updated.amountInclTaxCents, -11300);
    const party = side ? 'suppliers' : 'customers';
    const parties = await a('v1/' + party + '?keyword=' + encodeURIComponent('单位甲'));
    assert.equal(parties.items[0].invoiceCents, -11300);
    await a('v1/' + party + '/' + parties.items[0].id, 'DELETE', null, 409);
    await a(doc + '/' + bill.id, 'DELETE', null, 204);
    assert.equal((await a(doc)).totals.amountCents, 0);
    await a(path + '/' + paid.id, 'DELETE', null, 204);
    assert.equal((await a(path)).total, 0);
  }
});
test('原件绑定、下载、重试、独立备份与恢复', async (t) => {
  const dir = sandbox(t);
  const { account } = await run(t, path.join(dir, 'source'));
  const a = account();
  await a('setup', 'POST', admin);
  const bytes = Buffer.from('%PDF-1.4\nexample');
  const payload = new FormData();
  payload.set('file', new Blob([bytes]), '测试原件.pdf');
  payload.set('payload', JSON.stringify(invoice));
  const headers = { 'Idempotency-Key': randomUUID() };
  const item = await a('v1/purchase-invoices', 'POST', payload, 201, headers);
  await a('v1/purchase-invoices', 'POST', payload, 201, headers);
  assert.equal(item.attachments.length, 1);
  assert.equal(item.attachments[0].originalName, '测试原件.pdf');
  assert.deepEqual(await a('files/1'), bytes);
  await account()('files/1', 'GET', null, 401);
  const backup = await a('backup');
  const target = path.join(dir, 'restored');
  await restore(backup, target);
  await assert.rejects(restore(backup, target), /拒绝覆盖/);
  const b = (await run(t, target)).account();
  await b('login', 'POST', admin);
  assert.deepEqual(await b('files/1'), bytes);
  assert.equal((await b('v1/purchase-invoices')).total, 1);
  assert.equal((await b('v1/invoices')).total, 0);
});
test('导入失败整批撤回，导出保留发票号码和金额', async (t) => {
  const a = (await run(t, sandbox(t))).account();
  await a('setup', 'POST', admin);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await a('v1/invoices/sheet?template=1'));
  const sheet = book.worksheets[0];
  sheet.addRow(['示例客户', '2026-01-01', '000123', '', 1.05, 13, '普通发票', '正常', '']);
  sheet.addRow(['示例客户', '2026-02-01', '000123', '', 2.05, 13, '普通发票', '正常', '']);
  const data = new FormData();
  const upload = async (status) => {
    data.set('file', new Blob([await book.xlsx.writeBuffer()]), 'test.xlsx');
    return a('v1/invoices/import', 'POST', data, status, { 'Idempotency-Key': 'example-batch' });
  };
  await upload(409);
  assert.equal((await a('v1/invoices')).total, 0);
  sheet.getCell('C3').value = '000124';
  await upload(201);
  await upload(201);
  assert.equal((await a('v1/invoices')).totals.amountCents, 310);
  const out = new ExcelJS.Workbook();
  await out.xlsx.load(await a('v1/invoices/sheet'));
  assert.equal(out.worksheets[0].getCell('C2').value, '000124');
});
test('从 0.2.0 升级保留原有分类关系，旧流水可归类并可用完整备份恢复', async (t) => {
  const root = sandbox(t),
    dir = path.join(root, 'before');
  fs.mkdirSync(dir);
  const old = new DatabaseSync(path.join(dir, DB_NAME));
  for (const sql of migrations.slice(0, 4)) old.exec(sql);
  old.exec(`PRAGMA application_id=${APPLICATION}; PRAGMA user_version=4;
    INSERT INTO categories(id,name) VALUES(1,'原有分类');
    INSERT INTO suppliers(id,name,category_id,created_at,updated_at) VALUES(1,'旧单位',1,'2026','2026');
    INSERT INTO purchase_payments(supplier_id,supplier_name,amount_cents,method,kind,paid_at,created_at)
      VALUES(1,'旧单位',9135,'cash','payment','2026-12-20','2026');`);
  old.close();
  const { ctx, account } = await run(t, dir);
  assert.equal(ctx.db.prepare('PRAGMA user_version').get().user_version, migrations.length);
  const snapshot = fs
    .readdirSync(path.join(dir, 'backups'))
    .find((f) => f.startsWith('before-v5-'));
  assert.ok(snapshot);
  const before = new DatabaseSync(path.join(dir, 'backups', snapshot), { readOnly: true });
  assert.equal(before.prepare('PRAGMA user_version').get().user_version, 4);
  before.close();
  const a = account();
  await a('setup', 'POST', admin);
  assert.equal((await a('v1/suppliers?categoryId=1')).total, 1);
  assert.equal((await a('v1/purchase-payments?categoryId=0')).items[0].amountCents, 9135);
  await a('v1/classify', 'POST', {
    resource: 'purchase-payments',
    categoryId: 1,
    records: [{ id: 1, categoryId: null }],
  });
  const destination = path.join(root, 'restored');
  const backup = await a('backup');
  const rename = fs.renameSync;
  let locked = true;
  const collision = path.join(root, 'collision');
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === collision) {
      fs.mkdirSync(collision);
      fs.writeFileSync(path.join(collision, 'keep.txt'), 'keep');
      throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    }
    if (to === destination && locked) {
      locked = false;
      throw Object.assign(new Error('locked'), { code: 'EPERM' });
    }
    return rename(from, to);
  });
  await assert.rejects(restore(backup, collision), /拒绝覆盖/);
  assert.equal(fs.readFileSync(path.join(collision, 'keep.txt'), 'utf8'), 'keep');
  await restore(backup, destination);
  assert.equal(locked, false);
  const b = (await run(t, destination)).account();
  await b('login', 'POST', admin);
  const row = (await b('v1/purchase-payments?categoryId=1')).items[0];
  assert.equal(row.amountCents, 9135);
  assert.equal(row.categoryName, '原有分类');
});
test('升级前自动快照、保留旧记录并拒绝不兼容的目录', async (t) => {
  const dir = sandbox(t),
    old = path.join(dir, 'old');
  fs.mkdirSync(old);
  const db = new DatabaseSync(path.join(old, DB_NAME));
  db.exec(migrations[0]);
  db.exec(
    `PRAGMA application_id=${APPLICATION};PRAGMA user_version=1; INSERT INTO customers(name,created_at,updated_at) VALUES('模拟客户','2026','2026')`,
  );
  db.close();
  const { ctx } = await run(t, old);
  assert.equal(ctx.db.prepare('SELECT name FROM customers').get().name, '模拟客户');
  assert.equal(ctx.db.prepare('PRAGMA user_version').get().user_version, migrations.length);
  assert.equal(fs.readdirSync(ctx.backupsDir).length, 1);
  const foreign = path.join(dir, 'foreign');
  fs.mkdirSync(foreign);
  fs.writeFileSync(path.join(foreign, 'app.db'), 'unchanged');
  assert.throws(() => createCommunity(foreign));
  assert.deepEqual(fs.readdirSync(foreign), ['app.db']);
  const newer = path.join(dir, 'newer');
  fs.mkdirSync(newer);
  const future = new DatabaseSync(path.join(newer, DB_NAME));
  future.exec(`PRAGMA application_id=${APPLICATION};PRAGMA user_version=99999`);
  future.close();
  assert.throws(() => createCommunity(newer), /不支持/);
});

test('销项与进项可调列预览，红票净额、税率格式和票号正确，确认重放不重复写入', async (t) => {
  const { account } = await run(t, sandbox(t));
  const a = account();
  await a('setup', 'POST', admin);
  for (const purchase of [false, true]) {
    const route = 'v1/' + (purchase ? 'purchase-' : '') + 'invoices/import';
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('清单');
    const name = purchase ? '示例供方' : '示例购方';
    sheet.addRow([
      '票号',
      '含税金额',
      purchase ? '销售方名称' : '购买方名称',
      '税率',
      '开票日期',
      '状态',
      '批注',
    ]);
    sheet.addRow(['00009201', '1,130.02', name, 0.13, '2026/12/1', '正常', '仅供查看']);
    sheet.getCell('D2').numFmt = '0%';
    sheet.addRow([]);
    sheet.addRow(['00009202', -30.01, name, '13%', '2026-12-02', '红票', '']);
    const file = new Blob([await book.xlsx.writeBuffer()]);
    const p = await sendSheet(a, route + '/preview', file);
    assert.deepEqual(p.issues, []);
    assert.deepEqual(p.ignored, ['批注']);
    assert.deepEqual(p.newParties, [name]);
    assert.equal(p.amountCents, 110001);
    assert.deepEqual(
      p.rows.map((r) => [r.line, r.taxRateBp]),
      [
        [2, 1300],
        [4, 1300],
      ],
    );
    assert.equal((await a(route.replace('/import', ''))).total, 0);
    const key = randomUUID(),
      fields = { previewId: p.previewId };
    const result = await sendSheet(a, route, file, fields, 201, key);
    assert.deepEqual(await sendSheet(a, route, file, fields, 201, key), result);
    assert.equal(result.records[1].amountCents, -3001);
    const saved = await a(route.replace('/import', ''));
    assert.equal(saved.totals.amountCents, 110001);
    assert.equal(saved.items[1].invoiceNo, '00009201');
    const again = await sendSheet(a, route + '/preview', file);
    assert.deepEqual(
      again.issues.map((i) => i.line),
      [2, 4],
    );
    assert.equal(again.previewId, null);
  }
});
test('档案导入允许调整表头，阻止同名、数字税号、重复选列、预览换表和越权', async (t) => {
  const { account } = await run(t, sandbox(t)),
    a = account(),
    other = account();
  await a('setup', 'POST', admin);
  const user = { name: 'readonly', role: 'reader', password: randomUUID() };
  await a('users', 'POST', user, 201);
  await other('login', 'POST', user);
  for (const resource of ['customers', 'suppliers']) {
    const route = 'v1/' + resource + '/import',
      preview = route + '/preview';
    const names = ['抬头', '税号', '电话', '联系方式', '备注'];
    const data = ['资料样本', '0012', '0003', '联系人甲', '按月'];
    const file = await sampleSheet(names, [data]);
    await sendSheet(other, preview, file, {}, 403);
    assert.equal((await sendSheet(a, preview, file)).previewId, null);
    assert.equal((await sendSheet(a, preview, file, { mapping: [0, 1, 2, 2, 4] })).previewId, null);
    const mapping = [0, 1, 3, 2, 4];
    const p = await sendSheet(a, preview, file, { mapping });
    assert.equal(p.rows[0].phone, '0003');
    assert.equal(p.rows[0].taxNo, '0012');
    assert.equal((await a('v1/' + resource)).total, 0);
    const fields = { mapping, previewId: p.previewId };
    const changed = await sampleSheet(names, [['其他单位', ...data.slice(1)]]);
    await sendSheet(a, route, changed, fields, 409);
    await sendSheet(a, route, file, { ...fields, mapping: [0, 1, 2, 3, 4] }, 409);
    const same = await sampleSheet(names, [data, [], data]);
    const blocked = await sendSheet(a, preview, same, { mapping });
    assert.match(blocked.issues[0].message, /第 2 行重复/);
    const bad = await sampleSheet(names, [[data[0], 123]]);
    assert.match((await sendSheet(a, preview, bad, { mapping })).issues[0].message, /税号/);
    await sendSheet(a, route, file, fields, 201);
    assert.equal((await a('v1/' + resource)).total, 1);
    assert.equal((await sendSheet(a, preview, file, { mapping })).previewId, null);
  }
});
test('预览逐行报告无效日期、金额、数字票号、重复与过期状态', async (t) => {
  const { account } = await run(t, sandbox(t)),
    a = account();
  await a('setup', 'POST', admin);
  const headers = ['往来单位', '发票号码', '价税合计', '税率', '开票日期'];
  const r = ['虚拟买方', '00102', '100.50', 13, '2026-02-18'];
  const file = await sampleSheet(headers, [
    r,
    [],
    [...r.slice(0, 4), '2026-02-30'],
    [r[0], 123, ...r.slice(2)],
    [r[0], r[1], '1.001', 13, r[4]],
    r,
  ]);
  const url = 'v1/invoices/import';
  const p = await sendSheet(a, url + '/preview', file);
  assert.equal(p.previewId, null);
  assert.deepEqual(
    p.issues.map((i) => i.line),
    [4, 5, 6, 7],
  );
  const valid = await sampleSheet(headers, [r]);
  const ok = await sendSheet(a, url + '/preview', valid);
  await a('v1/customers', 'POST', { name: r[0] }, 201);
  await sendSheet(a, url, valid, { previewId: ok.previewId }, 409);
  assert.equal((await a('v1/invoices')).total, 0);
  const again = await sendSheet(a, url + '/preview', valid);
  await sendSheet(a, url, valid, { previewId: '1.' + again.previewId.split('.')[1] }, 409);
  assert.equal((await a('v1/invoices')).total, 0);
});
test('概览和对账单按方向统计，跨年结转、红票、作废、导出和读权限一致', async (t) => {
  const { account, readToken } = await run(t, sandbox(t));
  const a = account(),
    other = account(),
    anon = account();
  await a('setup', 'POST', admin);
  const user = { name: 'read', role: 'reader', password: randomUUID() };
  await a('users', 'POST', user, 201);
  await other('login', 'POST', user);
  await anon('overview', 'GET', null, 401);
  await anon('statement?side=sales&partyId=1', 'GET', null, 401, {
    Authorization: 'Bearer ' + readToken,
  });
  for (const side of ['sales', 'purchase']) {
    const prefix = side === 'sales' ? 'v1/' : 'v1/purchase-';
    assert.equal((await a('overview?side=' + side)).empty, true);
    const paid = side === 'sales' ? 2400 : 1300;
    await a(
      prefix + 'payments',
      'POST',
      { ...payment, amountCents: paid, paidAt: '2026-12-30' },
      201,
    );
    const row = await a(prefix + 'invoices', 'POST', { ...invoice, issueDate: '2027-01-01' }, 201);
    await a(
      prefix + 'invoices',
      'POST',
      {
        ...invoice,
        invoiceNo: '000131',
        issueDate: '2027-01-02',
        invoiceStatus: 'red',
        amountInclTaxCents: 1300,
      },
      201,
    );
    const cancelled = await a(
      prefix + 'invoices',
      'POST',
      { ...invoice, invoiceNo: '000132', issueDate: '2027-01-03' },
      201,
    );
    await a(prefix + 'invoices/' + cancelled.id, 'DELETE', null, 204);
    await a(prefix + 'payments', 'POST', { ...payment, paidAt: '2027-01-02' }, 201);
    await a(prefix + 'payments', 'POST', { ...payment, paidAt: '2027-02-01' }, 201);
    const overview = await other('overview?month=2027-01&side=' + side);
    assert.equal(overview.months[0].month, '2026-08');
    assert.deepEqual(overview.months.slice(-2), [
      { month: '2026-12', billed: 0, paid },
      { month: '2027-01', billed: 10000, paid: 2310 },
    ]);
    assert.equal(overview.totals.invoiceCents, 10000);
    const query =
      '?side=' +
      side +
      '&partyId=' +
      (row.customerId ?? row.supplierId) +
      '&from=2027-01-01&to=2027-01-31';
    const data = await other('statement' + query);
    assert.equal(data.opening, -paid);
    assert.deepEqual(
      data.rows.map((x) => x.balance),
      [11300 - paid, 10000 - paid, 7690 - paid],
    );
    assert.equal(data.balance, 7690 - paid);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await other('statement/sheet' + query));
    assert.equal(book.worksheets[0].getCell('C5').value, invoice.invoiceNo);
    assert.equal(book.worksheets[0].getCell('F8').value, data.balance / 100);
    await a('statement' + query.replace('01-31', '01-00'), 'GET', null, 400);
    await a('statement' + query.replace('2027-01-31', '2026-12-31'), 'GET', null, 400);
  }
});

test('演示数据具有六个月进销记录，初始化与其他账本隔离', async (t) => {
  const { ctx, account } = await run(t, sandbox(t), 'temporary-code');
  const user = account();
  populate(ctx);
  await user('overview', 'GET', null, 401);
  await user('setup', 'POST', { ...admin, code: 'temporary-code' });
  for (const side of ['sales', 'purchase']) {
    const result = await user('overview?side=' + side);
    assert.equal(result.months.filter((m) => m.billed && m.paid).length, 6);
    assert.equal(result.totals.invoiceCount, 3);
    assert.equal(result.totals.paymentCount, 3);
  }
  const separate = (await run(t, sandbox(t))).account();
  await separate('setup', 'POST', admin);
  assert.equal((await separate('overview')).empty, true);
});

test('客户与供应商同名同编号时台账分开，红票、作废、筛选、分页、反向差和导出分别核算', async (t) => {
  const { account, readToken } = await run(t, sandbox(t));
  const a = account();
  await a('setup', 'POST', admin);
  await account()('ledger?side=sales', 'GET', null, 401, { Authorization: 'Bearer ' + readToken });
  await a('ledger', 'GET', null, 400);
  await a('ledger?side=sales&from=2026-07-01&to=2026-06-30', 'GET', null, 400);
  const party = '示例单位甲';
  const customer = await a('v1/customers', 'POST', { name: party, contact: '甲联系人' }, 201);
  const supplier = await a('v1/suppliers', 'POST', { name: party }, 201);
  assert.equal(customer.id, supplier.id);
  const headers = { 'X-Party-Id': String(customer.id) };
  const bill = await a('v1/invoices', 'POST', { ...invoice, party }, 201, headers);
  await a(
    'v1/invoices',
    'POST',
    { ...invoice, party, invoiceNo: '00222', amountInclTaxCents: 1300, invoiceStatus: 'red' },
    201,
    headers,
  );
  const cancelled = await a(
    'v1/invoices',
    'POST',
    { ...invoice, party, invoiceNo: '00223' },
    201,
    headers,
  );
  await a('v1/invoices/' + cancelled.id, 'DELETE', null, 204);
  await a('v1/payments', 'POST', { ...payment, party }, 201, headers);
  await a('v1/payments', 'POST', { ...payment, party: '示例单位乙', amountCents: 10200 }, 201);
  await a('v1/purchase-payments', 'POST', { ...payment, party, amountCents: 535 }, 201, headers);
  await a('v1/customers', 'POST', { name: '暂无记录' }, 201);
  const scoped = await a(
    'v1/payments?customerId=' + customer.id + '&keyword=' + encodeURIComponent('示例'),
  );
  assert.equal(scoped.total, 1);
  assert.equal(scoped.items[0].customerName, party);
  const unitFilter = '?supplierId=' + supplier.id + '&keyword=' + encodeURIComponent('示例');
  assert.equal((await a('v1/purchase-payments' + unitFilter)).total, 1);
  assert.equal((await a('v1/purchase-invoices' + unitFilter)).total, 0);
  assert.equal((await a('v1/invoices?customerId=' + customer.id + '&keyword=00222')).total, 1);
  await a('v1/invoices?customerId=0', 'GET', undefined, 400);
  const ledger = await a('ledger?side=sales&sort=gap&pageSize=1');
  assert.equal(ledger.total, 3);
  assert.equal(ledger.items.length, 1);
  assert.equal(ledger.items[0].gapCents, -10200);
  assert.deepEqual(ledger.counts, { all: 3, moreBills: 1, morePayments: 1, even: 0, empty: 1 });
  assert.deepEqual(ledger.totals, {
    invoiceCents: 10000,
    paidCents: 12510,
    positiveCents: 7690,
    negativeCents: 10200,
    invoiceCount: 2,
    paymentCount: 2,
  });
  const filtered = await a('ledger?side=sales&keyword=' + encodeURIComponent('甲联系人'));
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].name, party);
  assert.equal(filtered.totals.negativeCents, 0);
  assert.equal((await a('ledger?side=sales&from=2026-03-17')).counts.empty, 3);
  assert.equal((await a('ledger?side=sales&gap=morePayments')).totals.paidCents, 10200);
  const purchase = await a('ledger?side=purchase');
  assert.equal(purchase.total, 1);
  assert.equal(purchase.items[0].gapCents, -535);
  const detail = await a('statement?side=sales&partyId=' + customer.id);
  assert.equal(detail.rows[0].kind, 'invoice');
  assert.equal(detail.rows[0].id, bill.id);
  assert.equal(detail.balance, 7690);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await a('ledger/sheet?side=sales&pageSize=1&sort=gap'));
  const sheet = book.getWorksheet('客户台账');
  assert.equal(sheet.getCell('H3').value, -102);
  assert.equal(sheet.getCell('H4').value, 76.9);
  assert.equal(sheet.getCell('A5').value, '暂无记录');
  assert.equal(sheet.getCell('E6').value, 100);
});
test('台账登记拒绝错误编号及改名后的旧表单，禁止只读成员写入', async (t) => {
  const { account } = await run(t, sandbox(t));
  const a = account(),
    reader = account(),
    login = { name: '报表', password: randomUUID() };
  await a('setup', 'POST', admin);
  await a('users', 'POST', { ...login, role: 'reader' }, 201);
  await reader('login', 'POST', login);
  const unit = await a('v1/customers', 'POST', { name: payment.party }, 201);
  const headers = { 'X-Party-Id': String(unit.id) };
  await reader('v1/payments', 'POST', payment, 403, headers);
  await a('v1/payments', 'POST', payment, 409, { 'X-Party-Id': String(unit.id + 1) });
  await a('v1/customers/' + unit.id, 'PUT', { name: '更名示例' });
  await a('v1/payments', 'POST', payment, 409, headers);
  const ledger = await reader('ledger?side=sales');
  assert.equal(ledger.total, 1);
  assert.equal(ledger.items[0].name, '更名示例');
  assert.equal(ledger.counts.empty, 1);
});
