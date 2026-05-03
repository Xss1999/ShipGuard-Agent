const nextConfig = {
  typedRoutes: true,
  transpilePackages: ["@shipguard/shared"],
  typescript: {
    ignoreBuildErrors: true
  },
  experimental: {
    cpus: 1,
    workerThreads: false
  }
};

export default nextConfig;
