import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { save } from '../dist/server/src/records.js';
import { createCommunity } from '../dist/server/src/app.js';

async function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-report-'));
  const readToken = randomUUID();
  const { app, ctx } = createCommunity(dir);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    ctx.db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  function account() {
    let cookie = '';
    return async (
      url,
      body,
      expected = body ? 201 : 200,
      method = body ? 'POST' : 'GET',
      headers = {},
    ) => {
      const form = body instanceof FormData;
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${url}`, {
        method,
        headers: {
          'X-Ledger': 'community',
          cookie,
          ...(!form && body ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        body: form ? body : JSON.stringify(body),
      });
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      if (res.status !== expected)
        assert.fail(`${url}: ${res.status} ${(await res.text()).slice(0, 200)}`);
      return res.headers.get('content-type')?.includes('application/json')
        ? res.json()
        : Buffer.from(await res.arrayBuffer());
    };
  }
  const run = account();
  await run('setup', { name: 'manager', password: randomUUID() }, 200);
  return { run, ctx, dir, account, readToken };
}
const bill = (party, invoiceNo, cents = 10000000) => ({
  party,
  invoiceNo,
  issueDate: '2027-01-04',
  taxRateBp: 1300,
  amountInclTaxCents: cents,
});
const pay = (party, amountCents, paidAt = '2027-01-05') => ({
  party,
  paidAt,
  amountCents,
  method: 'corporate',
});
async function proofFor(run, record, replaceId) {
  const form = pdf(replaceId);
  form.append('originalVersion', (await run(record)).originalVersion);
  return form;
}
function pdf(replaceId, body = '%PDF-1.4\nsample') {
  const data = new FormData();
  data.append('file', new Blob([body], { type: 'application/pdf' }), 'proof.pdf');
  if (replaceId) data.append('replaceId', String(replaceId));
  return data;
}

async function unpack(buffer) {
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await zip.file('原件清单.xlsx').async('nodebuffer'));
  return { zip, sheet: book.getWorksheet('原件清单') };
}

test('四类单据按原件状态、金额和方式筛选，合计与跨页导出一致，只读用户可打包', async (t) => {
  const { run, account, dir, ctx } = await sandbox(t);
  const reader = account();
  const login = { name: '会计', password: randomUUID(), role: 'reader' };
  await run('users', login);
  await reader('login', login, 200);
  await account()('v1/invoices/originals', undefined, 401);
  for (const prefix of ['', 'purchase-']) {
    const url = 'v1/' + prefix + 'invoices';
    const payments = 'v1/' + prefix + 'payments';
    const label = prefix ? '采购' : '销售';
    const party = label + '样例';
    const one = await run(url, bill(party, '00008', 2301));
    await run(url, { ...bill(party, '00009', 2301), invoiceStatus: 'red' });
    const voided = await run(url, bill(party, '00010', 2301));
    await run(url + '/' + voided.id, undefined, 204, 'DELETE');
    await run(url, bill(party, '00011', 2302));
    const entry = url + '/' + one.id;
    const file = await run(entry + '/original', await proofFor(run, entry));
    const range = 'minCents=2301&maxCents=2301';
    const page = await reader(url + '?' + range + '&page=2&pageSize=1');
    assert.equal(page.total, 3);
    assert.deepEqual(page.summary, { all: 3, normal: 1, red: 1, void: 1 });
    assert.equal(page.totals.amountCents, 0);
    assert.equal(page.items[0].invoiceStatus, 'red');
    assert.equal((await reader(url + '?original=missing')).total, 3);
    const pending = await reader(url + '?original=pending&' + range);
    assert.equal(pending.total, 1);
    assert.equal(pending.totals.amountCents, -2301);
    assert.equal(pending.items[0].invoiceNo, '00009');
    const ready = await reader(url + '?original=ready');
    assert.equal(ready.items[0].originalId, file.attachmentId);
    assert.equal(ready.items[0].previewable, true);
    assert.ok(!JSON.stringify(ready).includes('stored_path'));
    const query = '?' + range + '&dateFrom=2027-01-04&dateTo=2027-01-04&page=3&pageSize=1';
    const { zip, sheet } = await unpack(await reader(url + '/originals' + query));
    assert.equal(sheet.rowCount, 4);
    assert.equal(sheet.getCell('C4').value, party);
    assert.equal(sheet.getCell('D4').value, '00008');
    assert.equal(sheet.getCell('F3').value, -23.01);
    assert.equal(sheet.getCell('G3').value, '未上传');
    assert.equal(sheet.getCell('E2').value, '作废');
    assert.equal(sheet.getCell('K2').value, 0);
    assert.equal(sheet.getCell('K3').value, -23.01);
    assert.equal(sheet.getCell('K4').value, 23.01);
    assert.equal(Object.keys(zip.files).length, 2);
    assert.equal(await zip.file(sheet.getCell('H4').value).async('string'), '%PDF-1.4\nsample');
    const excel = new ExcelJS.Workbook();
    await excel.xlsx.load(await reader(url + '/sheet' + query + '&original=pending'));
    assert.equal(excel.worksheets[0].rowCount, 2);
    assert.equal(excel.worksheets[0].getCell('C2').value, '00009');
    const cash = await run(payments, { ...pay(party, 2301), method: 'cash' });
    await run(payments, pay(party, 2301));
    await run(payments, { ...pay(party, 2311), method: 'cash' });
    const receipt = payments + '/' + cash.id;
    await run(receipt + '/original', await proofFor(run, receipt));
    const matching = '?method=cash&minCents=2300&maxCents=2301&original=ready';
    const result = await reader(payments + matching);
    assert.equal(result.total, 1);
    assert.equal(result.totals.amountCents, 2301);
    assert.equal(result.items[0].id, cash.id);
    const bundle = await unpack(await reader(payments + '/originals' + matching));
    assert.equal(bundle.sheet.rowCount, 2);
    assert.equal(bundle.sheet.getCell('C2').value, party);
    assert.equal(bundle.sheet.getCell('D2').value, '现金');
    assert.equal((await run(payments + '?method=cash&original=pending')).totals.amountCents, 2311);
    await excel.xlsx.load(await reader(payments + '/sheet' + matching));
    assert.equal(excel.worksheets[0].rowCount, 2);
    assert.equal(excel.worksheets[0].getCell('C2').value, 23.01);
    const stored = ctx.db
      .prepare('SELECT stored_path FROM attachments WHERE id=?')
      .get(file.attachmentId);
    fs.unlinkSync(path.join(dir, stored.stored_path));
    const broken = await run(url + '?original=unavailable');
    assert.equal(broken.total, 1);
    assert.equal(broken.items[0].originalId, undefined);
    assert.equal(broken.items[0].originalStatus, 'unavailable');
    assert.equal((await reader(url + '?original=pending')).total, 3);
    const absent = await unpack(await reader(url + '/originals?original=unavailable'));
    assert.equal(Object.keys(absent.zip.files).length, 1);
    assert.equal(absent.sheet.getCell('G2').value, '文件失效');
    await run(entry + '/original', await proofFor(run, entry, file.attachmentId));
    assert.equal((await reader(url + '?original=unavailable')).total, 0);
    await reader(url + '/originals?original=unavailable', undefined, 400);
  }
  for (const q of [
    'minCents=200&maxCents=100',
    'minCents=-50',
    'maxCents=1.5',
    'method=test',
    'original=no',
  ]) {
    for (const route of ['', '/sheet', '/originals'])
      await reader('v1/payments' + route + '?' + q, undefined, 400);
  }
});

test('多原件只占清单一行，文件名不作为路径，失效部分单独列出', async (t) => {
  const { run, dir, ctx } = await sandbox(t);
  const row = bill('样例/甲', '0001', 999);
  function payload(text) {
    const form = pdf(undefined, '%PDF-1.4\n' + text);
    form.append('payload', JSON.stringify(row));
    return form;
  }
  const first = await run('v1/invoices', payload('first'));
  await run('v1/invoices/' + first.id, payload('second'), 200, 'PUT');
  const ready = await run('v1/invoices?original=ready');
  assert.equal(ready.items[0].originalCount, 2);
  assert.equal(ready.items[0].originalId, undefined);
  const { sheet, zip } = await unpack(await run('v1/invoices/originals?original=ready'));
  assert.equal(sheet.rowCount, 2);
  assert.equal(sheet.getCell('F2').value, 9.99);
  assert.equal(Object.keys(zip.files).length, 3);
  assert.ok(Object.keys(zip.files).every((n) => !n.includes('/')));
  const stored = ctx.db.prepare('SELECT stored_path FROM attachments ORDER BY id LIMIT 1').get();
  fs.unlinkSync(path.join(dir, stored.stored_path));
  const partial = await unpack(await run('v1/invoices/originals?original=pending'));
  assert.equal(partial.sheet.getCell('G2').value, '部分失效');
  assert.equal(partial.sheet.getCell('I2').value, 'proof.pdf');
  assert.equal(Object.keys(partial.zip.files).length, 2);
});

test('批量下载覆盖后续页，超过单次上限明确报错，不截断', async (t) => {
  const { run, ctx } = await sandbox(t);
  for (let i = 0; i < 1001; i++) save(ctx, 'payments', pay(i < 201 ? '甲' : '乙', 100 + i));
  await run('v1/payments/originals', undefined, 400);
  const filter = '?page=4&pageSize=20&keyword=甲&original=pending';
  const { sheet } = await unpack(await run('v1/payments/originals' + filter));
  assert.equal(sheet.rowCount, 202);
  assert.equal(sheet.getCell('F202').value, 1);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await run('v1/payments/sheet' + filter));
  assert.equal(book.worksheets[0].rowCount, 202);
});

test('补件按方向和原单隔离，复查失效、撤权、幂等和恢复不碰账面金额', async (t) => {
  const { run, account, dir, ctx, readToken } = await sandbox(t);
  const reader = account(),
    tokenClient = account();
  const member = { name: 'checker', password: randomUUID(), role: 'reader' };
  await run('users', member);
  await reader('login', member, 200);
  await tokenClient('insights?month=all', undefined, 401, 'GET', {
    authorization: 'Bearer ' + readToken,
  });
  const a = await run('v1/invoices', bill('开票甲', '00777'));
  const b = await run('v1/purchase-invoices', bill('收票乙', '00777'));
  assert.equal(a.id, b.id);
  const cash = await run('v1/payments', pay('开票甲', 6735));
  const check = 'insights?month=all&check=invoice';
  assert.equal((await reader(check)).totals.missingInvoices, 1);
  const base = 'v1/invoices/' + a.id;
  const path1 = base + '/original';
  await reader(path1, pdf(), 403);
  await run(path1, undefined, 400, 'POST');
  const replay = { 'Idempotency-Key': randomUUID() };
  await run(path1, pdf(), 409);
  const first = await proofFor(run, base);
  const result = await run(path1, first, 201, 'POST', replay);
  assert.deepEqual(await run(path1, first, 201, 'POST', replay), result);
  assert.equal((await run(check)).total, 0);
  assert.equal((await reader(check + '&side=purchase')).total, 1);
  await run(path1, await proofFor(run, base), 409);
  await run(path1, await proofFor(run, base, result.attachmentId), 409);
  const other = 'v1/purchase-invoices/' + b.id;
  await run(other + '/original', await proofFor(run, other, result.attachmentId), 409);
  assert.equal((await run(base)).repairs.length, 1);
  const file = ctx.db.prepare('SELECT * FROM attachments WHERE id=?').get(result.attachmentId);
  const disk = path.join(dir, file.stored_path);
  // Same-size damaged header must not reuse a previous successful header check.
  fs.writeFileSync(disk, Buffer.alloc(file.size, 65));
  fs.utimesSync(disk, new Date(0), new Date(0));
  assert.equal((await run(check)).totals.unavailableInvoices, 1);
  assert.deepEqual((await reader(base)).unavailableIds, [result.attachmentId]);
  await reader('files/' + result.attachmentId, undefined, 404);
  const repaired = await run(path1, await proofFor(run, base, result.attachmentId));
  assert.equal(repaired.originalStatus, 'ready');
  assert.equal((await run(check + '&refresh=1')).total, 0);
  assert.equal(fs.statSync(disk).size, file.size);
  assert.equal((await run(base)).repairs[0].replaced, 1);
  const proof = 'v1/payments/' + cash.id + '/original';
  const paid = await run(proof, await proofFor(run, 'v1/payments/' + cash.id));
  const original = ctx.db
    .prepare('SELECT stored_path FROM attachments WHERE id=?')
    .get(paid.attachmentId);
  fs.unlinkSync(path.join(dir, original.stored_path));
  assert.equal((await run('insights?month=all&check=payment')).totals.unavailablePayments, 1);
  await run(proof, await proofFor(run, 'v1/payments/' + cash.id, paid.attachmentId));
  const history = await reader('v1/payments/' + cash.id);
  assert.equal(history.originalStatus, 'ready');
  assert.equal(history.amountCents, 6735);
  assert.equal(history.registration.paidCents, 6735);
  assert.equal((await run('insights?month=all&check=payment')).total, 0);
  await tokenClient(base, undefined, 401, 'GET', {
    authorization: 'Bearer ' + readToken,
  });
  assert.ok((await run('backup')).length > 0);
  await run('v1/purchase-invoices/' + b.id, undefined, 204, 'DELETE');
  await run(other + '/original', await proofFor(run, other), 409);
  assert.equal((await run(check + '&side=purchase')).total, 0);
  await run('users/2', { enabled: false }, 204, 'PATCH');
  await reader(check, undefined, 401);
});
test('新增、变更单位与日期、红冲和删除都会改变月报，登记快照不被后续改动覆盖', async (t) => {
  const { run, ctx } = await sandbox(t);
  const p = 'v1/purchase-payments',
    i = 'v1/purchase-invoices';
  const jan = 'insights?side=purchase&month=2027-01';
  const feb = 'insights?side=purchase&month=2027-02';
  const b = await run(i, bill('甲', '0109', 2000));
  const paid = await run(p, pay('甲', 2000));
  const path = p + '/' + paid.id;
  const input = pay('乙', 3500, '2027-02-01');
  const fd = pdf();
  fd.append('payload', JSON.stringify(input));
  await run(path, fd, 200, 'PUT');
  assert.equal((await run(jan)).totals.paidCents, 0);
  assert.equal((await run(feb)).totals.paidCents, 3500);
  const receipt = await run(path);
  assert.equal(receipt.current.party, '乙');
  assert.equal(receipt.registration.party, '甲');
  assert.equal(receipt.registration.paidCents, 2000);
  assert.equal(receipt.current.paidCents, 3500);
  assert.equal(receipt.originalStatus, 'ready');
  await run(path, fd, 409, 'PUT');
  await run(i + '/' + b.id, { ...bill('甲', '0109', 2000), invoiceStatus: 'red' }, 200, 'PUT');
  assert.equal((await run(jan)).totals.invoiceCents, -2000);
  const c = await run(i, bill('丙', '0110', 3000));
  await run(i + '/' + b.id + '/original', await proofFor(run, i + '/' + b.id));
  assert.equal((await run(jan + '&sort=missing')).units[0].name, '丙');
  assert.equal((await run(jan + '&check=invoice')).units[0].name, '丙');
  await run(i + '/' + c.id + '/original', await proofFor(run, i + '/' + c.id));
  assert.equal((await run(jan + '&check=invoice')).total, 0);
  await run(path, undefined, 204, 'DELETE');
  assert.equal((await run(feb)).total, 0);
  assert.equal(ctx.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});
test('多份原件不放大金额，重复查询不重复读取已验证文件头，强制复查再次读取', async (t) => {
  const { run, dir, ctx } = await sandbox(t);
  const row = bill('核对单位', '000591', 5367);
  const data = pdf();
  data.append('payload', JSON.stringify(row));
  const first = await run('v1/invoices', data);
  const next = pdf(undefined, '%PDF-1.4\nsecond');
  next.append('payload', JSON.stringify(row));
  await run('v1/invoices/' + first.id, next, 200, 'PUT');
  const realOpen = fs.openSync;
  let reads = 0;
  const probe = t.mock.method(fs, 'openSync', (file, ...args) => {
    if (String(file).startsWith(path.join(dir, 'attachments'))) reads++;
    return realOpen(file, ...args);
  });
  try {
    const report = await run('insights?month=all&refresh=1');
    assert.equal(report.totals.invoiceCents, 5367);
    assert.equal(report.totals.invoiceCount, 1);
    assert.equal(reads, 2);
    await run('insights?month=all&sort=name');
    assert.equal(reads, 2);
    await run('insights?month=all&refresh=1');
    assert.equal(reads, 4);
  } finally {
    probe.mock.restore();
  }
  const path1 = 'v1/invoices/' + first.id;
  for (const file of ctx.db.prepare('SELECT stored_path FROM attachments').all())
    fs.unlinkSync(path.join(dir, file.stored_path));
  const { unavailableIds } = await run(path1);
  assert.equal(unavailableIds.length, 2);
  await run(path1 + '/original', await proofFor(run, path1), 409);
  const repaired = await run(path1 + '/original', await proofFor(run, path1, unavailableIds[1]));
  assert.equal(repaired.originalStatus, 'unavailable');
  assert.deepEqual((await run(path1)).unavailableIds, [unavailableIds[0]]);
  await run(path1 + '/original', await proofFor(run, path1, unavailableIds[0]));
  assert.equal((await run(path1)).originalStatus, 'ready');
  assert.equal((await run('insights?month=all')).totals.invoiceCents, 5367);
});

test('单据改属后拒收旧窗口补件，作废后仅能修复已有失效文件，月报不携带联系人', async (t) => {
  const { run, ctx, dir } = await sandbox(t);
  const row = await run('v1/invoices', bill('甲', '001'));
  const base = 'v1/invoices/' + row.id;
  const before = await proofFor(run, base);
  await run('v1/customers', { name: '乙', contact: '示例联系人' });
  await run(base, bill('乙', '001'), 200, 'PUT');
  await run(base + '/original', before, 409);
  assert.equal((await run(base)).repairs.length, 0);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await run('insights/sheet?month=all&keyword=示例联系人'));
  assert.equal(book.getWorksheet('单位汇总').getCell('A2').value, '乙');
  assert.equal(book.getWorksheet('筛选汇总').getCell('I2').value, '已按关键词筛选');
  const saved = await run(base + '/original', await proofFor(run, base));
  const source = ctx.db
    .prepare('SELECT stored_path FROM attachments WHERE id=?')
    .get(saved.attachmentId);
  await run(base, undefined, 204, 'DELETE');
  fs.unlinkSync(path.join(dir, source.stored_path));
  await run(base + '/original', await proofFor(run, base, saved.attachmentId));
  assert.equal((await run(base)).invoiceStatus, 'void');
  assert.equal((await run('insights?month=all')).total, 0);
  assert.ok((await run('backup')).length > 0);
});
test('月报、档案合计、跨月明细与导出逐分一致，票多和款多分别统计', async (t) => {
  const { run } = await sandbox(t);
  for (const [side, prefix, dir] of [
    ['sales', 'v1/', 'customers'],
    ['purchase', 'v1/purchase-', 'suppliers'],
  ]) {
    const report = `insights?side=${side}&month=2027-01`;
    await run(prefix + 'payments', pay('样例甲', 3000000, '2026-12-31'));
    const row = await run(prefix + 'invoices', bill('样例甲', '0001'));
    await run(prefix + 'payments', pay('样例甲', 7000000));
    await run(prefix + 'payments', pay('样例乙', 50000));
    await run(prefix + 'invoices', { ...bill('样例乙', '0002', 125), invoiceStatus: 'red' });
    const cancelled = await run(prefix + 'invoices', bill('样例乙', '0003'));
    await run(prefix + 'invoices/' + cancelled.id, undefined, 204, 'DELETE');
    const listing = await run(report + '&pageSize=1');
    assert.equal(listing.total, 2);
    assert.equal(listing.totals.invoiceCents, 9999875);
    assert.equal(listing.totals.positiveCents, 3000000);
    assert.equal(listing.totals.negativeCents, 50125);
    assert.equal(listing.totals.missingInvoices, 2);
    assert.deepEqual((await run(report + '&page=2&pageSize=1')).totals, listing.totals);
    const unit = listing.units[0];
    assert.equal(unit.gapCents, 3000000);
    assert.equal(unit.allGapCents, 0);
    const source = await run(`insights/records?side=${side}&month=all&partyId=${unit.id}`);
    assert.equal(source.total, 3);
    assert.equal(source.items[2].date, '2026-12-31');
    const detail = await run(prefix + 'invoices/' + row.id);
    assert.equal(detail.current.paidCents, 10000000);
    assert.equal(detail.registration.paidCents, 3000000);
    assert.equal(detail.registration.beforeInvoiceCents, 0);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await run(`insights/sheet?side=${side}&month=2027-01&pageSize=1`));
    assert.equal(book.getWorksheet('筛选汇总').getCell('C2').value, 99998.75);
    assert.equal(book.getWorksheet('单位汇总').rowCount, 3);
    assert.equal(book.getWorksheet('单据明细').rowCount, 5);
    assert.ok(book.getWorksheet('单据明细').getColumn(5).values.includes('0001'));
    const directory = await run('v1/' + dir + '?keyword=样例&pageSize=1');
    assert.equal(directory.items.length, 1);
    assert.deepEqual(directory.totals, { invoiceCents: 9999875, paidCents: 10050000 });
    assert.equal((await run('v1/' + dir + '?keyword=样例乙')).totals.invoiceCents, -125);
    await book.xlsx.load(await run('v1/' + dir + '/sheet?keyword=样例'));
    assert.equal(
      book.worksheets[0]
        .getColumn(7)
        .values.slice(2)
        .reduce((a, b) => a + b, 0),
      100500,
    );
  }
});
