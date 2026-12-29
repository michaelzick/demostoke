import { supabase } from "@/integrations/supabase/client";
import { Equipment } from "@/types";
import { deduplicateImageUrls } from "@/utils/imageDeduplication";
import { calculateDistance, isValidCoordinate } from "@/utils/distanceCalculation";
import { slugify } from "@/utils/slugify";
import { buildLegacyGearNamePattern } from "@/lib/seo/gearSeo";
import { convertDbEquipmentToFrontend } from "./equipmentConverter";

const PAGE_SIZE = 1000;
const NEARBY_MILES = 50;
const MILES_PER_LATITUDE_DEGREE = 69;
const SIMILAR_GEAR_LIMIT = 3;
const RELATED_GEAR_LIMIT = 4;
// Enough rows to find a few distinct names when shops list many sizes of one model.
const NAME_CANDIDATE_LIMIT = 100;

const LISTING_COLUMNS = `
  id, user_id, name, category, subcategory, description, size, weight, material,
  suitable_skill_level, price_per_day, price_per_hour, price_per_week, currency_code,
  damage_deposit, location_lat, location_lng, location_address, rating, review_count,
  status, visible_on_map, is_featured, created_at, updated_at,
  profiles!equipment_user_id_fkey!inner (name, avatar_url, is_hidden),
  equipment_images (image_url, display_order, is_primary)
` as const;

type EmbeddedImage = { image_url: string; display_order: number; is_primary: boolean };
type ListingRow = Record<string, unknown> & {
  user_id: string;
  equipment_images?: EmbeddedImage[] | null;
};

const toEquipment = (row: ListingRow): Equipment => {
  const images = [...(row.equipment_images ?? [])]
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order)
    .map((image) => image.image_url);

  return {
    ...convertDbEquipmentToFrontend({ ...row, all_images: deduplicateImageUrls(images) }),
    user_id: row.user_id,
  };
};

// The owner filter is part of the query, so a failed lookup can never reveal hidden owners.
const publicListings = (options?: { count: "exact" }) =>
  supabase
    .from("equipment")
    .select(LISTING_COLUMNS, options)
    .eq("status", "available")
    .eq("visible_on_map", true)
    .eq("profiles.is_hidden", false);

const publicCandidates = () =>
  supabase
    .from("equipment")
    .select("id, name, category, location_lat, location_lng, profiles!equipment_user_id_fkey!inner (is_hidden)")
    .eq("status", "available")
    .eq("visible_on_map", true)
    .eq("profiles.is_hidden", false)
    .order("id");

/** The whole marketplace. Only Explore, search, and quiz results need this. */
export const fetchAllPublicEquipment = async (): Promise<Equipment[]> => {
  // Pages need a unique sort key, or rows can repeat or go missing between them.
  const loadPage = async (page: number, options?: { count: "exact" }) => {
    const { data, error, count } = await publicListings(options)
      .order("id")
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) throw error;
    return { rows: data ?? [], count: count ?? 0 };
  };

  const first = await loadPage(0, { count: "exact" });
  const pageCount = Math.ceil(first.count / PAGE_SIZE);
  const rest = await Promise.all(
    Array.from({ length: Math.max(pageCount - 1, 0) }, (_, index) => loadPage(index + 1)),
  );

  return [first, ...rest].flatMap(({ rows }) => rows).map(toEquipment);
};

export const fetchPublicEquipmentById = async (id: string): Promise<Equipment | null> => {
  const { data, error } = await publicListings().eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? toEquipment(data) : null;
};

