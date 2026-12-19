import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // API calls go through app/api/[...path] (a runtime proxy to the NestJS API) so API_URL can be set at deploy time.
};

export default nextConfig;
