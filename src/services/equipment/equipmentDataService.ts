import { Equipment } from "@/types";
import { fetchAllPublicEquipment } from "./publicEquipmentQueries";
import { fetchConfiguredShopGearFeed } from "./configuredShopGearFeed";

export type EquipmentDataOptions = {
  start?: string | Date;
  end?: string | Date;
};

/** With an external shop feed on, that feed is the catalog and must be read whole. */
export const isShopGearFeedEnabled = () => process.env.NEXT_PUBLIC_USE_SHOP_GEAR_FEED === "true";

const getDateRangeFromQueryString = (): EquipmentDataOptions => {
  if (typeof window === "undefined") return {};

  const searchParams = new URLSearchParams(window.location.search);
  const keyPairs: Array<[string, string]> = [
    ["start", "end"],
    ["startDate", "endDate"],
    ["from", "to"],
    ["checkin", "checkout"],
  ];

  for (const [startKey, endKey] of keyPairs) {
    const start = searchParams.get(startKey);
    const end = searchParams.get(endKey);
    if (start && end) {
      return { start, end };
    }
  }

  return {};
};

const fetchEquipmentFromConfiguredShopFeed = async (
  options?: EquipmentDataOptions,
): Promise<Equipment[] | null> => {
  if (!isShopGearFeedEnabled()) return null;
  if ((options?.start && !options.end) || (options?.end && !options.start)) {
    console.warn("Ignoring partial equipment date range. Both start and end are required.");
  }
  const { start, end } = options?.start && options.end ? options : getDateRangeFromQueryString();
  const date = (value: string | Date) => typeof value === "string" ? value : value.toISOString();

  try {
    return await fetchConfiguredShopGearFeed(start && end ? { start: date(start), end: date(end) } : {});
  } catch (error) {
    console.error("Failed to fetch shop gear feed; falling back to Supabase data.", error);
    return null;
  }
};

export const getEquipmentData = async (
  options?: EquipmentDataOptions,
): Promise<Equipment[]> => {
  const feedEquipment = await fetchEquipmentFromConfiguredShopFeed(options);
  if (feedEquipment) return feedEquipment;

  return await fetchAllPublicEquipment();
};