/** Includes gear its owner has hidden from the map. Row-level security limits who can save it. */
export const fetchEquipmentForEditing = async (id: string): Promise<Equipment | null> => {
  const { data, error } = await supabase
    .from("equipment")
    .select(LISTING_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data ? toEquipment(data) : null;
};

export const fetchPublicEquipmentBySlug = async (
  category: string,
  slug: string,
  ownerSlug?: string,
): Promise<Equipment | null> => {
  const pattern = buildLegacyGearNamePattern(slug);
  if (!pattern) return null;

  const { data, error } = await publicListings()
    .eq("category", category)
    .ilike("name", pattern)
    .order("id");
  if (error) throw error;

  const matches = (data ?? [])
    .map(toEquipment)
    .filter((item) => !ownerSlug || slugify(item.owner.name) === ownerSlug);
  return matches.find((item) => slugify(item.name) === slug) ?? matches[0] ?? null;
};

const fetchPublicEquipmentByIds = async (ids: string[]): Promise<Equipment[]> => {
  if (ids.length === 0) return [];
  const { data, error } = await publicListings().in("id", ids);
  if (error) throw error;
  const byId = new Map((data ?? []).map((row) => [row.id, toEquipment(row)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
};

type GearCandidate = Pick<Equipment, "id" | "name" | "category"> & {
  location?: { lat: number; lng: number };
};

const uniqueByName = <T extends { name: string }>(items: T[]): T[] => {
  const names = new Set<string>();
  return items.filter(({ name }) => !names.has(name) && Boolean(names.add(name)));
};

export type SimilarGearQuery = {
  category: string;
  excludeId: string;
  excludeName?: string;
  lat?: number;
  lng?: number;
};

export const selectSimilarGear = <T extends GearCandidate>(
  items: T[],
  { category, excludeId, excludeName, lat, lng }: SimilarGearQuery,
): T[] => {
  const nearby = items.filter((item) => {
    if (item.category !== category || item.id === excludeId || item.name === excludeName) return false;
    if (!isValidCoordinate(lat, lng)) return true;
    return isValidCoordinate(item.location?.lat, item.location?.lng) &&
      calculateDistance(lat!, lng!, item.location!.lat, item.location!.lng) <= NEARBY_MILES;
  });
  return uniqueByName(nearby).slice(0, SIMILAR_GEAR_LIMIT);
};

export const fetchSimilarGear = async (query: SimilarGearQuery): Promise<Equipment[]> => {
  const { category, excludeId, lat, lng } = query;
  let request = publicCandidates().eq("category", category).neq("id", excludeId);

  if (isValidCoordinate(lat, lng)) {
    // A bounding box narrows the rows; selectSimilarGear applies the exact radius.
    // One extra mile covers rounding in calculateDistance.
    const latitudeRange = (NEARBY_MILES + 1) / MILES_PER_LATITUDE_DEGREE;
    const longitudeRange = latitudeRange / Math.max(Math.cos((lat! * Math.PI) / 180), 0.01);
    request = request
      .gte("location_lat", lat! - latitudeRange)
      .lte("location_lat", lat! + latitudeRange);
    // Skip the longitude bound across the antimeridian rather than miss gear.
    if (lng! - longitudeRange >= -180 && lng! + longitudeRange <= 180) {
      request = request
        .gte("location_lng", lng! - longitudeRange)
        .lte("location_lng", lng! + longitudeRange);
    }
  } else {
    request = request.limit(NAME_CANDIDATE_LIMIT);
  }

  const { data, error } = await request;
  if (error) throw error;

  const candidates = (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category,
    location: { lat: Number(row.location_lat ?? NaN), lng: Number(row.location_lng ?? NaN) },
  }));
  return fetchPublicEquipmentByIds(selectSimilarGear(candidates, query).map(({ id }) => id));
};

const toCategorySlug = (value: string) => value.toLowerCase().replace(/\s+/g, "-");

/** Category matches come first, then name matches, then the fallback category. */
export const selectRelatedGear = <T extends GearCandidate>(
  items: T[],
  tags: string[],
  fallbackCategory?: string,
): T[] => {
  const names = tags.map((tag) => tag.toLowerCase());
  const categories = new Set(tags.map(toCategorySlug));
  const categoryMatches = items.filter((item) => categories.has(item.category.toLowerCase()));
  const nameMatches = items.filter((item) =>
    !categories.has(item.category.toLowerCase()) &&
    names.some((name) => item.name.toLowerCase().includes(name))
  );

  let related = [...categoryMatches, ...nameMatches];
  if (related.length === 0 && fallbackCategory) {
    const category = toCategorySlug(fallbackCategory);
    related = items.filter((item) => item.category.toLowerCase() === category);
  }
  return uniqueByName(related).slice(0, RELATED_GEAR_LIMIT);
};

const escapeLikePattern = (value: string) => value.replace(/[\\%_]/g, "\\$&");

export const fetchRelatedGear = async (
  tags: string[],
  fallbackCategory?: string,
): Promise<Equipment[]> => {
  const load = async (request: ReturnType<typeof publicCandidates>) => {
    const { data, error } = await request.limit(NAME_CANDIDATE_LIMIT);
    if (error) throw error;
    return (data ?? []).map(({ id, name, category }) => ({ id, name, category }));
  };
  const select = async (candidates: GearCandidate[]) =>
    fetchPublicEquipmentByIds(
      selectRelatedGear(candidates, tags, fallbackCategory).map(({ id }) => id),
    );

  const cleanTags = tags.map((tag) => tag.trim()).filter(Boolean);
  const categoryMatches = cleanTags.length > 0
    ? await load(publicCandidates().in("category", cleanTags.map(toCategorySlug)))
    : [];
  if (uniqueByName(categoryMatches).length >= RELATED_GEAR_LIMIT) return select(categoryMatches);

  const nameMatches = (await Promise.all(
    cleanTags.map((tag) => load(publicCandidates().ilike("name", `%${escapeLikePattern(tag)}%`))),
  )).flat();
  const candidates = [...categoryMatches, ...nameMatches];
  if (candidates.length > 0 || !fallbackCategory) return select(candidates);

  return select(await load(publicCandidates().eq("category", toCategorySlug(fallbackCategory))));
};
