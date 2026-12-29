import { useQuery } from "@tanstack/react-query";
import { Equipment } from "@/types";
import { getEquipmentData, isShopGearFeedEnabled } from "@/services/equipment/equipmentDataService";
import { fetchRelatedGear, selectRelatedGear } from "@/services/equipment/publicEquipmentQueries";

// Gear for a blog post: tags that name a category win, then tags found in gear
// names, then the post's own category.
export const useRelatedGear = (tags: Array<string>, category?: string) => {
  return useQuery({
    queryKey: ["relatedGear", tags, category],
    queryFn: async (): Promise<Equipment[]> =>
      isShopGearFeedEnabled()
        ? selectRelatedGear(await getEquipmentData(), tags, category)
        : fetchRelatedGear(tags, category),
    enabled: tags.length > 0 || !!category,
    staleTime: 1000 * 60 * 10, // Cache for 10 minutes
  });
};
