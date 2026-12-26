import * as ImagePicker from 'expo-image-picker';
import { AI_STUDIO_LIMITS, type AiStudioMediaRole } from '@barbercue/shared';
import { toPicked, type PickedFile } from '../../../lib/ai-studio';

export type Source = 'library' | 'photo' | 'video';
export class PickError extends Error { constructor(readonly reason: 'camera' | 'library' | 'open') { super(reason); } }

/** Opens the phone's own camera or gallery. An empty list means the owner changed their mind. */
export async function pickFiles(from: Source, many: number, role: AiStudioMediaRole = 'NONE'): Promise<PickedFile[]> {
  const camera = from !== 'library';
  const allowed = await (camera ? ImagePicker.requestCameraPermissionsAsync() : ImagePicker.requestMediaLibraryPermissionsAsync());
  if (!allowed.granted) throw new PickError(camera ? 'camera' : 'library');
  let r: ImagePicker.ImagePickerResult;
  try {
    // Quality under 1 makes the phone turn iPhone HEIC photos into JPEG.
    if (from === 'photo') r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
    else if (from === 'video') r = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: AI_STUDIO_LIMITS.maxVideoSeconds });
    else r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.9, allowsMultipleSelection: many > 1, selectionLimit: many, orderedSelection: many > 1 });
  } catch { throw new PickError('open'); }
  return r.canceled ? [] : r.assets.slice(0, many).map((a) => toPicked(a, role));
}
export const pickProblem = (e: unknown, L: (en: string, hi: string) => string): string | null => {
  if (!(e instanceof PickError)) return null;
  if (e.reason === 'camera') return L('Allow camera access in your phone settings to continue.', 'आगे बढ़ने के लिए फ़ोन की सेटिंग में कैमरा की अनुमति दें।');
  if (e.reason === 'library') return L('Allow photo access in your phone settings to continue.', 'आगे बढ़ने के लिए फ़ोन की सेटिंग में फ़ोटो की अनुमति दें।');
  return L('The camera or gallery could not be opened.', 'कैमरा या गैलरी नहीं खुल सकी।');
};
/** Files that are too large are left out before anything is sent. */
export function splitBySize(files: PickedFile[]): { ok: PickedFile[]; tooBig: PickedFile[] } {
  const big = (f: PickedFile) => f.size > (f.kind === 'PHOTO' ? AI_STUDIO_LIMITS.maxPhotoBytes : AI_STUDIO_LIMITS.maxVideoBytes);
  return { ok: files.filter((f) => !big(f)), tooBig: files.filter(big) };
}
