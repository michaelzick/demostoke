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

function buildQueries(payload: SearchPayload): string[] {
  const locationPart = payload.zip ? `near ${payload.zip}` : "";
  const radiusPart = payload.radiusMiles ? `${payload.radiusMiles} miles` : "";
  const baseSuffix = [locationPart, radiusPart].filter(Boolean).join(" ");

  const patterns = [
    "shop",
    "rental",
    "store",
  ];

  const queries: string[] = [];
  for (const kw of payload.keywords) {
    for (const p of patterns) {
      const q = `${kw} ${p} ${baseSuffix}`.trim();
      queries.push(q);
    }
  }
  return queries;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    await authenticate(req, true);
    const payload = validate(businessSearchRequest, await readJson(req));

    const results: WebSearchResult[] = [];
    // Run searches one at a time and stop as soon as there are enough results.
    for (const query of buildQueries(payload)) {
      if (results.length >= payload.maxResults) break;
      results.push(...await searchWeb(query, {
        apiKey: Deno.env.get("FIRECRAWL_API_KEY"),
        limit: RESULTS_PER_QUERY,
      }));
    }

    // Deduplicate by domain
    const seen = new Set<string>();
    const deduped: WebSearchResult[] = [];
    for (const r of results.slice(0, payload.maxResults)) {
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
