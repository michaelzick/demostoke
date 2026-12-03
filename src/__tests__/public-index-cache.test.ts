import { afterEach, expect, it, vi } from 'vitest';
import { readPublicIndex } from '@/lib/server/index-cache';

afterEach(() => vi.unstubAllGlobals());

it('reuses successful public responses only within the same deployment', async () => {
  const entries = new Map<string, Response>();
  vi.stubGlobal('caches', { open: async (name: string) => ({
    match: async (key: string) => entries.get(name + key)?.clone(),
    put: async (key: string, response: Response) => { entries.set(name + key, response); },
  }) });
  const key = new URL('https://www.demostoke.com/sitemap.xml');
  const load = vi.fn(async () => new Response('<urlset/>'));
  const pending: Promise<void>[] = [];
  const read = (version: string) => readPublicIndex(version, key, 3600, load, (work) => pending.push(work));
  expect((await read('preview')).headers.get('cache-control')).toBe('public, max-age=3600');
  await Promise.all(pending);
  const cached = entries.get('demostoke-public-preview' + key.href)!;
  cached.headers.set('Cache-Control', 'public, max-age=14400');
  cached.headers.set('Age', '20');
  const hit = await read('preview');
  expect(hit.headers.get('cache-control')).toBe('public, max-age=3600');
  expect(hit.headers.get('Age')).toBe('20');
  expect(await hit.text()).toBe('<urlset/>');
  expect(load).toHaveBeenCalledTimes(1);
  await read('production');
  expect(load).toHaveBeenCalledTimes(2);
});

it('leaves retryable errors and responses containing cookies out of the cache', async () => {
  const put = vi.fn();
  vi.stubGlobal('caches', { open: async () => ({ match: async () => undefined, put }) });
  const key = new URL('https://www.demostoke.com/sitemap.xml');
  for (const init of [{ status: 503 }, { headers: { 'Set-Cookie': 'test=1' } }]) {
    await readPublicIndex('version', key, 3600, async () => new Response(null, init), vi.fn());
  }
  expect(put).not.toHaveBeenCalled();
});

it('serves fresh data if the cache is unavailable', async () => {
  vi.stubGlobal('caches', { open: async () => { throw new Error('Cache unavailable'); } });
  const key = new URL('https://www.demostoke.com/sitemap.xml');
  const result = await readPublicIndex('version', key, 3600, async () => new Response('fresh'), vi.fn());
  expect(await result.text()).toBe('fresh');
});
