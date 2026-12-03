import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

// The e2e server runs `npm run build`, which is a production build.
test('shows its version, and the API has it too', async ({ page }) => {
  await page.goto('/index.html');
  const label = page.getByTestId('version');
  await expect(label).toHaveText(`v${pkg.version}`);
  await expect(label).toHaveAttribute('title', /^Surface Chemistry Editor 1\.0\.0, built \d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  const info = await page.evaluate(() => window.surfaceEditor!.version);
  expect(info).toMatchObject({ version: pkg.version, channel: 'production' });
});

// Like Ketcher's About button: version and build date in a small dialog, closed with OK.
test('the About button shows the version and build date', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => !!window.surfaceEditor);
  await page.getByRole('button', { name: 'About' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Surface Chemistry Editor', { exact: true })).toBeVisible();
  await expect(dialog.getByTestId('about-version')).toHaveText(`Version ${pkg.version}`);
  await expect(dialog.getByTestId('about-build')).toHaveText(/^Build at \d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  await expect(dialog.getByTestId('about-channel')).toHaveText('Production build');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
