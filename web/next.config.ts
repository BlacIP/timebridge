import path from 'node:path';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import type { NextConfig } from 'next';

// Production: a static export (web/out) that the Node server in worker/
// serves next to the API, so the app works offline and needs no Next server.
// `next dev`: the API calls are proxied to the local API server instead.
const API_DEV = process.env.API_DEV_URL || 'http://localhost:8787';

export default function config(phase: string): NextConfig {
  const base: NextConfig = {
    reactStrictMode: true,
    poweredByHeader: false,
    turbopack: { root: path.join(__dirname, '..') },
  };
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    return {
      ...base,
      async rewrites() {
        return ['/api/:path*', '/cal/:path*', '/ics'].map((source) => ({ source, destination: `${API_DEV}${source}` }));
      },
    };
  }
  return { ...base, output: 'export', images: { unoptimized: true } };
}
