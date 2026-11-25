import { defineConfig } from '@playwright/test';

// Own server on 5191 (the dev server on 5180 is left alone). `vite preview` serves the built dist/,
// and a small plugin in vite.config.ts also serves dev/host.html and the molfile fixtures.
export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://localhost:5191' },
  webServer: {
    command: 'npm run build && npx vite preview --port 5191 --strictPort',
    url: 'http://localhost:5191/index.html',
    reuseExistingServer: false,
  },
});
