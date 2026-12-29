// Supabase Edge Function: site-keyword-check
// Fetches homepages and checks for presence of gear-related keywords

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { errorResponse, readJson } from "../_shared/http.ts";
import { authenticate } from "../_shared/requestAuth.ts";
import { siteKeywordRequest, validate } from "../_shared/requestValidation.ts";
import { fetchPublicResource } from "../_shared/urlSafety.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const CONCURRENCY = 10;
const PAGE_TIMEOUT_MS = 10_000;
const MAX_PAGE_BYTES = 5 * 1024 * 1024;

/** Match whole words and plurals, so "ski" does not match "skin" or "skirt". */
const keywordPattern = (keyword: string) => {
  const words = keyword.trim().split(/[\s-]+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b${words.join("[\\s-]+")}s?\\b`, "i");
};

async function findKeywords(url: string, keywords: string[]): Promise<string[]> {
  try {
    const page = await fetchPublicResource(url.replace(/^http:/i, "https:"), {
      headers: { "user-agent": "Mozilla/5.0" },
      timeoutMs: PAGE_TIMEOUT_MS,
      maxBytes: MAX_PAGE_BYTES,
    });
    const html = new TextDecoder().decode(page.body);
    return [...new Set(keywords.filter((keyword) => keywordPattern(keyword).test(html)))];
  } catch (error) {
    // One unreachable or unsafe site must not fail the rest.
    console.warn("Site check skipped", error instanceof Error ? error.message : "unknown");
    return [];
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    await authenticate(req, true);
    const { urls, keywords } = validate(siteKeywordRequest, await readJson(req));

    const results: { url: string; matchedKeywords: string[] }[] = [];
    for (let start = 0; start < urls.length; start += CONCURRENCY) {
      results.push(...await Promise.all(
        urls.slice(start, start + CONCURRENCY).map(async (url) => ({
          url,
          matchedKeywords: await findKeywords(url, keywords),
        })),
      ));
    }

    return new Response(JSON.stringify({ results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return errorResponse(error, corsHeaders);
  }
});
