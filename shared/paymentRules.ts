import { z } from 'zod';
import { parseMoneyToCents } from './money.js';
import type { PaymentMethod } from './types/common.js';

const targetSchema = z.enum(['payments', 'purchase-payments']);
export type PaymentTarget = z.infer<typeof targetSchema>;

const fieldLabels = {
  party: '往来单位',
  paidAt: '日期',
  amountCents: '金额',
  method: '方式',
  note: '备注',
};
type Field = keyof typeof fieldLabels;
const fields = Object.keys(fieldLabels) as Field[];
const methods = z.enum(['corporate', 'cash', 'acceptance', 'other']);
const maximumCents = 9_999_999_999_999;

export interface PaymentRow {
  line: number;
  party: string;
  paidAt: string;
  amountCents: number;
  method: PaymentMethod;
  note?: string;
}
export interface PaymentIssue {
  line: number;
  field: string;
  code: string;
  message: string;
}
export interface PaymentSheet {
  columns: Record<string, string>;
  issues: PaymentIssue[];
  rows: PaymentRow[];
  rule: PaymentRule | null;
}

// 表头可忽略空白和中英文括号的差别。单位名称、金额等业务数据不做这种替换。
function headerKey(name: string) {
  return name.replace(/\s/g, '').replaceAll('（', '(').replaceAll('）', ')').toLowerCase();
}

const general = {
  party: [
    '往来单位',
    '往来单位名称',
    '单位名称',
    '单位',
    '对方户名',
    '对方名称',
    '对方单位',
    '交易对方',
  ],
  paidAt: ['日期', '交易日期', '发生日期', '记账日期', '业务日期', '入账日期'],
  amountCents: ['金额', '交易金额', '发生额', '本次金额', '人民币金额'],
  method: ['方式', '渠道', '交易方式', '交易渠道', '结算方式', '支付方式'],
  note: ['备注', '摘要', '附言', '说明', '交易摘要', '备注信息', '用途'],
};
const directions = {
  payments: {
    party: ['客户', '客户名称', '客户名', '付款方', '付款单位', '付款人', '付款方名称', '付款户名'],
    paidAt: ['收款日期', '到账日期', '收款日', '到账日', '实收日期'],
    amountCents: ['收款金额', '到账金额', '实收金额', '实收', '收入', '收入金额', '转入金额'],
    method: ['收款渠道', '收款方式', '到账方式', '收款类型'],
  },
  'purchase-payments': {
    party: [
      '供应商',
      '供应商名称',
      '供应商名',
      '供货商',
      '供货商名称',
      '供货方',
      '收款方',
      '收款单位',
      '收款人',
      '收款方名称',
      '收款户名',
    ],
    paidAt: ['付款日期', '支付日期', '付款日', '支付日', '实付日期'],
    amountCents: ['付款金额', '支付金额', '实付金额', '实付', '支出', '支出金额', '转出金额'],
    method: ['付款渠道', '付款方式', '支付渠道', '付款类型'],
  },
};
function aliases(target: PaymentTarget) {
  const dictionary = new Map<string, Field>();
  for (const field of fields) {
    const names = [...general[field], ...(field === 'note' ? [] : directions[target][field])];
    for (const name of names) {
      dictionary.set(name, field);
      if (field === 'amountCents') {
        dictionary.set(name + '(元)', field);
        dictionary.set(name + '元', field);
      }
    }
  }
  return dictionary;
}
const dictionaries = {
  payments: aliases('payments'),
  'purchase-payments': aliases('purchase-payments'),
};
function opposite(target: PaymentTarget) {
  return target === 'payments' ? 'purchase-payments' : 'payments';
}

