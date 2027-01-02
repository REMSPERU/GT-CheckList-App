import type { NextConfig } from 'next';
import path from 'node:path';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: { position: 'bottom-right' },
  serverExternalPackages: ['@napi-rs/canvas'],
  outputFileTracingIncludes: {
    '/api/admin/activos/{report,qr}': [
      './node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf',
      './node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf',
      './node_modules/pdfjs-dist/standard_fonts/LICENSE_LIBERATION',
    ],
  },
  turbopack: {
    root: path.resolve(__dirname, '..'),
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/**',
      },
      {
        protocol: 'https',
        hostname: 'encrypted-tbn0.gstatic.com',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'placehold.co',
      },
      {
        protocol: 'https',
        hostname: 'static.wixstatic.com',
      },
    ],
  },
};

export default nextConfig;
