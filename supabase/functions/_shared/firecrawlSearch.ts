// Web and image search through Firecrawl. Google retires the Custom Search JSON
// API on January 1, 2027. A search costs 2 credits per 10 results, rounded up,
// from the same monthly allowance that demo-event discovery uses.
import type { GoogleImageSearchResult } from "./googleImageFilters.ts";

const FIRECRAWL_SEARCH_URL = "https://api.firecrawl.dev/v2/search";
const SEARCH_TIMEOUT_MS = 20_000;
export const MAX_FIRECRAWL_RESULTS = 30;

export type WebSearchResult = {
  title: string;
  link: string;
  snippet: string;
  displayLink: string;
};

export type FirecrawlSearchOptions = {
  apiKey: string | undefined;
  limit: number;
  timeoutMs?: number;
  fetcher?: typeof fetch;
};

export class SearchUnavailableError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
    this.name = "SearchUnavailableError";
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? value as Record<string, unknown> : {};

const asText = (value: unknown): string => typeof value === "string" ? value : "";

const hostnameOf = (value: unknown): string => {
  try {
    return new URL(asText(value)).hostname;
  } catch {
    return "";
  }
};

const resultsFor = (payload: unknown, source: "web" | "images") => {
  const results = asRecord(asRecord(payload).data)[source];
  return Array.isArray(results) ? results.map(asRecord) : [];
};

/** Firecrawl has no separate thumbnail, so the image itself fills that field. */
export const toImageResults = (payload: unknown): GoogleImageSearchResult[] =>
  resultsFor(payload, "images")
    .filter((item) => asText(item.imageUrl))
    .map((item) => ({
      url: item.imageUrl,
      thumbnail: item.imageUrl,
      title: asText(item.title),
      source: hostnameOf(item.url) || "Unknown",
      width: item.imageWidth,
      height: item.imageHeight,
    }));

export const toWebResults = (payload: unknown): WebSearchResult[] =>
  resultsFor(payload, "web")
    .filter((item) => hostnameOf(item.url))
    .map((item) => ({
      title: asText(item.title),
      link: asText(item.url),
      snippet: asText(item.description),
      displayLink: hostnameOf(item.url),
    }));

async function search(
  query: string,
  source: "web" | "images",
  { apiKey, limit, timeoutMs = SEARCH_TIMEOUT_MS, fetcher = fetch }: FirecrawlSearchOptions,
): Promise<unknown> {
  if (!apiKey) throw new SearchUnavailableError("Search is not configured");

  let response: Response;
  try {
    response = await fetcher(FIRECRAWL_SEARCH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query,
        sources: [{ type: source }],
        limit: Math.min(Math.max(Math.trunc(limit), 1), MAX_FIRECRAWL_RESULTS),
        country: "US",
        timeout: timeoutMs - 1_000,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new SearchUnavailableError(timedOut ? "Search timed out" : "Search request failed");
  }

  if (!response.ok) {
    await response.body?.cancel();
    throw new SearchUnavailableError(
      `Search provider returned ${response.status}`,
      response.status,
    );
  }

  try {
    return await response.json();
  } catch {
    throw new SearchUnavailableError("Search provider returned an invalid response");
  }
}

export const searchImages = async (query: string, options: FirecrawlSearchOptions) =>
  toImageResults(await search(query, "images", options));

export const searchWeb = async (query: string, options: FirecrawlSearchOptions) =>
  toWebResults(await search(query, "web", options));
