
import { prepareEquipmentData } from "@/utils/equipmentDataPreparation";
import { updateEquipmentInDatabase } from "@/services/equipmentUpdateService";
import { UserEquipment } from "@/types/equipment";

interface DatabaseUpdateParams {
  equipment: UserEquipment;
  userId: string;
  gearName: string;
  gearType: string;
  description: string;
  address: string; // Changed from zipCode to address
  coordinates: { lat: number; lng: number } | null;
  size: string;
  skillLevel: string;
  pricePerDay: string;
  pricePerHour?: string;
  pricePerWeek?: string;
  currencyCode?: string;
  damageDeposit: string;
  finalImageUrl: string;
}

export const useEditGearDatabaseUpdate = () => {
  const updateGearInDatabase = async (params: DatabaseUpdateParams) => {
    const {
      equipment,
      userId,
      gearName,
      gearType,
      description,
      address, // Changed from zipCode to address
      coordinates,
      size,
      skillLevel,
      pricePerDay,
      pricePerHour,
      pricePerWeek,
      currencyCode,
      damageDeposit,
      finalImageUrl
    } = params;

    const equipmentData = prepareEquipmentData({
      gearName,
      gearType,
      description,
      address, // Changed from zipCode to address
      coordinates,
      size,
      skillLevel,
      pricePerDay,
      pricePerHour,
      pricePerWeek,
      currencyCode,
      finalImageUrl,
      damageDeposit,
    });

    // Update equipment in database
    const updatedEquipment = await updateEquipmentInDatabase(equipment, equipmentData, userId);

    return updatedEquipment;
  };

  return { updateGearInDatabase };
};
