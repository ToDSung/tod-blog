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

module.exports = nextConfig;
