import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import DistanceDisplay from "@/components/DistanceDisplay";
import { GeolocationProvider } from "@/contexts/GeolocationContext";

const app = (
  <GeolocationProvider>
    <DistanceDisplay equipment={{ location: { lat: 34, lng: -118 } }} />
  </GeolocationProvider>
);

const hydrateWith = async (geolocation: unknown) => {
  const container = document.createElement("div");
  container.innerHTML = renderToString(app);
  Object.defineProperty(navigator, "geolocation", { value: geolocation, configurable: true });
  const onRecoverableError = vi.fn();
  await act(async () => {
    hydrateRoot(container, app, { onRecoverableError });
  });
  expect(onRecoverableError).not.toHaveBeenCalled();
  return container.textContent;
};

it("hydrates without a mismatch when the browser supports geolocation", async () => {
  expect(await hydrateWith({ getCurrentPosition: vi.fn() })).toBe("Calculate Distance");
});

it("hydrates without a mismatch and then reports missing geolocation", async () => {
  expect(await hydrateWith(undefined)).toBe("Distance not available");
});
