// Supabase Edge Function: google-web-search
// Finds businesses with the given gear keywords near a location. The name
// predates the move from Google to Firecrawl.

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { searchWeb, SearchUnavailableError, type WebSearchResult } from "../_shared/firecrawlSearch.ts";
import { errorResponse, HttpError, readJson } from "../_shared/http.ts";
import { authenticate } from "../_shared/requestAuth.ts";
import { businessSearchRequest, validate } from "../_shared/requestValidation.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface SearchPayload {
  zip?: string;
  radiusMiles?: number;
  keywords: string[];
}

const RESULTS_PER_QUERY = 10;

const SEARCH_PATTERNS = ["shop", "rental", "store"];

/** One round per pattern, each with a query for every keyword. */
function buildQueryRounds(payload: SearchPayload): string[][] {
  const locationPart = payload.zip ? `near ${payload.zip}` : "";
  const radiusPart = payload.radiusMiles ? `${payload.radiusMiles} miles` : "";
  const suffix = [locationPart, radiusPart].filter(Boolean).join(" ");
  return SEARCH_PATTERNS.map((pattern) =>
    payload.keywords.map((keyword) => `${keyword} ${pattern} ${suffix}`.trim())
  );
}

/** Take the top result of each list, then each second result, and so on. */
function interleave<T>(lists: T[][]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, rank) =>
    lists.flatMap((list) => list.slice(rank, rank + 1))
  ).flat();
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    await authenticate(req, true);
    const payload = validate(businessSearchRequest, await readJson(req));

    const results: WebSearchResult[] = [];
    // Finish a whole round before stopping, so every keyword is searched, and
    // interleave the results so the limit below cannot drop the last keywords.
    for (const round of buildQueryRounds(payload)) {
      if (results.length >= payload.maxResults) break;
      const lists: WebSearchResult[][] = [];
      for (const query of round) {
        lists.push(await searchWeb(query, {
          apiKey: Deno.env.get("FIRECRAWL_API_KEY"),
          limit: RESULTS_PER_QUERY,
        }));
      }
      results.push(...interleave(lists));
    }

    // Deduplicate by domain
    const seen = new Set<string>();
    const deduped: WebSearchResult[] = [];
    for (const r of results) {
      if (deduped.length >= payload.maxResults) break;
      try {
        const d = new URL(r.link).hostname.replace(/^www\./, "");
        if (!seen.has(d)) {
          seen.add(d);
          deduped.push(r);
        }
      } catch {}
    }

    return new Response(JSON.stringify({ results: deduped }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    if (error instanceof SearchUnavailableError) {
      console.error("Business search unavailable", { status: error.status, reason: error.message });
      return errorResponse(new HttpError(502, "Search is unavailable"), corsHeaders);
    }
    return errorResponse(error, corsHeaders);
  }
});
