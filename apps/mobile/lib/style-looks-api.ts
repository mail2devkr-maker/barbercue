// AI Style Advisor + AI Style Gallery on the app (10 Dec, parity with web #592): free daily
// Gemini looks drawn on the customer's own photo. The Advisor makes 3 looks; the Gallery one.
import * as ImagePicker from 'expo-image-picker';
import { STYLE_ADVISOR_PATHS } from '@barbercue/shared';
import type { StyleAdvisorAllowanceDto, StyleAdvisorResultDto } from '@barbercue/shared';
import { apiFetch, ApiError } from './api';
import { hiText } from './hi-text';

const BASE = STYLE_ADVISOR_PATHS.styleAdvisor;
const WEB_ORIGIN = process.env.EXPO_PUBLIC_WEB_ORIGIN ?? 'https://fastque.com';

/** Example picture for a gallery look (served by the website). */
export const galleryImageUrl = (id: string) => `${WEB_ORIGIN}/style-gallery/${id}.jpg`;

export function getAllowance(): Promise<StyleAdvisorAllowanceDto> {
  return apiFetch<StyleAdvisorAllowanceDto>(`${BASE}/${STYLE_ADVISOR_PATHS.allowance}`);
}

export function makeLooks(asset: ImagePicker.ImagePickerAsset, styleId?: string, prompt?: string): Promise<StyleAdvisorResultDto> {
  const form = new FormData();
  // React Native's FormData accepts this {uri, name, type} shape for a file part.
  form.append('image', {
    uri: asset.uri,
    name: asset.fileName ?? 'selfie.jpg',
    type: asset.mimeType ?? 'image/jpeg',
  } as unknown as Blob);
  if (styleId) form.append('styleId', styleId);
  if (prompt) form.append('prompt', prompt);
  return apiFetch<StyleAdvisorResultDto>(`${BASE}/${STYLE_ADVISOR_PATHS.generate}`, { method: 'POST', body: form });
}

/** Opens the photo library; null when the customer cancels or refuses access. */
export async function pickPhoto(): Promise<ImagePicker.ImagePickerAsset | 'denied' | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return 'denied';
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  if (result.canceled || result.assets.length === 0) return null;
  return result.assets[0];
}

export function lookError(err: unknown, hi: boolean): string {
  if (err instanceof ApiError) {
    if (err.code === 'AI_PROVIDER_NOT_CONFIGURED')
      return hi ? hiText('AI लुक्स अभी बंद हैं। कृपया थोड़ी देर बाद कोशिश करें। आपकी फ़ोटो सेव नहीं हुई।') : 'AI looks are switched off right now. Please try again later. Your photo was not stored.';
    return err.message;
  }
  return hi ? hiText('कुछ गड़बड़ हुई। कृपया दोबारा कोशिश करें।') : 'Something went wrong. Please try again.';
}
