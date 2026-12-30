declare module 'next-pwa' {
  import type { NextConfig } from 'next';
  import type { GenerateSWOptions } from 'workbox-build';

  export default function nextPwa(options: Pick<GenerateSWOptions, 'runtimeCaching'> & { dest: string; disable?: boolean }): (config: NextConfig) => NextConfig;
}

declare module 'next-pwa/cache.js' {
  import type { GenerateSWOptions } from 'workbox-build';

  const runtimeCaching: NonNullable<GenerateSWOptions['runtimeCaching']>;
  export default runtimeCaching;
}
