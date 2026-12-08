// FastQue Style Gallery (8 Dec): 49 reference looks made with Nano Banana 2.1 on Runway (AI models,
// not real people). Pictures live in /public/style-gallery/<id>.jpg (800 px, ~55 KB each).
// The customer can try a look on their own photo with Google (GoogleLookMaker) or send the
// picture to the salon for their next visit (saved as a StyleLook).
import type { LookKind } from "./style-looks";

export type CatalogStyle = { id: string; name: string; kind: LookKind; note: string };

const hair = (id: string, name: string, note: string): CatalogStyle => ({ id, name, kind: "hair", note });
const beard = (id: string, name: string, note: string): CatalogStyle => ({ id, name, kind: "beard", note });

export const STYLE_CATALOG: readonly CatalogStyle[] = [
  hair("crew-cut", "Crew Cut", "Short, neat top with shorter sides. Easy daily look."),
  hair("low-fade", "Low Fade", "Sides fade out low, just above the ears and neck."),
  hair("mid-fade", "Mid Fade", "Fade starts around the temples. The most asked-for fade."),
  hair("high-fade", "High Fade", "Fade goes high up the sides for a sharp contrast."),
  hair("skin-fade", "Skin Fade", "Sides fade down to bare skin. Very clean finish."),
  hair("taper-fade", "Taper Fade", "Gentle fade only at the sideburns and neckline."),
  hair("buzz-cut", "Buzz Cut", "Short all over with a clipper. Zero styling."),
  hair("textured-crop", "Textured Crop", "Short textured top with a short fringe."),
  hair("french-crop", "French Crop", "Straight short fringe across the forehead."),
  hair("textured-quiff", "Textured Quiff", "Messy volume swept up at the front."),
  hair("classic-pompadour", "Classic Pompadour", "Tall, smooth volume brushed back."),
  hair("modern-pompadour", "Modern Pompadour", "Pompadour with faded sides."),
  hair("side-part", "Side Part", "Neat parting on one side, combed over."),
  hair("hard-part", "Hard Part", "Side part with a shaved line."),
  hair("comb-over", "Comb Over", "Top combed across to one side, short sides."),
  hair("slick-back", "Slick Back", "Hair combed straight back with shine."),
  hair("undercut", "Undercut", "Longer top, very short sides."),
  hair("disconnected-undercut", "Disconnected Undercut", "Long top with a sharp line to short sides."),
  hair("ivy-league", "Ivy League", "Short, smart crew cut with a light part."),
  hair("caesar-cut", "Caesar Cut", "Short, even top with a straight fringe."),
  hair("spiky-hair", "Spiky Hair", "Short top styled up into spikes."),
  hair("faux-hawk", "Faux Hawk", "Middle pushed up into a ridge, sides short."),
  hair("mohawk-fade", "Mohawk Fade", "Strip on top with faded sides."),
  hair("curly-top-fade", "Curly Top Fade", "Natural curls on top, faded sides."),
  hair("messy-fringe", "Messy Fringe", "Loose, textured fringe falling forward."),
  hair("korean-two-block", "Korean Two Block", "Soft longer top over short sides."),
  hair("middle-part", "Middle Part", "Medium hair parted in the centre."),
  hair("medium-length-flow", "Medium Length Flow", "Longer hair swept back with natural flow."),
  hair("burst-fade", "Burst Fade", "Round fade around the ear."),
  beard("light-stubble", "Light Stubble", "A few days of growth, kept even."),
  beard("heavy-stubble", "Heavy Stubble", "Thicker stubble with a clean neckline."),
  beard("short-boxed-beard", "Short Boxed Beard", "Short full beard with sharp edges."),
  beard("full-beard", "Full Beard", "Full, thick beard, shaped and tidy."),
  beard("long-beard", "Long Beard", "Long full beard below the chin."),
  beard("french-beard", "French Beard", "Moustache and chin beard, clean cheeks."),
  beard("goatee", "Goatee", "Beard only on the chin."),
  beard("van-dyke", "Van Dyke", "Pointed chin beard with a separate moustache."),
  beard("circle-beard", "Circle Beard", "Moustache joined to a round chin beard."),
  beard("anchor-beard", "Anchor Beard", "Chin beard shaped like an anchor."),
  beard("balbo-beard", "Balbo Beard", "Floating moustache over a chin beard."),
  beard("chin-strap", "Chin Strap", "Thin line of beard along the jaw."),
  beard("mutton-chops", "Mutton Chops", "Thick sideburns, clean chin."),
  beard("garibaldi-beard", "Garibaldi Beard", "Wide, round full beard."),
  beard("ducktail-beard", "Ducktail Beard", "Full beard shaped to a point."),
  beard("faded-beard", "Faded Beard", "Beard that fades into the sideburns."),
  beard("handlebar-moustache", "Handlebar Moustache", "Long moustache curled up at the ends."),
  beard("chevron-moustache", "Chevron Moustache", "Thick moustache covering the upper lip."),
  beard("pencil-moustache", "Pencil Moustache", "Thin, sharp moustache line."),
  beard("clean-shave", "Clean Shave", "No beard, smooth finish."),
];

export const catalogImagePath = (id: string) => `/style-gallery/${id}.jpg`;

export const catalogNames = (kind: LookKind) => STYLE_CATALOG.filter((s) => s.kind === kind).map((s) => s.name);

/** Fetches a gallery picture so it can be saved as the customer's own look. */
export async function catalogImageBlob(id: string): Promise<Blob> {
  const res = await fetch(catalogImagePath(id));
  if (!res.ok) throw new Error("Could not load the picture.");
  return res.blob();
}
