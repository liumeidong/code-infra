export function normalizePath(path: string): string {
  let normalized = path.replace(/\{[^}]+\}/g, ':id');
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}