function channels(target: PaymentTarget) {
  const map = new Map<string, PaymentMethod>([
    ['对公转账', 'corporate'],
    ['银行转账', 'corporate'],
    ['对公', 'corporate'],
    ['现金', 'cash'],
    ['承兑', 'acceptance'],
    ['承兑汇票', 'acceptance'],
    ['银行承兑', 'acceptance'],
    ['商业承兑', 'acceptance'],
    ['其他', 'other'],
  ]);
  for (const key of methods.options) map.set(key, key);
  map.set(target === 'payments' ? '对公汇入' : '对公汇出', 'corporate');
  map.set(target === 'payments' ? '现金收款' : '现金付款', 'cash');
  return map;
}

const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => !/[\p{Cc}\p{Cf}<>]|^[=+@]|:\/\//u.test(value));
const columnsSchema = z
  .object({
    party: label,
    paidAt: label,
    amountCents: label,
    method: label,
    note: label.optional(),
  })
  .strict();
const expected = z
  .object({
    party: z.string().min(1).max(200),
    paidAt: z.string().length(10),
    amountCents: z.number().int().positive().max(maximumCents),
    method: methods,
    note: z.string().max(1000).optional(),
  })
  .strict();
const example = z
  .object({
    headers: z.array(z.string().max(100)).min(1).max(64),
    row: z.array(z.string().max(2000)).max(64),
    expected: expected.optional(),
    expectedError: z
      .string()
      .regex(/^[A-Z_]{1,50}$/)
      .optional(),
  })
  .strict();

const ruleSchema = z
  .object({
    protocol: z.enum(['0.1-draft', '1.0']),
    id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
    version: z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/),
    title: label,
    kind: z.literal('import-map'),
    target: targetSchema,
    columns: columnsSchema,
    amountUnit: z.literal('yuan'),
    dateFormat: z.literal('YYYY-MM-DD'),
    methodMap: z.record(label, methods).default({}),
    examples: z.array(example).max(20).optional(),
  })
  .strict();
export type PaymentRule = Omit<z.infer<typeof ruleSchema>, 'examples'>;

/** 规则只描述列名和枚举值。只保留通过校验的配置，导出时不带样例或业务行。 */
export function validatePaymentRule(input: unknown, target?: PaymentTarget): PaymentRule {
  // 先检查原始键名，避免对象解析时特殊键被忽略，或两项去空白后互相覆盖。
  if (input && typeof input === 'object' && 'methodMap' in input) {
    const map = input.methodMap;
    if (map && typeof map === 'object') {
      const names = Object.keys(map);
      if (
        names.length > 64 ||
        names.some((k) => k.trim() !== k || Object.hasOwn(Object.prototype, k) || k === 'prototype')
      ) {
        throw new Error('方式映射最多 64 项，名称不可含首尾空白、保留字');
      }
    }
  }
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error('规则格式不支持或含未声明字段，请检查 ' + (issue.path.join('.') || '规则文件'));
  }
  const { examples, ...rule } = parsed.data;
  if (target && rule.target !== target) throw new Error('模板收付款方向与当前表格不一致');
  if (
    new Set(Object.values(rule.columns).map(headerKey)).size !== Object.keys(rule.columns).length
  ) {
    throw new Error('同一列不能映射到多个字段，请检查模板');
  }
  const builtins = channels(rule.target);
  const other = channels(opposite(rule.target));
  for (const [key, value] of Object.entries(rule.methodMap)) {
    if (other.has(key) && !builtins.has(key)) throw new Error('方式映射与收付款方向不一致');
    if (builtins.has(key) && builtins.get(key) !== value) throw new Error('不可改写标准收付款方式');
  }
  for (const [index, item] of (examples ?? []).entries()) {
    const result = interpret(rule.target, item.headers, [{ line: 2, cells: item.row }], rule);
    const ok = item.expected
      ? !item.expectedError &&
        !result.issues.length &&
        result.rows.length === 1 &&
        fields.every((field) => result.rows[0][field] === item.expected![field])
      : result.issues.some((issue) => issue.code === item.expectedError);
    if (!ok) throw new Error('规则样例 ' + (index + 1) + ' 与预期结果不符');
  }
  return rule;
}

