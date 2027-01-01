/**
 * 按文件头判断真实类型。
 *
 * 微信/QQ 拖拽、手机文件选择器经常给出下面这些“名不副实”的文件：
 * - 有 .jpg 后缀，实际是 WebP/PNG，甚至 HEIC；
 * - 没有扩展名，或者 extension 是 .unknown；
 * - 只是聊天缓存/缩略图（0 字节、微信 .dat 加密图片、WxGF 图片）。
 *
 * 文件头校验能在保存前给出具体的格式提示。
 * 这里做纯字节判断，浏览器端和服务端共用。
 */

export type FileSignatureKind =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'bmp'
  | 'gif'
  | 'avif'
  | 'heic'
  | 'tiff'
  | 'pdf'
  | 'zip'
  | 'cfb'
  | 'wechat-dat'
  | 'wxgf'
  | 'unknown';

export interface FileSignature {
  kind: FileSignatureKind;
  /** 可直接用于改名/存储的规范扩展名；无法确定具体类型时为 null */
  ext: string | null;
  mime: string | null;
}

const UNKNOWN: FileSignature = { kind: 'unknown', ext: null, mime: null };

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

const AVIF_BRANDS = new Set(['avif', 'avis']);

function at(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.length < offset + length) return '';
  let text = '';
  for (let index = 0; index < length; index += 1) {
    text += String.fromCharCode(bytes[offset + index]);
  }
  return text;
}

function hasBytes(bytes: Uint8Array, offset: number, values: number[]): boolean {
  if (bytes.length < offset + values.length) return false;
  return values.every((value, index) => bytes[offset + index] === value);
}

function isBmp(bytes: Uint8Array): boolean {
  // 只看 "BM" 会把以 BMW 开头的 CSV/文本误判成图片；BMP 头第 6-9 字节是保留位，正常为 0。
  return at(bytes, 0, 'BM') && bytes.length >= 14 && hasBytes(bytes, 6, [0, 0, 0, 0]);
}

function ftypKind(bytes: Uint8Array): FileSignatureKind | null {
  if (!at(bytes, 4, 'ftyp')) return null;
  const limit = Math.min(bytes.length, 64);
  for (let offset = 8; offset + 4 <= limit; offset += 4) {
    const brand = ascii(bytes, offset, 4);
    if (HEIC_BRANDS.has(brand)) return 'heic';
    if (AVIF_BRANDS.has(brand)) return 'avif';
  }
  return null;
}

export function sniffFileSignature(input: Uint8Array): FileSignature {
  const bytes = input;
  if (!bytes || bytes.length < 2) return UNKNOWN;

  if (at(bytes, 0, '%PDF-')) return { kind: 'pdf', ext: '.pdf', mime: 'application/pdf' };
  if (hasBytes(bytes, 0, [0xff, 0xd8, 0xff])) {
    return { kind: 'jpeg', ext: '.jpg', mime: 'image/jpeg' };
  }
  if (hasBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { kind: 'png', ext: '.png', mime: 'image/png' };
  }
  if (at(bytes, 0, 'RIFF') && at(bytes, 8, 'WEBP')) {
    return { kind: 'webp', ext: '.webp', mime: 'image/webp' };
  }
  if (isBmp(bytes)) return { kind: 'bmp', ext: '.bmp', mime: 'image/bmp' };
  if (at(bytes, 0, 'GIF87a') || at(bytes, 0, 'GIF89a')) {
    return { kind: 'gif', ext: '.gif', mime: 'image/gif' };
  }
  const ftyp = ftypKind(bytes);
  if (ftyp === 'heic') return { kind: 'heic', ext: '.heic', mime: 'image/heic' };
  if (ftyp === 'avif') return { kind: 'avif', ext: '.avif', mime: 'image/avif' };
  if (
    at(bytes, 0, 'II*\u0000') ||
    (hasBytes(bytes, 0, [0x4d, 0x4d, 0x00, 0x2a]) && bytes.length >= 4)
  ) {
    return { kind: 'tiff', ext: '.tif', mime: 'image/tiff' };
  }
  if (
    at(bytes, 0, 'PK\u0003\u0004') ||
    at(bytes, 0, 'PK\u0005\u0006') ||
    at(bytes, 0, 'PK\u0007\u0008')
  ) {
    return { kind: 'zip', ext: null, mime: 'application/zip' };
  }
  if (hasBytes(bytes, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return { kind: 'cfb', ext: null, mime: 'application/x-cfb' };
  }
  // 微信 4.x 图片缓存（.dat）V2 头部：07 08 "V2" 08 07
  if (hasBytes(bytes, 0, [0x07, 0x08, 0x56, 0x32, 0x08, 0x07])) {
    return { kind: 'wechat-dat', ext: null, mime: null };
  }
  if (at(bytes, 0, 'WxGF') || at(bytes, 0, 'WxAM')) {
    return { kind: 'wxgf', ext: null, mime: null };
  }
  return UNKNOWN;
}

/** 只接受可直接预览的常见位图格式。 */
export function sniffRasterImage(input: Uint8Array): FileSignature | null {
  const signature = sniffFileSignature(input);
  if (signature.kind === 'jpeg') return signature;
  if (signature.kind === 'png') return signature;
  if (signature.kind === 'webp') return signature;
  if (signature.kind === 'bmp') return signature;
  return null;
}

/** 文件头前 12 字节的十六进制，用于日志排查“微信到底给了什么”。 */
export function fileHeadHex(input: Uint8Array, length = 12): string {
  return Array.from(input.subarray(0, length))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join(' ');
}
