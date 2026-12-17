import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteProfileImage } from "../utils/profileImageUpload";

const remove = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
const base = "https://project.supabase.co/storage/v1/object/public/profile-images/";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({
        getPublicUrl: (path: string) => ({ data: { publicUrl: base + path } }),
        remove,
      }),
    },
  },
}));

describe("deleteProfileImage", () => {
  beforeEach(() => { remove.mockClear(); });

  it("uses the configured storage origin and strips the query from an owned upload", async () => {
    await deleteProfileImage(base + "owner/profile-123.webp?v=2", "owner");
    expect(remove).toHaveBeenCalledWith(["owner/profile-123.webp"]);
  });

  it.each([
    "not a URL",
    "https://project.supabase.co.example.org/storage/v1/object/public/profile-images/owner/profile-123.png",
    "https://project.supabase.co/example?bucket=profile-images/owner/profile-123.jpg",
    base + "other/profile-123.jpg",
    base + "owner-other/profile-123.jpg",
    base + "owner/../other/profile-123.jpg",
    base + "owner/profile-123.jpg%2fother",
    base + "owner/other.png",
  ])("skips external or unexpected paths (%s)", async (url) => {
    await deleteProfileImage(url, "owner");
    expect(remove).not.toHaveBeenCalled();
  });
});
