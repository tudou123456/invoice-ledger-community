import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const npm = process.env.npm_execpath;
function run(...args) {
  execFileSync(process.execPath, [npm, ...args], { stdio: 'inherit', windowsHide: true });
}
try {
  if (Number(process.versions.node.split('.')[0]) < 24)
    throw Error('请安装 Node.js 24 或更高版本，再重新启动。');
  if (!npm) throw Error('请通过 npm run quickstart 或 npm run demo 启动。');
  if (!fs.existsSync('server/src/db/index.ts'))
    throw Error('项目文件不完整，请重新解压完整源码包。');
  const hash = createHash('sha256').update(fs.readFileSync('package-lock.json')).digest('hex');
  const stamp = 'node_modules/.ledger-lock';
  if (
    !fs.existsSync(stamp) ||
    fs.readFileSync(stamp, 'utf8') !== hash ||
    !fs.existsSync('node_modules/typescript/bin/tsc') ||
    !fs.existsSync('node_modules/express/package.json')
  ) {
    console.log('正在准备依赖，首次启动需要联网…');
    run('ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline');
    fs.writeFileSync(stamp, hash);
  }
  const buildStamp = 'node_modules/.ledger-build';
  // 源码或构建产物变动时重新编译，普通重启只读取文件并校验。
  const signature = () => {
    const sum = createHash('sha256').update(process.version);
    const feed = (name) => {
      const st = fs.lstatSync(name);
      if (st.isDirectory()) {
        for (const child of fs.readdirSync(name).sort()) feed(path.join(name, child));
      } else if (st.isFile()) {
        sum.update(JSON.stringify([name, st.size])).update(fs.readFileSync(name));
      } else throw Error('请检查项目文件 ' + name);
    };
    for (const file of [
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'tsconfig.client.json',
      'index.html',
      'vite.config.mjs',
      'shared',
      'server/src',
      'src',
      'dist',
    ])
      feed(file);
    return sum.digest('hex');
  };
  if (
    !fs.existsSync(buildStamp) ||
    !fs.existsSync('dist/server/src/main.js') ||
    !fs.existsSync('dist/web/index.html') ||
    signature() !== fs.readFileSync(buildStamp, 'utf8')
  ) {
    console.log('正在编译台账和浏览器界面…');
    run('run', 'build');
    fs.writeFileSync(buildStamp, signature());
  }
  await import('../dist/server/src/main.js');
} catch (err) {
  if (err.status) console.error('准备失败，请检查上方提示、网络以及当前目录的写入权限。');
  else console.error(err.message);
  process.exitCode = 1;
}
