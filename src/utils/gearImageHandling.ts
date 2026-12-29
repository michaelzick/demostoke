
import { uploadGearImage } from "./imageUpload";

interface ImageHandlingParams {
  useImageUrl: boolean;
  imageUrl: string;
  images: File[];
  userId: string;
  duplicatedImageUrl?: string;
  onProgress?: (message: string) => void;
}

export const handleGearImageUpload = async ({
  useImageUrl,
  imageUrl,
  images,
  userId,
  duplicatedImageUrl,
  onProgress,
}: ImageHandlingParams): Promise<string> => {
  // Default to DS logo
  let finalImageUrl = duplicatedImageUrl || '/img/demostoke-logo-ds-transparent-cropped.webp';

  // If using image URL, use that instead of uploading
  if (useImageUrl && imageUrl) {
    finalImageUrl = imageUrl;
  } else if (images.length > 0) {
    onProgress?.("Please wait while we upload your gear image...");

    try {
      finalImageUrl = await uploadGearImage(images[0], userId);
    } catch (error: unknown) {
      console.error('Image upload failed:', error);
      if (error instanceof Error) throw error;
      throw new Error("Failed to upload image. Using DS logo instead.", { cause: error });
    }
  }

  return finalImageUrl;
};