function selectColumns(target: PaymentTarget, headers: string[], rule?: PaymentRule) {
  const issues: PaymentIssue[] = [];
  const columns: Record<string, string> = {};
  const indexes = new Map<Field, number>();
  const names = headers.map(headerKey);
  const here = dictionaries[target],
    other = dictionaries[opposite(target)];
  const problem = (field: string, code: string, message: string) =>
    issues.push({ line: 1, field, code, message });
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const [i, name] of names.entries()) {
    if (!label.safeParse(headers[i]).success)
      problem(
        'headers',
        'INVALID_HEADER',
        '第 ' + (i + 1) + ' 列标题为空、含特殊字符或超过 100 字',
      );
    if (seen.has(name)) {
      duplicates.add(name);
      problem(
        here.get(name) ?? 'headers',
        'AMBIGUOUS_HEADER',
        '第 ' + (i + 1) + ' 列标题重复，请改为唯一名称',
      );
    }
    seen.add(name);
  }
  for (const field of fields) {
    const source = rule?.columns[field];
    if (rule && field === 'note' && !source) continue;
    const choices: number[] = [];
    for (const [i, name] of names.entries()) {
      if (source ? name === headerKey(source) : here.get(name) === field) choices.push(i);
    }
    const title = fieldLabels[field];
    if (choices.some((i) => duplicates.has(names[i]))) continue;
    if (
      choices.length > 1 ||
      (!rule && names.some((n) => !here.has(n) && other.get(n) === field))
    ) {
      problem(field, 'AMBIGUOUS_HEADER', title + '列不唯一或含相反方向，请明确选择对应列');
      continue;
    }
    if (choices.length === 0) {
      if (field !== 'note' || source)
        problem(field, 'MISSING_HEADER', '未找到' + title + '列，请手动选择');
      continue;
    }
    const i = choices[0],
      key = names[i];
    if ((!here.has(key) && other.has(key)) || (here.has(key) && here.get(key) !== field)) {
      problem(field, 'WRONG_COLUMN', title + '与所选列的类型或收付款方向不一致');
      continue;
    }
    if (
      field === 'amountCents' &&
      /(?:分|角|千元|万元|亿元|美元|美金|港元|欧元|日元|外币|cents?|usd|hkd|eur|jpy)(?:\)|$)/i.test(
        key,
      )
    ) {
      problem(field, 'WRONG_AMOUNT_UNIT', '金额只支持人民币元，请先核对单位');
      continue;
    }
    columns[field] = headers[i].trim();
    indexes.set(field, i);
  }
  return { columns, issues, indexes };
}

function dateText(text: string): string | null {
  const normalized = text
    .replace(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/, '$1-$2-$3')
    .replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const parts = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(normalized);
  if (!parts) return null;
  const [, y, , m, d] = parts;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  const iso = y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0');
  return date.toISOString().slice(0, 10) === iso ? iso : null;
}

function amountInCents(text: string) {
  // 通用金额工具会四舍五入。批量导入先检查精度和千分位，不允许错列或多余数字被静默纠正。
  if (text.length > 40 || !/^[¥￥]?\s*(?:\d+|\d{1,3}(?:[,，]\d{3})+)(?:\.\d{1,2})?$/.test(text))
    return null;
  const cents = parseMoneyToCents(text);
  return cents && cents > 0 && cents <= maximumCents ? cents : null;
}

