import { useQuery } from "@tanstack/react-query";
import { Equipment } from "@/types";
import { getEquipmentData, isShopGearFeedEnabled } from "@/services/equipment/equipmentDataService";
import { fetchPublicEquipmentBySlug } from "@/services/equipment/publicEquipmentQueries";
import { slugify } from "@/utils/slugify";

export const useEquipmentBySlug = (
  category: string,
  slug: string,
  ownerSlug?: string,
  enabled = true,
) => {
  return useQuery({
    queryKey: ["equipment", category, slug, ownerSlug],
    enabled: enabled && !!category && !!slug,
    queryFn: async (): Promise<Equipment | null> => {
      if (isShopGearFeedEnabled()) {
        const feedMatch = (await getEquipmentData()).find((item) =>
          item.category === category &&
          slugify(item.name) === slug &&
          (!ownerSlug || slugify(item.owner?.name || "") === ownerSlug)
        );
        if (feedMatch) return feedMatch;
      }
      return fetchPublicEquipmentBySlug(category, slug, ownerSlug);
    },
  });
};
