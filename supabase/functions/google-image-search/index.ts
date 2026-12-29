// Gear image search. The name predates the move from Google to Firecrawl and is
// kept because deployed clients call it.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { searchImages, SearchUnavailableError } from "../_shared/firecrawlSearch.ts";
import {
  buildGearImageSearchQuery,
  filterHighResolutionGearImageResults,
} from "../_shared/googleImageFilters.ts";
import { errorResponse, HttpError, readJson } from "../_shared/http.ts";
import { authenticate } from "../_shared/requestAuth.ts";
import { imageSearchRequest, validate } from "../_shared/requestValidation.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Every search spends credits shared with the scheduled jobs.
    await authenticate(req);
    const { query, gearType, count } = validate(imageSearchRequest, await readJson(req));

    const candidates = await searchImages(buildGearImageSearchQuery(query, gearType), {
      apiKey: Deno.env.get("FIRECRAWL_API_KEY"),
      // Ask for extra results because the resolution filter drops many of them.
      limit: count * 2,
    });

    return new Response(
      JSON.stringify({ results: filterHighResolutionGearImageResults(candidates, count) }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    if (error instanceof SearchUnavailableError) {
      console.error("Image search unavailable", { status: error.status, reason: error.message });
      return errorResponse(new HttpError(502, "Image search is unavailable"), corsHeaders);
    }
    return errorResponse(error, corsHeaders);
  }
});
