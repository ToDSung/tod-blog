const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  output: 'export',
  transpilePackages: ['@tod-workspace/ui'],
  agentRules: false,
  devIndicators: false,
  experimental: {
    agentUpgrade: false,
  },
};

module.exports = phase =>
  phase === PHASE_DEVELOPMENT_SERVER
    ? {
        ...nextConfig,
        // An export has no route handlers, and only `next dev` needs `route.dev.ts`.
        output: undefined,
        pageExtensions: ['dev.ts', 'tsx'],
        // It would create a second client, whose restored edits could overwrite newer ones.
        reactStrictMode: false,
      }
    : nextConfig;
