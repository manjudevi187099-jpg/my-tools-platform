/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },

  webpack: (config: any, { isServer }: any) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
        os: false,
      };
    }

    if (!config.resolve.alias) {
      config.resolve.alias = {};
    }
    config.resolve.alias.canvas = false;

    return config;
  },

  turbopack: {
    resolveAlias: {
      canvas: './src/lib/empty-canvas.js',
      'onnxruntime-web/webgpu': 'onnxruntime-web',
    },
  },
};

export default nextConfig;