/** @type {import("next").NextConfig} */
const nextConfig = {
  experimental: {
    agentUpgrade: "security",
  },
  async redirects() {
    return [
      {
        source: "/portal/dashboard",
        destination: "/portal",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
