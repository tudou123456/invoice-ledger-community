import fs from 'node:fs';
import { readTemplate, describeTemplate } from './templateRules.js';

try {
  const file = process.argv[2];
  if (!file) throw Error('请提供 JSON 模板路径');
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 32768) throw Error('请选择 32 KB 以内的模板文件');
  const input = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const rule = readTemplate(input);
  console.log(describeTemplate(rule).join(' · '));
  console.log('已通过模板校验', rule.id, rule.version, '样例数', input.examples?.length ?? 0);
} catch (err) {
  console.error(
    err instanceof SyntaxError
      ? 'JSON 格式有误'
      : err instanceof Error
        ? err.message
        : '无法读取规则',
  );
  process.exitCode = 1;
}
