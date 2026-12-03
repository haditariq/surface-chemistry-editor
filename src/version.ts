/** buildDate (YYYY-MM-DD) and buildTime (HH:MM) are in UTC. */
export interface VersionInfo { version: string; channel: 'production' | 'development'; buildDate: string; buildTime: string }

/** Set when the editor is built (see vite.config.ts). */
declare const __SSC_VERSION__: VersionInfo;

export const buildInfo = (): VersionInfo => __SSC_VERSION__;

export const versionLabel = ({ version, channel }: VersionInfo): string => `v${version}${channel === 'development' ? '-dev' : ''}`;
