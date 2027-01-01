export function normalizeUploadedFilename(name: string): string {
  if (!name) return name;
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (
      !decoded.includes('\uFFFD') &&
      /[\u4e00-\u9fff]/.test(decoded) &&
      !/[\u4e00-\u9fff]/.test(name)
    ) {
      return decoded;
    }
  } catch {
    // 保留原始文件名
  }
  return name;
}
