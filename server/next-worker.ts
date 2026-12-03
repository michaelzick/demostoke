import type { ExecutionContext } from '@cloudflare/workers-types';
import { PUBLIC_SITE_URL } from '../src/lib/seo/publicMetadata.js';
import { readPublicIndex } from '../src/lib/server/index-cache';

export default {
  async fetch(request: Request, env: CloudflareEnv, context: ExecutionContext) {
    const url = new URL(request.url);
    if (url.hostname === 'demostoke.com') {
      const canonical = new URL(PUBLIC_SITE_URL);
      canonical.pathname = url.pathname;
      canonical.search = url.search;
      return Response.redirect(canonical, 301);
    }

    if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname.startsWith('/_next/static/')) {
      return env.ASSETS.fetch(request);
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === '/sitemap.xml') {
      // Discovery output is independent of the visitor, cookies, and tracking parameters.
      const key = new URL('/sitemap.xml', url.origin);
      const response = await readPublicIndex(env.CF_VERSION_METADATA?.id, key, 3600,
        () => render(new Request(key), env, context), (work) => context.waitUntil(work));
      return request.method === 'HEAD' ? new Response(null, response) : response;
    }
    return render(request, env, context);
  },
};

async function render(request: Request, env: CloudflareEnv, context: ExecutionContext) {
  const { default: openNext } = await import('../.open-next/worker.js');
  let dependencyFailed = false;
  const response: Response = await openNext.fetch(request, {
    ...env,
    reportCatalogFailure() { dependencyFailed = true; },
  }, context);

  if (dependencyFailed && response.status >= 500) {
    const headers = new Headers(response.headers);
    headers.set('Retry-After', '60');
    headers.set('Cache-Control', 'no-store');
    return new Response(response.body, { status: 503, headers });
  }

  return response;
}
