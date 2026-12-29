import { useQuery } from "@tanstack/react-query";
import { Equipment } from "@/types";
import { useSsrPageData } from "@/contexts/SsrPageDataContext";
import { getEquipmentData, isShopGearFeedEnabled } from "@/services/equipment/equipmentDataService";
import {
  fetchEquipmentForEditing,
  fetchPublicEquipmentById,
} from "@/services/equipment/publicEquipmentQueries";

export const useEquipmentById = (id: string) => {
  const { equipment } = useSsrPageData();
  return useQuery({
    initialData: equipment?.id === id ? equipment : undefined,
    queryKey: ["equipment", id],
    queryFn: async (): Promise<Equipment | null> => {
      if (isShopGearFeedEnabled()) {
        const feedMatch = (await getEquipmentData()).find((item) => item.id === id);
        if (feedMatch) return feedMatch;
      }
      return fetchPublicEquipmentById(id);
    },
    enabled: !!id,
  });
};

/** For the edit form, which must also open gear that is hidden from the map. */
export const useEquipmentForEditing = (id: string) =>
  useQuery({
    queryKey: ["equipment", id, "edit"],
    queryFn: () => fetchEquipmentForEditing(id),
    enabled: !!id,
    // The form copies the first result it gets, so never start it from a stale cache.
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
