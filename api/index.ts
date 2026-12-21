import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from '../server/app.ts';

function restoreApiUrl(req: IncomingMessage) {
  const rawUrl = req.url || '/';
  const qIdx = rawUrl.indexOf('?');
  const pathname = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  const search = qIdx >= 0 ? rawUrl.slice(qIdx + 1) : '';

  if (pathname === '/api/index' || pathname === '/api/index.ts') {
    const params = new URLSearchParams(search);
    const rewrittenPath = params.get('__vercel_path');
    if (rewrittenPath !== null) {
      params.delete('__vercel_path');
      const cleanedPath = rewrittenPath.replace(/^\/+/, '');
      const restQuery = params.toString();
      req.url = `/api/${cleanedPath}${restQuery ? `?${restQuery}` : ''}`;
    }
  }
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  restoreApiUrl(req);
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
