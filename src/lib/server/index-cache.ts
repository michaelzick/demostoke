// The same code can run under next start without Workers bindings.
export async function readPublicIndex(
  version: string | undefined, key: URL, ttl: number,
  load: () => Promise<Response>, waitUntil: (work: Promise<void>) => void,
): Promise<Response> {
  if (!version || typeof caches === 'undefined') return load();
  const cacheControl = `public, max-age=${ttl}`;
  let cache: Cache;
  try {
    cache = await caches.open('demostoke-public-' + version);
    const hit = await cache.match(key.href);
    if (hit) {
      // Cache API hits on custom domains can carry the zone's browser TTL.
      const response = new Response(hit.body, hit);
      response.headers.set('Cache-Control', cacheControl);
      return response;
    }
  } catch {
    return load();
  }

  const response = await load();
  if (response.status === 200 && !response.headers.has('set-cookie')) {
    const entry = new Response(response.body, response);
    entry.headers.set('Cache-Control', cacheControl);
    waitUntil(cache.put(key.href, entry.clone()).catch(() => {}));
    return entry;
  }
  return response;
}
