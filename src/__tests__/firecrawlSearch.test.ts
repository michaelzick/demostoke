// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  searchImages,
  searchWeb,
  SearchUnavailableError,
} from "../../supabase/functions/_shared/firecrawlSearch";
import { loadEdgeFunction } from "./helpers/loadEdgeFunction";

const imagePayload = (count = 1) => ({
  success: true,
  data: {
    images: Array.from({ length: count }, (_, index) => ({
      title: `Burton Custom ${index}`,
      imageUrl: `https://images.example.com/custom-${index}.jpg`,
      imageWidth: 1600,
      imageHeight: 1000,
      url: "https://burton.example.com/custom",
      position: index + 1,
    })),
  },
});

const post = (body: unknown, token: string | null = "valid-token") =>
  new Request("https://local.test/", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body),
  });

const publicDns = async (_host: string, type: string) => (type === "A" ? ["93.184.215.14"] : []);

function clientMock({ signedIn = true, admin = false } = {}) {
  const inserted: unknown[] = [];
  const query: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) => resolve({ count: 0, data: [], error: null }),
  };
  for (const method of ["select", "eq", "limit"]) query[method] = vi.fn(() => query);
  query.maybeSingle = vi.fn(async () => ({ data: admin ? { id: "role" } : null, error: null }));
  query.insert = vi.fn((rows: unknown[]) => {
    inserted.push(...rows);
    return { select: async () => ({ data: rows, error: null }) };
  });
  const client = {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: signedIn ? { id: "user" } : null }, error: null })),
    },
    from: vi.fn(() => query),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  };
  return { inserted, createClient: vi.fn(() => client) };
}

describe("Firecrawl search", () => {
  it("maps image results to the shape the gear filters expect", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(imagePayload()));
    const results = await searchImages("burton custom", { apiKey: "key", limit: 500, fetcher });

    expect(results).toEqual([{
      url: "https://images.example.com/custom-0.jpg",
      thumbnail: "https://images.example.com/custom-0.jpg",
      title: "Burton Custom 0",
      source: "burton.example.com",
      width: 1600,
      height: 1000,
    }]);
    // The cap keeps one request from spending an unbounded number of credits.
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({
      sources: [{ type: "images" }],
      limit: 30,
    });
  });

  it("maps web results and drops entries without a usable link", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      data: { web: [{ title: "Review", url: "https://a.example/x", description: "Specs" }, { title: "No link" }] },
    }));
    expect(await searchWeb("custom", { apiKey: "key", limit: 5, fetcher })).toEqual([
      { title: "Review", link: "https://a.example/x", snippet: "Specs", displayLink: "a.example" },
    ]);
  });

  it.each([{}, { data: null }, { data: { images: "bad" } }])(
    "treats an unexpected payload as no results",
    async (payload) => {
      const fetcher = vi.fn().mockResolvedValue(Response.json(payload));
      expect(await searchImages("q", { apiKey: "key", limit: 5, fetcher })).toEqual([]);
    },
  );

  it("reports missing configuration, provider errors, and network failures", async () => {
    const fetcher = vi.fn();
    await expect(searchImages("q", { apiKey: undefined, limit: 5, fetcher }))
      .rejects.toBeInstanceOf(SearchUnavailableError);
    expect(fetcher).not.toHaveBeenCalled();

    fetcher.mockResolvedValueOnce(new Response("no credits", { status: 402 }));
    await expect(searchImages("q", { apiKey: "key", limit: 5, fetcher }))
      .rejects.toMatchObject({ status: 402 });

    fetcher.mockRejectedValueOnce(new TypeError("offline"));
    await expect(searchImages("q", { apiKey: "key", limit: 5, fetcher }))
      .rejects.toBeInstanceOf(SearchUnavailableError);
  });
});

