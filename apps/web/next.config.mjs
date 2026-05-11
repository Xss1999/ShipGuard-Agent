const API_BASE = process.env.SHIPGUARD_API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001";

const nextConfig = {
  typedRoutes: true,
  transpilePackages: ["@shipguard/shared"],
  typescript: {
    ignoreBuildErrors: true
  },
  experimental: {
    cpus: 1,
    workerThreads: false
  },
  async rewrites() {
    return [
      {
        source: "/webhooks/:path*",
        destination: `${API_BASE}/webhooks/:path*`,
      },
    ];
  },
};

export default nextConfig;
