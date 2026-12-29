import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import DistanceDisplay from "@/components/DistanceDisplay";
import { GeolocationProvider } from "@/contexts/GeolocationContext";

const render = () => renderToString(
  <GeolocationProvider>
    <DistanceDisplay equipment={{ location: { lat: 34, lng: -118 } }} />
  </GeolocationProvider>,
);

describe("DistanceDisplay", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders the same first HTML on the server and in the browser", () => {
    vi.stubGlobal("navigator", undefined);
    const server = render();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: vi.fn() } });
    expect(render()).toBe(server);
    expect(server).toContain("Calculate Distance");
  });
});
