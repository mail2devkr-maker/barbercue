// AI Style Gallery (8 Dec). The customer makes looks with Google AI Mode on their OWN device:
// FastQue only opens Google with a ready prompt and copies their photo to the clipboard. Nothing is
// sent to Google by FastQue's servers. The pictures they like come back with one paste/upload.
import { STYLE_ADVISOR_PATHS, STYLE_LOOK_PATHS, type StyleLookDto } from "@barbercue/shared";
import { apiFetch } from "./api";

export type LookKind = "hair" | "beard";

export const BEARD_STYLES = ["Stubble", "Short boxed beard", "Full beard", "Goatee", "Clean shave"] as const;

export const LOOKS_PATH = `${STYLE_ADVISOR_PATHS.styleAdvisor}/${STYLE_LOOK_PATHS.looks}`;
export const lookImagePath = (id: string) => `${LOOKS_PATH}/${id}/${STYLE_LOOK_PATHS.image}`;
export const lookUseNextPath = (id: string) => `${LOOKS_PATH}/${id}/${STYLE_LOOK_PATHS.useNext}`;
export const salonLookImagePath = (salonId: string, lookId: string) =>
  `dashboard/salons/${salonId}/${STYLE_LOOK_PATHS.salonLooks}/${lookId}/${STYLE_LOOK_PATHS.image}`;

const lookWord = (kind: LookKind) => (kind === "beard" ? "beard" : "hair");
const keepSame = "Keep my face, skin tone, glasses, age, clothes and background exactly the same.";

/**
 * The first message sent to Google AI Mode. It is sent before the photo exists in the chat (the
 * link submits it at once), so it asks Google to wait for the photo. ONE look per image: asking
 * for 3 images in one turn made Google show "Generating image" and then return text only (8 Dec).
 */
export function googleLookPrompt(style: string, kind: LookKind): string {
  return (
    `I will send my photo in my next message. When I send it, use Nano Banana to make ONE edited ` +
    `image of MY photo: change only my ${lookWord(kind)} to a ${style} ${kind === "beard" ? "beard style" : "hairstyle"}. ` +
    `${keepSame} Show the image. For now reply only: "Send your photo".`
  );
}

/** Follow-up for the same Google chat: one more look on the same photo. */
export function googleNextLookPrompt(style: string, kind: LookKind): string {
  return (
    `Now make ONE more edited image of my same photo with Nano Banana: change only my ${lookWord(kind)} ` +
    `to a ${style} ${kind === "beard" ? "beard style" : "hairstyle"}. ${keepSame} Show the image.`
  );
}

/** Puts text on the clipboard. Returns false where the browser does not allow it. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Google Search in AI Mode (udm=50) with the prompt already filled in. */
export function googleAiModeUrl(prompt: string): string {
  return `https://www.google.com/search?udm=50&q=${encodeURIComponent(prompt)}`;
}

/** Browsers only accept PNG on the clipboard, so photos are redrawn as PNG (max 1536 px). */
export async function toPngBlob(file: Blob, maxSide = 1536): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not prepare the photo."))), "image/png"),
  );
}

/** Puts the photo on the clipboard. Returns false where the browser does not allow it. */
export async function copyPhotoToClipboard(png: Blob | Promise<Blob>): Promise<boolean> {
  try {
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return false;
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return true;
  } catch {
    return false;
  }
}

export type ClipboardImageResult = { blob: Blob } | { error: string };

/** Reads a picture the customer copied in Google ("Copy image"). Needs a click (browser rule). */
export async function readClipboardImage(): Promise<ClipboardImageResult> {
  if (!navigator.clipboard?.read) {
    return { error: "This browser cannot paste pictures here. Save the picture and use “Upload a saved picture”." };
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type) return { blob: await item.getType(type) };
    }
    return { error: "No picture found. In Google, long-press (or right-click) the look and choose “Copy image” first." };
  } catch {
    return { error: "Paste was blocked. Allow paste when the browser asks, or use “Upload a saved picture”." };
  }
}

/** The first image in a paste event (Ctrl+V / long-press Paste anywhere on the page). */
export function imageFromPaste(event: ClipboardEvent): Blob | null {
  for (const item of Array.from(event.clipboardData?.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}

export async function saveLook(image: Blob, label: string | null): Promise<StyleLookDto> {
  const form = new FormData();
  form.append("image", image, image.type === "image/png" ? "look.png" : "look.jpg");
  if (label) form.append("label", label);
  return apiFetch<StyleLookDto>(LOOKS_PATH, { method: "POST", body: form });
}

export async function setLookForNextVisit(id: string, on: boolean): Promise<StyleLookDto> {
  return apiFetch<StyleLookDto>(lookUseNextPath(id), { method: on ? "PUT" : "DELETE" });
}
