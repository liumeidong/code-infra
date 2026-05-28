import fs from 'fs';
import path from 'path';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
};

export interface StaticResponse {
  status: number;
  headers: Record<string, string>;
  body?: Buffer;
}

function safeDecodeUrlPath(urlPath: string): string {
  try {
    return decodeURIComponent(urlPath);
  } catch {
    return urlPath;
  }
}

export function serveStatic(webRoot: string, urlPath: string): StaticResponse {
  const absoluteWebRoot = path.resolve(webRoot);
  const decodedPath = safeDecodeUrlPath(urlPath);
  const normalizedPath = decodedPath === '/' ? '/index.html' : decodedPath;
  const safeRelative = normalizedPath.replace(/^\/+/, '');
  const candidatePath = path.resolve(absoluteWebRoot, safeRelative);

  if (!candidatePath.startsWith(absoluteWebRoot)) {
    return {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: Buffer.from('Forbidden'),
    };
  }

  if (!fs.existsSync(candidatePath) || fs.statSync(candidatePath).isDirectory()) {
    const indexPath = path.join(absoluteWebRoot, 'index.html');
    if (!fs.existsSync(indexPath)) {
      return {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: Buffer.from('Not Found'),
      };
    }
    return {
      status: 200,
      headers: { 'Content-Type': MIME_TYPES['.html'] },
      body: fs.readFileSync(indexPath),
    };
  }

  const ext = path.extname(candidatePath).toLowerCase();
  return {
    status: 200,
    headers: {
      'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
    },
    body: fs.readFileSync(candidatePath),
  };
}
