import type { NextConfig } from 'next';
import { loadNextEnvironment } from './scripts/next-env.mjs';

import { publicResponseHeaders } from './scripts/public-headers.mjs';

const { target, supabaseUrl, publishableKey } = loadNextEnvironment();
const privateRoutes = [
  '/auth/:path*', '/profile', '/admin', '/widget', '/my-gear', '/edit-gear/:path*',
  '/analytics', '/bookings', '/private-party/:path*', '/blog/create', '/blog/drafts',
  '/blog/edit/:path*', '/blog/preview/:path*', '/list-your-gear/add-gear-form',
  '/list-your-gear/lightspeed-pos', '/api/gear/search',
];

const config: NextConfig = {
  env: {
    NEXT_PUBLIC_DEMOSTOKE_TARGET: target,
    NEXT_PUBLIC_ENABLE_THEME_FLICKER_FIX: process.env.NEXT_PUBLIC_ENABLE_THEME_FLICKER_FIX ?? "true",
    NEXT_PUBLIC_USE_SHOP_GEAR_FEED: process.env.NEXT_PUBLIC_USE_SHOP_GEAR_FEED ?? "false",
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
  },
  poweredByHeader: false,
  htmlLimitedBots: /.*/,
  async headers() {
    const noindex = { key: 'X-Robots-Tag', value: 'noindex, follow' };
    return [
      {
        source: '/:path*',
        headers: publicResponseHeaders(target, supabaseUrl),
      },
      ...privateRoutes.map((source) => ({
        source,
        headers: [noindex, { key: 'Cache-Control', value: 'private, no-store' }],
      })),
    ];
  },
};
export default config;
