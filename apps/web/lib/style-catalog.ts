// FastQue Style Gallery (8 Dec): 49 reference looks made with Nano Banana 2.1 on Runway (AI models,
// not real people). Pictures live in /public/style-gallery/<id>.jpg (800 px, ~55 KB each).
// The list itself is shared (STYLE_GALLERY_CATALOG) so the backend accepts only these ids when a
// customer asks Gemini to put a look on their own photo (AI Style Gallery page, 9 Dec).
import { STYLE_GALLERY_CATALOG } from "@barbercue/shared";
import type { LookKind } from "./style-looks";

export type CatalogStyle = { id: string; name: string; kind: LookKind; note: string };

export const STYLE_CATALOG: readonly CatalogStyle[] = STYLE_GALLERY_CATALOG;

export const catalogImagePath = (id: string) => `/style-gallery/${id}.jpg`;

export const catalogNames = (kind: LookKind) => STYLE_CATALOG.filter((s) => s.kind === kind).map((s) => s.name);

/** Fetches a gallery picture so it can be saved as the customer's own look. */
export async function catalogImageBlob(id: string): Promise<Blob> {
  const res = await fetch(catalogImagePath(id));
  if (!res.ok) throw new Error("Could not load the picture.");
  return res.blob();
}
