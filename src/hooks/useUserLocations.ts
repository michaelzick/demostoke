
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface UserLocation {
  id: string;
  name: string;
  role: string;
  address: string;
  location: {
    lat: number;
    lng: number;
  };
  avatar_url: string | null;
  equipment_categories: string[];
}

export const fetchUserLocations = async (): Promise<UserLocation[]> => {
  // Query by owner, not by listing: the API returns at most 1,000 rows, and there
  // are more listings than that, so a listing query silently drops shops.
  const { data: owners, error: ownersError } = await supabase
    .from('profiles')
    .select(`
      id, name, address, location_lat, location_lng, avatar_url,
      equipment!equipment_user_id_fkey!inner (category)
    `)
    .eq('is_hidden', false)
    .eq('equipment.visible_on_map', true)
    .eq('equipment.status', 'available')
    .order('id');

  if (ownersError) throw ownersError;

  const mappableOwners = (owners ?? []).filter(
    (owner) => owner.location_lat && owner.location_lng && owner.address,
  );
  if (mappableOwners.length === 0) return [];

  const { data: roleData, error: roleError } = await supabase
    .from('user_roles')
    .select('user_id, display_role')
    .in('user_id', mappableOwners.map((owner) => owner.id));

  if (roleError) throw roleError;

  const roleMap = new Map((roleData ?? []).map((r) => [r.user_id, r.display_role]));

  return mappableOwners.map((owner) => ({
    id: owner.id,
    name: owner.name || 'Unknown User',
    role: roleMap.get(owner.id) || 'retail-store',
    address: owner.address || '',
    location: {
      lat: Number(owner.location_lat),
      lng: Number(owner.location_lng),
    },
    avatar_url: owner.avatar_url,
    equipment_categories: [...new Set(owner.equipment.map((item) => item.category))],
  }));
};

export const useUserLocations = () => {
  return useQuery({
    queryKey: ['userLocations'],
    queryFn: fetchUserLocations,
    staleTime: 5 * 60 * 1000,
  });
};
