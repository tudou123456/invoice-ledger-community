import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCommunity } from './app.js';
import { setupRequired } from './auth/http/gate.js';

const demo = process.argv.includes('--demo');
const host = demo ? '127.0.0.1' : (process.env.COMMUNITY_HOST ?? '127.0.0.1');
const port = demo ? 3311 : Number(process.env.COMMUNITY_PORT ?? 3310);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('端口无效');
const setupCode = randomBytes(9).toString('base64url');
const dir = demo
  ? fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-demo-'))
  : (process.env.COMMUNITY_DATA_DIR ?? 'storage');
const { app, ctx } = createCommunity(dir, {
  port,
  setupCode,
  demo,
});
function close() {
  ctx.db.close();
  if (
    demo &&
    path.dirname(dir) === os.tmpdir() &&
    /^ledger-demo-\w{6}$/.test(path.basename(dir)) &&
    fs.realpathSync(dir) === dir
  )
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
if (demo) (await import('./demo.js')).populate(ctx);
const server = createServer(app).listen(port, host, () => {
  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host.includes(':') ? '[' + host + ']' : host}:${port}`;
  if (demo) console.log('演示账本仅供试用，关闭后清除，请勿录入真实资料。');
  console.log('发票台账 · 社区版', url);
  if (setupRequired(ctx)) console.log('初始化码（首次设置管理员时使用）', setupCode);
  console.log('请保留此窗口，按 Ctrl+C 停止服务。');
  if (process.platform === 'win32' && process.argv.includes('--open') && host === '127.0.0.1')
    spawn('explorer.exe', [url], { stdio: 'ignore', windowsHide: true })
      .on('error', () => console.log('请在浏览器中打开上面的地址。'))
      .unref();
});
server.once('error', (err: NodeJS.ErrnoException) => {
  console.error(
    err.code === 'EADDRINUSE'
      ? `端口 ${port} 已占用，请检查是否已启动票册，或修改 COMMUNITY_PORT。`
      : err.message,
  );
  close();
  process.exitCode = 1;
});
function stop() {
  server.close(close);
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
