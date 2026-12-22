/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  output: 'export',
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

module.exports = nextConfig;
