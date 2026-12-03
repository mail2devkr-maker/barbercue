/**
 * Hosts that serve FastQue's own uploaded salon photos. Only these go through the Next.js image
 * optimizer (resized per device, AVIF/WebP); any other URL is rendered as a plain lazy <img>.
 * Build-time override: comma-separated SALON_PHOTO_HOSTS.
 */
export const SALON_PHOTO_HOSTS: string[] = (process.env.SALON_PHOTO_HOSTS ?? "pub-c05634cdbf2847b4923229cdae6f3bbf.r2.dev")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

export function isOptimizableSalonPhoto(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && SALON_PHOTO_HOSTS.includes(u.hostname) && !u.search;
  } catch {
    return false;
  }
}
