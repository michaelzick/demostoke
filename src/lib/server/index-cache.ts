// The same code can run under next start without Workers bindings.
export async function readPublicIndex(
  version: string | undefined, key: URL, ttl: number,
  load: () => Promise<Response>, waitUntil: (work: Promise<void>) => void,
): Promise<Response> {
  if (!version || typeof caches === 'undefined') return load();
  let cache: Cache;
  try {
    cache = await caches.open('demostoke-public-' + version);
    const hit = await cache.match(key.href);
    if (hit) return hit;
  } catch {
    return load();
  }

  const response = await load();
  if (response.status === 200 && !response.headers.has('set-cookie')) {
    const entry = new Response(response.body, response);
    entry.headers.set('Cache-Control', `public, max-age=${ttl}`);
    waitUntil(cache.put(key.href, entry.clone()).catch(() => {}));
    return entry;
  }
  return response;
}
