import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_SCENARIOS_SHOW_DRAFTS: process.env.SCENARIOS_SHOW_DRAFTS || '',
    SCENARIOS_SHOW_DRAFTS: process.env.SCENARIOS_SHOW_DRAFTS || ''
  },
  eslint: {
    ignoreDuringBuilds: true
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff'
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin'
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY'
          },
          {
            key: 'Permissions-Policy',
            value: 'microphone=(self), camera=()'
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains'
          },
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://*.supabase.co wss://*.supabase.co; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
          }
        ]
      }
    ];
  },
  async redirects() {
    return [
      {
        source: '/studio',
        destination: '/practice',
        permanent: true
      },
      {
        source: '/norsk',
        destination: '/',
        permanent: true
      },
      {
        source: '/norsk/:path*',
        destination: '/',
        permanent: true
      }
    ];
  }
};

export default nextConfig;
