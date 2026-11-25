import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const TYPES: Record<string, string> = { '.html': 'text/html', '.mol': 'text/plain', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

/** `vite preview` only serves dist/. The host contract page and its fixture live outside it, so serve them for e2e. */
function serveHostPage(): Plugin {
  return {
    name: 'ssc-serve-host-page',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0]);
        const roots: Array<[string, string]> = [['/dev/', join(process.cwd(), 'dev')], ['/tests/fixtures/', join(process.cwd(), 'tests', 'fixtures')]];
        const hit = roots.find(([prefix]) => url.startsWith(prefix));
        if (!hit) return next();
        const file = resolve(hit[1], url.slice(hit[0].length));
        if (!file.startsWith(hit[1] + sep) || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({ base: './', plugins: [react(), serveHostPage()] });