type SheetRow = { line: number; cells: string[] };
// 支付平台常把收入和支出记在同一个正金额列。借贷符号随账簿视角变化，不推断收付方向。
const flowHeaders = new Set(['收支方向', '收支类型', '收付方向', '收支', '收/支', '收付', '收/付']);
const flowNames = {
  payments: new Set(['收', '收入', '收款', '转入', '入账']),
  'purchase-payments': new Set(['付', '支', '支出', '付款', '转出', '出账']),
};
function interpret(
  target: PaymentTarget,
  headers: string[],
  input: SheetRow[],
  rule?: PaymentRule,
): PaymentSheet {
  const { columns, issues, indexes } = selectColumns(target, headers, rule);
  const rows: PaymentRow[] = [];
  if (issues.length) return { columns, issues, rows, rule: null };
  const methodMap = channels(target);
  for (const [key, value] of Object.entries(rule?.methodMap ?? {})) methodMap.set(key, value);
  const flow = headers.flatMap((name, i) => (flowHeaders.has(headerKey(name)) ? [i] : []));
  let total = 0;
  for (const { line, cells } of input) {
    if (cells.every((value) => !value.trim())) continue;
    const value = (field: Field) => cells[indexes.get(field) ?? -1]?.trim() ?? '';
    const problem = (field: string, code: string, message: string) =>
      issues.push({ line, field, code, message });
    const previous = issues.length;
    if (cells.slice(headers.length).some((cell) => cell.trim()))
      problem('headers', 'EXTRA_COLUMN', '数据超出表头范围');
    if (flow.some((i) => !flowNames[target].has(cells[i]?.trim()))) {
      problem('direction', 'WRONG_DIRECTION', '收支方向不明或与当前表格不符，请分开导入收款和付款');
    }
    const party = value('party'),
      note = value('note');
    const paidAt = dateText(value('paidAt'));
    const amountCents = amountInCents(value('amountCents'));
    const channel = value('method');
    const method = methodMap.get(channel);
    if (!party || party.length > 200 || /\p{Cc}/u.test(party))
      problem('party', 'INVALID_PARTY', '请填写 1 至 200 字的往来单位名称');
    if (!paidAt) problem('paidAt', 'INVALID_DATE', '请输入有效日期，如 2026-12-31');
    if (!amountCents)
      problem(
        'amountCents',
        'INVALID_AMOUNT',
        '金额须为正数，单位为元，最多两位小数且不超过 99999999999.99 元',
      );
    if (!method) {
      const name = channel.length <= 100 ? channel : channel.slice(0, 100) + '…';
      problem(
        'method',
        'UNKNOWN_METHOD',
        channel ? '无法识别「' + name + '」，请核对原值或添加方式映射' : '请填写收付款方式',
      );
    }
    if (note.length > 1000 || note.includes('\0'))
      problem('note', 'INVALID_NOTE', '备注不能超过 1000 字或含有空字符');
    if (previous !== issues.length || !paidAt || !amountCents || !method) continue;
    total += amountCents;
    if (!Number.isSafeInteger(total)) {
      problem('amountCents', 'TOTAL_LIMIT', '批次合计超出精确金额范围，请拆分表格');
      continue;
    }
    rows.push({ line, party, paidAt, amountCents, method, ...(note ? { note } : {}) });
  }
  if (!rows.length && !issues.length)
    issues.push({ line: 2, field: 'rows', code: 'EMPTY_SHEET', message: '没有可导入的明细' });
  return {
    columns,
    rows,
    issues,
    rule: rule ?? {
      protocol: '1.0',
      id: 'local.' + target,
      version: '1.0.0',
      target,
      title: target === 'payments' ? '销售收款明细' : '采购付款明细',
      kind: 'import-map',
      columns: columnsSchema.parse(columns),
      amountUnit: 'yuan',
      dateFormat: 'YYYY-MM-DD',
      methodMap: {},
    },
  };
}

/** 有任何 issue 时，宿主只可展示预览，不可部分提交 rows。 */
export function evaluatePaymentSheet(
  target: PaymentTarget,
  headers: string[],
  rows: SheetRow[],
  rule?: unknown,
): PaymentSheet {
  if (!targetSchema.safeParse(target).success) throw new Error('不支持的收付款方向');
  if (!headers.length || headers.length > 64 || rows.length > 1000)
    throw new Error('表格最多 64 列、1000 行明细');
  return interpret(
    target,
    headers,
    rows,
    rule === undefined ? undefined : validatePaymentRule(rule, target),
  );
}
