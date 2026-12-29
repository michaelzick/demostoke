import { beforeEach, describe, expect, it, vi } from "vitest";

type Call = [method: string, ...args: unknown[]];
type Result = { data: unknown; error: unknown; count?: number };

const harness = vi.hoisted(() => ({
  requests: [] as Call[][],
  respond: (() => ({ data: [], error: null })) as (calls: Call[]) => Result,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const calls: Call[] = [];
      harness.requests.push(calls);
      const builder: unknown = new Proxy({}, {
        get: (_target, method: string) =>
          method === "then"
            ? (resolve: (value: Result) => unknown, reject: (error: unknown) => unknown) =>
              Promise.resolve(harness.respond(calls)).then(resolve, reject)
            : (...args: unknown[]) => {
              calls.push([method, ...args]);
              return builder;
            },
      });
      return builder;
    },
  },
}));

import {
  fetchAllPublicEquipment,
  fetchEquipmentForEditing,
  fetchPublicEquipmentById,
  fetchPublicEquipmentBySlug,
  fetchRelatedGear,
  fetchSimilarGear,
  selectRelatedGear,
} from "@/services/equipment/publicEquipmentQueries";

const row = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  user_id: "owner",
  name: `Board ${id}`,
  category: "surfboards",
  location_lat: 34,
  location_lng: -118.5,
  status: "available",
  visible_on_map: true,
  profiles: { name: "Surf Shop", avatar_url: null, is_hidden: false },
  equipment_images: [],
  ...overrides,
});

const argsOf = (calls: Call[], method: string) =>
  calls.filter(([name]) => name === method).map(([, ...args]) => args);

const expectPublicFilters = (calls: Call[]) =>
  expect(argsOf(calls, "eq")).toEqual(expect.arrayContaining([
    ["status", "available"],
    ["visible_on_map", true],
    ["profiles.is_hidden", false],
  ]));

describe("public equipment queries", () => {
  beforeEach(() => {
    harness.requests.length = 0;
    harness.respond = () => ({ data: [], error: null });
  });

  it("reads every catalog page in a stable order without hidden owners", async () => {
    harness.respond = (calls) => {
      const [from] = argsOf(calls, "range")[0] as [number];
      return { data: [row(`page-${from}`)], error: null, count: 1910 };
    };

    expect((await fetchAllPublicEquipment()).map(({ id }) => id)).toEqual(["page-0", "page-1000"]);
    expect(harness.requests).toHaveLength(2);
    for (const calls of harness.requests) {
      expect(argsOf(calls, "order")).toEqual([["id"]]);
      expectPublicFilters(calls);
    }
  });

  it("fails instead of returning a partial catalog", async () => {
    harness.respond = (calls) =>
      argsOf(calls, "range")[0][0] === 0
        ? { data: [row("a")], error: null, count: 1500 }
        : { data: null, error: new Error("offline") };
    await expect(fetchAllPublicEquipment()).rejects.toThrow("offline");
  });

  it("loads one public listing by id with its primary image first", async () => {
    harness.respond = () => ({
      data: row("a", {
        equipment_images: [
          { image_url: "https://x.test/2.jpg", display_order: 0, is_primary: false },
          { image_url: "https://x.test/1.jpg", display_order: 1, is_primary: true },
        ],
      }),
      error: null,
    });
    const gear = await fetchPublicEquipmentById("a");
    expect(gear).toMatchObject({ id: "a", user_id: "owner", image_url: "https://x.test/1.jpg" });
    expect(harness.requests).toHaveLength(1);
    expectPublicFilters(harness.requests[0]);
  });

  it("lets the edit form open gear hidden from the map", async () => {
    harness.respond = () => ({ data: row("a", { visible_on_map: false }), error: null });
    expect(await fetchEquipmentForEditing("a")).toMatchObject({ id: "a", visible_on_map: false });
    expect(argsOf(harness.requests[0], "eq")).toEqual([["id", "a"]]);
  });

  it("prefers an exact slug and respects the owner", async () => {
    harness.respond = () => ({
      data: [
        row("long", { name: "Blue Fish Pro" }),
        row("other", { name: "Blue Fish", profiles: { name: "Other Shop" } }),
        row("exact", { name: "Blue Fish" }),
      ],
      error: null,
    });
    expect((await fetchPublicEquipmentBySlug("surfboards", "blue-fish", "surf-shop"))?.id).toBe("exact");
    expect(await fetchPublicEquipmentBySlug("surfboards", "blue-fish", "nobody")).toBeNull();
  });

  it("finds three distinct nearby listings and loads only those in full", async () => {
    const rows = [
      row("far", { location_lat: 34.7, location_lng: -119.3 }),
      row("same-name", { name: "Current" }),
      row("1"),
      row("1b", { name: "Board 1" }),
      row("2"),
      row("3"),
      row("4"),
    ];
    harness.respond = (calls) => {
      const ids = argsOf(calls, "in")[0]?.[1] as string[] | undefined;
      return { data: ids ? rows.filter(({ id }) => ids.includes(id)).reverse() : rows, error: null };
    };

    const similar = await fetchSimilarGear({
      category: "surfboards", excludeId: "current", excludeName: "Current", lat: 34, lng: -118.5,
    });
    expect(similar.map(({ id }) => id)).toEqual(["1", "2", "3"]);
    expect(harness.requests).toHaveLength(2);
    expectPublicFilters(harness.requests[0]);
    expect(argsOf(harness.requests[0], "gte").map(([column]) => column)).toEqual(["location_lat", "location_lng"]);
  });

  it("ranks category matches above name matches and falls back to the post category", () => {
    const items = [
      { id: "name", name: "Stockli Wax", category: "surfboards" },
      { id: "ski", name: "Stormrider", category: "skis" },
    ];
    expect(selectRelatedGear(items, ["skis", "stockli"]).map(({ id }) => id)).toEqual(["ski", "name"]);
    expect(selectRelatedGear(items, ["nothing"], "Skis").map(({ id }) => id)).toEqual(["ski"]);
  });

  it("escapes wildcards in blog tags before searching names", async () => {
    await fetchRelatedGear(["100%_wax"]);
    const patterns = harness.requests.flatMap((calls) => argsOf(calls, "ilike"));
    expect(patterns).toEqual([["name", "%100\\%\\_wax%"]]);
  });
});
