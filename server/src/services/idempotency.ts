import { createHash } from 'node:crypto';

export function requestHash(body: unknown): string {
  let text = '';
  try {
    text = JSON.stringify(body ?? null);
  } catch {
    text = String(body ?? '');
  }
  return createHash('sha256').update(text).digest('hex');
}
