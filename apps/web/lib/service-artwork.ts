import type { DashboardEntry, ServiceParentId } from "@barbercue/shared";

// Illustrations for the cross-salon Services tab only. The editorial library may be used for service
// discovery but never beside one salon's own service (see the truth boundary in
// lib/editorial/manifest.ts): it would pass as that salon's work. A salon's menu shows icons.
const BY_NAME: ReadonlyArray<[RegExp, string]> = [
  [/head shave/i, "service-head-shave"],
  [/fade|taper/i, "service-taper"],
  [/buzz|crew/i, "service-buzz-cut"],
  [/fringe|bangs/i, "service-fringe-bangs"],
  [/colou?r|highlight|balayage|ombre|root touch/i, "process-hair-color"],
  [/blow ?dry/i, "service-blowout"],
  [/straight|smooth|rebond|keratin|iron/i, "service-straight-styling"],
  [/curl/i, "service-curls-waves"],
  [/hairdo|updo/i, "service-updo"],
  [/moustache|mustache/i, "service-moustache-grooming"],
  [/shave|shaving/i, "service-hot-towel-shave"],
  [/manicure/i, "process-manicure"],
  [/facial/i, "process-facial"],
  [/bridal|bride|groom/i, "bridal-event-flagship"],
];
const BY_PARENT: Partial<Record<ServiceParentId, string>> = {
  hair: "hair-flagship",
  beard: "beard-flagship",
  skin: "skincare-flagship",
  waxing: "waxing-threading-flagship",
  nails: "nails-flagship",
  makeup: "makeup-flagship",
  massage: "spa-massage-flagship",
};

/** Editorial asset id illustrating this kind of service, or null (then the category icon is shown). */
export function serviceArtworkId(entry: Pick<DashboardEntry, "name" | "parent" | "gender">): string | null {
  if (entry.parent === "hair" && /hair ?cut/i.test(entry.name))
    return entry.gender === "WOMEN" ? "service-womens-haircut" : "service-classic-haircut";
  if (entry.parent === "packages" || entry.parent === "other") return null;
  return BY_NAME.find(([test]) => test.test(entry.name))?.[1] ?? BY_PARENT[entry.parent] ?? null;
}
