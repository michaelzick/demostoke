// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { loadEdgeFunction } from "./helpers/loadEdgeFunction";

const equipment = [
  {
    id: "gear-1",
    name: "Stockli Stormrider",
    category: "skis",
    description: "A stable directional ski with a metal laminate and a confident edge on firm snow.",
    size: "",
    review_count: 0,
    equipment_images: [{ image_url: "https://images.example.com/a.jpg", display_order: 0, is_primary: true }],
  },
];

const draftJson = (words: number) =>
  JSON.stringify({
    title: "Stockli Stormrider Review",
    excerpt: "A clear look at a stable ski.",
    content: `<p>${Array.from({ length: words }, () => "carve").join(" ")}</p>`,
    tags: ["gear reviews"],
  });

function setup(completions: string[], { imageStatus = 200 } = {}) {
  const inserted: Record<string, Record<string, unknown>[]> = {};
  const createClient = vi.fn(() => ({
    from: (table: string) => {
      const result = () => {
        if (table === "equipment") return { data: equipment, count: equipment.length, error: null };
        return { data: [], error: null };
      };
      const query: Record<string, unknown> = {
        then: (resolve: (value: unknown) => unknown) => resolve(result()),
        maybeSingle: async () => ({
          data: { enabled: true, cron_secret: "cron", draft_owner_user_id: "admin" },
          error: null,
        }),
        single: async () => ({ data: { id: "post-1", slug: "slug", title: "Title" }, error: null }),
        insert: (row: Record<string, unknown>) => {
          (inserted[table] ??= []).push(row);
          return query;
        },
      };
      for (const method of ["select", "eq", "in", "not", "order", "range", "limit", "update"]) {
        query[method] = () => query;
      }
      return query;
    },
  }));

  const prompts: { role: string; content: string }[][] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const { hostname } = new URL(input instanceof Request ? input.url : input);
    if (hostname === "api.openai.com") {
      prompts.push(JSON.parse(String(init?.body)).messages);
      return Response.json({ choices: [{ message: { content: completions[prompts.length - 1] } }] });
    }
    if (hostname === "api.firecrawl.dev") {
      return JSON.parse(String(init?.body)).sources[0].type === "web"
        ? Response.json({ data: { web: [{ title: "Specs", url: "https://a.example/" }] } })
        : Response.json({
          data: {
            images: [{
              title: "Stormrider",
              imageUrl: "https://images.example.com/hero.jpg",
              imageWidth: 1600,
              imageHeight: 1000,
              url: "https://a.example/",
            }],
          },
        });
    }
    return new Response("image", { status: imageStatus, headers: { "content-type": "image/jpeg" } });
  });

  const handler = loadEdgeFunction("generate-gear-review-blog-draft", {
    fetch: fetch as unknown as typeof globalThis.fetch,
    createClient,
    resolveDns: async (_host, type) => (type === "A" ? ["93.184.215.14"] : []),
  });
  const run = (body: unknown = { source: "cron" }, secret = "cron") =>
    handler(new Request("https://local.test", {
      method: "POST",
      headers: { "x-cron-secret": secret },
      body: JSON.stringify(body),
    }));
  return { run, fetch, prompts, inserted };
}

describe("generate-gear-review-blog-draft", () => {
  it("repairs an overlong draft instead of discarding it", async () => {
    const { run, prompts, inserted } = setup([draftJson(1600), draftJson(1200)]);
    const response = await run();

    expect(await response.json()).toMatchObject({ status: "created", blogPostId: "post-1" });
    expect(prompts).toHaveLength(2);
    expect(prompts[1].slice(-1)[0]?.content).toMatch(/16\d\d visible words/);
    expect(inserted.blog_posts).toHaveLength(1);
    expect(inserted.blog_posts[0]).toMatchObject({ status: "draft", hero_image: "https://images.example.com/hero.jpg" });
    expect(inserted.gear_review_blog_generation_runs[0]).toMatchObject({ status: "success", source: "cron" });
  });

  it("asks again when the model returns malformed output", async () => {
    const { run, prompts } = setup(["not json", draftJson(1200)]);
    expect((await run()).status).toBe(200);
    expect(prompts).toHaveLength(2);
  });

  it("does not save a draft that still breaks a rule after one repair", async () => {
    const { run, prompts, inserted } = setup([draftJson(1600), draftJson(1600)]);
    await run();
    expect(prompts).toHaveLength(2);
    expect(inserted.blog_posts).toBeUndefined();
  });

  it("skips images that do not load before paying for a draft", async () => {
    const { run, prompts, inserted } = setup([draftJson(1200)], { imageStatus: 404 });
    await run();
    expect(prompts).toHaveLength(0);
    expect(inserted.blog_posts).toBeUndefined();
  });

  it("writes nothing on a dry run", async () => {
    const { run, inserted } = setup([draftJson(1200)]);
    expect(await (await run({ source: "manual", dryRun: true })).json()).toMatchObject({ status: "created" });
    expect(inserted).toEqual({});
  });

  it("rejects a wrong cron secret before any paid call", async () => {
    const { run, fetch } = setup([]);
    expect((await run({}, "wrong")).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });
});
