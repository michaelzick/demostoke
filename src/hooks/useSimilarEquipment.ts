import { useQuery } from "@tanstack/react-query";
import { Equipment } from "@/types";
import { getEquipmentData, isShopGearFeedEnabled } from "@/services/equipment/equipmentDataService";
import { fetchSimilarGear, selectSimilarGear } from "@/services/equipment/publicEquipmentQueries";

export const useSimilarEquipment = (
  category: string,
  excludeId: string,
  excludeName?: string,
  lat?: number,
  lng?: number,
) => {
  return useQuery({
    queryKey: ["similarEquipment", category, excludeId, excludeName, lat, lng],
    queryFn: async (): Promise<Equipment[]> => {
      const query = { category, excludeId, excludeName, lat, lng };
      return isShopGearFeedEnabled()
        ? selectSimilarGear(await getEquipmentData(), query)
        : fetchSimilarGear(query);
    },
    enabled: !!category && !!excludeId,
  });
};
