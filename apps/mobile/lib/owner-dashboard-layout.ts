import { PhotoType, type PhotoDto } from '@barbercue/shared';

/** The shop's cover photo: a COVER photo first, else the first photo, else null (no stock image). */
export function pickCoverPhoto(photos: PhotoDto[]): PhotoDto | null {
  return photos.find((p) => p.type === PhotoType.COVER) ?? photos[0] ?? null;
}
