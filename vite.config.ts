import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolveVersion } from './scripts/version';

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

// The dev server is always a development version; a build is one only with SSC_CHANNEL=development.
export default defineConfig(({ command }) => {
  const channel = command === 'serve' ? 'development' : process.env.SSC_CHANNEL || 'production';
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  return {
    base: './',
    plugins: [react(), serveHostPage()],
    define: { __SSC_VERSION__: JSON.stringify(resolveVersion(pkg, channel, new Date())) },
  };
});
