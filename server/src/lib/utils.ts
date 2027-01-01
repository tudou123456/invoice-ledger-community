export function likePattern(keyword: string): string {
  const escaped = keyword.replace(/[\\%_]/g, (match) => `\\${match}`);
  return `%${escaped}%`;
}

export function bool(value: unknown): boolean {
  return value === 1 || value === true;
}

export function nullIfEmpty(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function placeholders(items: unknown[]): string {
  return items.map(() => '?').join(', ');
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export function rows<T = Record<string, unknown>>(result: unknown): T[] {
  return result as T[];
}
