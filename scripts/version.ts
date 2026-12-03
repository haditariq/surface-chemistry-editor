import type { VersionInfo } from '../src/version';

/**
 * The version that a build gets. Production builds use `version` from package.json, development builds
 * (the dev server and `npm run build:dev`) use `devVersion`, which stays below 1.
 */
export function resolveVersion(pkg: { version?: string; devVersion?: string }, channel: string, now: Date): VersionInfo {
  if (channel !== 'production' && channel !== 'development') {
    throw new Error(`SSC_CHANNEL must be production or development, not "${channel}"`);
  }
  const version = (channel === 'production' ? pkg.version : pkg.devVersion) ?? '';
  if (channel === 'production' && !/^[1-9]\d*\.\d+\.\d+$/.test(version)) {
    throw new Error(`version in package.json must be 1.0.0 or higher, not "${version}"`);
  }
  if (channel === 'development' && !/^0\.\d+\.\d+$/.test(version)) {
    throw new Error(`devVersion in package.json must be below 1 (0.x.y), not "${version}"`);
  }
  return { version, channel, buildDate: now.toISOString().slice(0, 10), buildTime: now.toISOString().slice(11, 16) };
}
