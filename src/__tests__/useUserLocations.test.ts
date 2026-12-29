import { beforeEach, describe, expect, it, vi } from "vitest";

type Call = [method: string, ...args: unknown[]];

const harness = vi.hoisted(() => ({
  requests: {} as Record<string, unknown[][]>,
  data: {} as Record<string, { data: unknown; error: unknown }>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const calls: Call[] = [];
      harness.requests[table] = calls;
      const builder: unknown = new Proxy({}, {
        get: (_target, method: string) =>
          method === "then"
            ? (resolve: (value: unknown) => unknown) => Promise.resolve(harness.data[table]).then(resolve)
            : (...args: unknown[]) => {
              calls.push([method, ...args]);
              return builder;
            },
      });
      return builder;
    },
  },
}));

import { fetchUserLocations } from "@/hooks/useUserLocations";

const owner = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  name: `Shop ${id}`,
  address: "1 Beach Rd",
  location_lat: 34,
  location_lng: -118.5,
  avatar_url: null,
  equipment: [{ category: "surfboards" }],
  ...overrides,
});

describe("fetchUserLocations", () => {
  beforeEach(() => {
    harness.requests = {};
    harness.data = { user_roles: { data: [], error: null } };
  });

  it("queries owners rather than listings, so the row cap cannot drop shops", async () => {
    harness.data.profiles = { data: [owner("a")], error: null };
    await fetchUserLocations();
    expect(harness.requests.equipment).toBeUndefined();
    expect(harness.requests.profiles).toEqual(expect.arrayContaining([
      ["eq", "is_hidden", false],
      ["eq", "equipment.visible_on_map", true],
      ["eq", "equipment.status", "available"],
    ]));
  });

  it("returns one location per mappable owner with unique categories and roles", async () => {
    harness.data.profiles = {
      data: [
        owner("a", { equipment: [{ category: "surfboards" }, { category: "skis" }, { category: "surfboards" }] }),
        owner("no-address", { address: null }),
        owner("no-coordinates", { location_lat: null }),
      ],
      error: null,
    };
    harness.data.user_roles = { data: [{ user_id: "a", display_role: "builder" }], error: null };

    expect(await fetchUserLocations()).toEqual([
      expect.objectContaining({ id: "a", role: "builder", equipment_categories: ["surfboards", "skis"] }),
    ]);
  });

  it("surfaces query failures", async () => {
    harness.data.profiles = { data: null, error: new Error("offline") };
    await expect(fetchUserLocations()).rejects.toThrow("offline");
  });
});