describe("search functions", () => {
  it.each(["google-image-search", "google-web-search"])(
    "%s rejects signed-out callers before spending credits",
    async (name) => {
      const fetch = vi.fn();
      const handler = loadEdgeFunction(name, {
        fetch,
        createClient: clientMock({ signedIn: false }).createClient,
      });
      expect((await handler(post({ query: "board" }, null))).status).toBe(401);
      expect((await handler(post({ query: "board" }))).status).toBe(401);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("google-web-search is limited to admins", async () => {
    const fetch = vi.fn().mockImplementation(async () =>
      Response.json({ data: { web: [{ title: "Shop", url: "https://www.shop.example/" }] } })
    );
    const body = { zip: "90405", keywords: ["surfboard"], maxResults: 2 };
    const asUser = loadEdgeFunction("google-web-search", { fetch, createClient: clientMock().createClient });
    expect((await asUser(post(body))).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();

    const asAdmin = loadEdgeFunction("google-web-search", {
      fetch,
      createClient: clientMock({ admin: true }).createClient,
    });
    const response = await asAdmin(post(body));
    expect(response.status).toBe(200);
    expect((await response.json()).results).toHaveLength(1);
  });

  it("google-web-search covers every category within the result limit", async () => {
    const queries: string[] = [];
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { query } = JSON.parse(String(init?.body));
      queries.push(query);
      const category = query.split(" ")[0];
      return Response.json({
        data: {
          web: Array.from({ length: 10 }, (_, i) => ({ title: category, url: `https://${category}-${i}.example/` })),
        },
      });
    });
    const handler = loadEdgeFunction("google-web-search", {
      fetch: fetch as unknown as typeof globalThis.fetch,
      createClient: clientMock({ admin: true }).createClient,
    });
    const keywords = ["surfboard", "snowboard", "ski", "mountain bike"];
    const { results } = await (await handler(post({ zip: "90291", keywords, maxResults: 30 }))).json();

    // One query per category: more would spend extra Firecrawl credits.
    expect(queries).toEqual(keywords.map((keyword) => `${keyword} shop near 90291`));
    expect(results).toHaveLength(30);
    const counts = ["surfboard", "snowboard", "ski", "mountain"].map((category) =>
      results.filter((result: { title: string }) => result.title === category).length
    );
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(7);
  });

  it.each([
    ["Skincare, skirts and skimboards. Surfboards for sale.", ["surfboard"]],
    ["SKI rentals and snowboards", ["snowboard", "ski"]],
    ["Skis, Mountain-Bikes", ["ski", "mountain bike"]],
    ["Surf wax", []],
  ])("site-keyword-check matches whole words in %j", async (html, matchedKeywords) => {
    const handler = loadEdgeFunction("site-keyword-check", {
      fetch: vi.fn().mockResolvedValue(new Response(html)),
      resolveDns: publicDns,
      createClient: clientMock({ admin: true }).createClient,
    });
    const url = "https://shop.example/";
    const response = await handler(post({
      urls: [url],
      keywords: ["surfboard", "snowboard", "ski", "mountain bike"],
    }));
    expect((await response.json()).results).toEqual([{ url, matchedKeywords }]);
  });

  it("site-keyword-check rejects everyone but admins and oversized requests", async () => {
    const fetch = vi.fn();
    const body = { urls: ["https://shop.example/"], keywords: ["ski"] };
    const load = (options: Parameters<typeof clientMock>[0]) =>
      loadEdgeFunction("site-keyword-check", {
        fetch,
        resolveDns: publicDns,
        createClient: clientMock(options).createClient,
      });
    expect((await load({ signedIn: false })(post(body, null))).status).toBe(401);
    expect((await load({ signedIn: false })(post(body))).status).toBe(401);
    expect((await load({})(post(body))).status).toBe(403);
    const tooMany = { ...body, urls: Array.from({ length: 41 }, (_, i) => `https://shop-${i}.example/`) };
    expect((await load({ admin: true })(post(tooMany))).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("site-keyword-check skips private addresses without failing the other sites", async () => {
    const fetch = vi.fn().mockImplementation(async () => new Response("ski rentals"));
    const handler = loadEdgeFunction("site-keyword-check", {
      fetch,
      resolveDns: async (host, type) =>
        type !== "A" ? [] : [host === "internal.example" ? "10.0.0.5" : "93.184.215.14"],
      createClient: clientMock({ admin: true }).createClient,
    });
    const urls = ["https://169.254.169.254/", "https://internal.example/", "http://shop.example/"];
    const { results } = await (await handler(post({ urls, keywords: ["ski"] }))).json();
    expect(results).toEqual([
      { url: urls[0], matchedKeywords: [] },
      { url: urls[1], matchedKeywords: [] },
      { url: urls[2], matchedKeywords: ["ski"] },
    ]);
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual(["https://shop.example/"]);
    expect((await handler(post({ urls: [], keywords: ["ski"] }))).status).toBe(200);
  });

  it("google-image-search returns filtered images to signed-in users", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(imagePayload(20)));
    const handler = loadEdgeFunction("google-image-search", { fetch, createClient: clientMock().createClient });
    const response = await handler(post({ query: "Burton Custom", gearType: "snowboards", count: 10, size: "large" }));
    expect(response.status).toBe(200);
    expect((await response.json()).results).toHaveLength(10);
    expect((await handler(post({ query: "x", count: 5000 }))).status).toBe(400);
  });

  it("google-image-search hides provider details when search is down", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("secret detail", { status: 402 }));
    const handler = loadEdgeFunction("google-image-search", { fetch, createClient: clientMock().createClient });
    const response = await handler(post({ query: "board" }));
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("secret detail");
  });

  it("auto-assign-gear-images searches directly with only its internal secret", async () => {
    const mock = clientMock();
    const fetch = vi.fn(async (url: string | URL | Request) =>
      new URL(String(url)).hostname === "api.firecrawl.dev"
        ? Response.json(imagePayload(5))
        : new Response(null, { headers: { "content-type": "image/jpeg" } })
    );
    const handler = loadEdgeFunction("auto-assign-gear-images", {
      fetch: fetch as unknown as typeof globalThis.fetch,
      createClient: mock.createClient,
    });
    const request = post({ equipment_id: "gear", equipment_name: "Burton Custom", category: "snowboards" }, null);
    request.headers.set("x-internal-secret", "test-AUTO_ASSIGN_INTERNAL_SECRET");
    expect((await handler(request)).status).toBe(200);
    expect(mock.inserted).toHaveLength(3);
    expect(fetch.mock.calls.some(([url]) => String(url).includes("google-image-search"))).toBe(false);
  });
});
