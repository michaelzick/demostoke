export function publicResponseHeaders(target, supabaseUrl) {
  const supabaseOrigin = new URL(supabaseUrl).origin;

  return [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Content-Security-Policy', value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://cdn.mxpnl.com https://*.mapbox.com https://www.google.com https://www.gstatic.com https://static.cloudflareinsights.com blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https: http:",
      "media-src 'self' https: http:",
      `connect-src 'self' ${supabaseOrigin} https://api-js.mixpanel.com https://api.mixpanel.com https://www.google.com https://*.google-analytics.com https://google-analytics.com https://www.googletagmanager.com https://analytics.google.com https://*.mapbox.com https://cloudflareinsights.com`,
      "worker-src 'self' blob:",
      "child-src 'self' blob: https://www.google.com https://recaptcha.google.com https://www.youtube.com",
      "frame-src 'self' https://www.google.com https://recaptcha.google.com https://www.youtube.com",
      "frame-ancestors 'none'",
    ].join('; ') },
    ...(target === 'preview' ? [{ key: 'X-Robots-Tag', value: 'noindex, follow' }] : []),
  ];
}
