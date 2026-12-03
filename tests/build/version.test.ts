import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveVersion } from '../../scripts/version';
import { versionLabel } from '../../src/version';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const NOW = new Date('2026-12-01T23:30:00Z');

describe('version', () => {
  it('a production build has the production version', () => {
    expect(resolveVersion({ version: '1.0.0', devVersion: '0.4.2' }, 'production', NOW))
      .toEqual({ version: '1.0.0', channel: 'production', buildDate: '2026-12-01', buildTime: '23:30' });
  });

  it('a development build has the development version', () => {
    expect(resolveVersion({ version: '1.0.0', devVersion: '0.4.2' }, 'development', NOW))
      .toEqual({ version: '0.4.2', channel: 'development', buildDate: '2026-12-01', buildTime: '23:30' });
  });

  it.each(['1.0.0', '1.2.3', '0.1', 'v0.1.0', '', undefined])('a development version of %j is refused', (devVersion) => {
    expect(() => resolveVersion({ version: '1.0.0', devVersion }, 'development', NOW)).toThrow('devVersion');
  });

  it.each(['0.9.0', '1.0', '', undefined])('a production version of %j is refused', (version) => {
    expect(() => resolveVersion({ version, devVersion: '0.1.0' }, 'production', NOW)).toThrow('version');
  });

  it('an unknown channel is refused', () => {
    expect(() => resolveVersion({ version: '1.0.0', devVersion: '0.1.0' }, 'prod', NOW)).toThrow('SSC_CHANNEL');
  });

  it('package.json has valid versions, and package-lock.json has the same one', () => {
    expect(resolveVersion(pkg, 'production', NOW).version).toBe(pkg.version);
    expect(resolveVersion(pkg, 'development', NOW).version).toBe(pkg.devVersion);
    expect([lock.version, lock.packages[''].version]).toEqual([pkg.version, pkg.version]);
  });

  it('the label marks development builds only', () => {
    expect(versionLabel({ version: '0.4.2', channel: 'development', buildDate: '2026-12-01', buildTime: '23:30' })).toBe('v0.4.2-dev');
    expect(versionLabel({ version: '1.0.0', channel: 'production', buildDate: '2026-12-01', buildTime: '23:30' })).toBe('v1.0.0');
  });

  it.each([
    ['build', 'production', () => pkg.version],
    ['build:dev', 'development', () => pkg.devVersion],
  ])('npm run %s puts the %s version into the bundle', (script, channel, version) => {
    const out = mkdtempSync(join(tmpdir(), 'ssc-version-'));
    try {
      const env: NodeJS.ProcessEnv = { ...process.env };
      delete env.SSC_CHANNEL;
      // vitest sets NODE_ENV=test; a build from a shell has none.
      delete env.NODE_ENV;
      const run = spawnSync('npm', ['run', script, '--', '--outDir', out, '--emptyOutDir'], { env, encoding: 'utf8' });
      expect(run.status, run.stderr).toBe(0);
      const js = readdirSync(join(out, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(out, 'assets', f), 'utf8')).join('\n');
      const info = /\{\s*version:\s*["'`]([^"'`]+)["'`],\s*channel:\s*["'`](\w+)["'`],\s*buildDate:\s*["'`](\d{4}-\d\d-\d\d)["'`],\s*buildTime:\s*["'`](\d\d:\d\d)["'`]\s*\}/.exec(js);
      expect(info?.slice(1, 3)).toEqual([version(), channel]);
    } finally { rmSync(out, { recursive: true, force: true }); }
  }, 120_000);
});
