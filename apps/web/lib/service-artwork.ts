import {
  normalizeServiceText,
  resolveServiceNameGroup,
  type ClassifiableService,
  type DashboardEntry,
  type ServiceParentId,
} from "@barbercue/shared";

// Which picture from the editorial library illustrates a service. The pictures show the KIND of
// service, never this salon's own work, so every surface using them says so (ServiceDashboard's
// photo note; truth boundary in lib/editorial/manifest.ts). There is no owner photo per service to
// prefer: Service has no picture column, and a salon's gallery photos are not linked to services.
//
// A wrong picture is worse than none. The people in the library are clearly men or women, so each rule
// names the picture per audience, and a service with no honest match keeps its category icon.

/** `any` is for services the salon has not labelled; it defaults to the women's, then the men's picture. */
type Pictures = { women?: string; men?: string; any?: string };
type Rule = readonly [test: RegExp, pictures: Pictures];

const NONE: Pictures = {};
const STYLING: Pictures = { women: "service-hair-styling", men: "service-quiff" };

// First match wins. Tested against normalizeServiceText(name): lower case, punctuation as spaces.
const RULES: Partial<Record<ServiceParentId, readonly Rule[]>> = {
  hair: [
    [/\b(henna|mehe?ndi|extensions?|wigs?|patch|transplant)\b/, NONE],
    [/\bhead shave\b/, { men: "service-head-shave" }],
    [/\bfade\b/, { men: "barber-flagship" }],
    [/\btaper\b/, { men: "service-taper" }],
    [/\bbuzz\b/, { men: "service-buzz-cut" }],
    [/\bunder ?cut\b/, { men: "service-undercut" }],
    [/\bpompadour\b/, { men: "service-pompadour" }],
    [/\bquiff\b/, { men: "service-quiff" }],
    [/\b(textured|french) crop\b/, { men: "service-textured-crop" }],
    [/\b(fringe|bangs)\b/, { women: "service-fringe-bangs" }],
    [/\b(colou?r\w*|highlights?|lowlights?|balayage|ombre|root touch)\b/, { women: "process-hair-color" }],
    // Keratin, smoothening and rebonding are all sealed in with a flat iron, as pictured.
    [/\b(keratin|smooth\w*|rebond\w*|straight\w*|iron\w*)\b/, { women: "service-straight-styling" }],
    [/\b(curl\w*|perm\w*|waves?)\b/, { women: "service-curls-waves" }],
    [/\b(hair ?do|updo|bun|juda|braids?)\b/, { women: "service-updo" }],
    [/\bblow ?(dry|out)\b/, { women: "service-blowout", men: "service-pompadour" }],
    [/\b(layer\w*|step cut)\b/, { women: "service-layered-haircut" }],
    [/\bsenior\b/, { men: "service-senior-haircut" }],
    [/\b(hair ?cuts?|cuts?|cutting|haircutting|trim)\b/, { women: "service-womens-haircut", men: "service-classic-haircut", any: "service-classic-haircut" }],
    [/\b(styl\w*|setting)\b/, STYLING],
    // Washes, spa and treatments: a stylist's hands in long hair, with no tool that would say otherwise.
    [/./, { women: "service-hair-styling" }],
  ],
  beard: [
    [/\bm(o)?ustache\b/, { men: "service-moustache-grooming" }],
    [/\b(shave|shaving)\b/, { men: "service-hot-towel-shave" }],
    [/./, { men: "beard-flagship" }],
  ],
  skin: [
    [/\b(laser|tag|warts?|moles?|micro ?needling|inject\w*)\b/, NONE],
    [/\bfacials?\b/, { women: "process-facial" }],
    [/./, { women: "skincare-flagship" }],
  ],
  waxing: [
    // The only picture is face threading, so waxing and body hair removal keep the icon.
    [/\b(wax\w*|rica|katori|laser|lamination|tint\w*|micro ?blading)\b/, NONE],
    [/\b(threading|eye ?brows?|upper ?lips?|chin|forehead|side ?(face|locks?))\b/, { women: "waxing-threading-flagship" }],
  ],
  nails: [
    [/\bmani(cure)?\b/, { women: "process-manicure" }],
    [/\b(pedi(cure)?|foot|feet|toes?)\b/, NONE],
    [/./, { women: "nails-flagship" }],
  ],
  makeup: [
    [/\b(saree|sari|draping|mehe?ndi)\b/, NONE],
    [/\b(bridal|bride|engagement)\b/, { women: "bridal-event-flagship" }],
    [/./, { women: "makeup-flagship" }],
  ],
  massage: [
    [/\b(foot|feet|hands?|head|neck|shoulders?|face|legs?|champi|reflexology|scrub|polish\w*|steam|sauna)\b/, NONE],
    [/\b(massages?|malish|spa)\b/, { women: "spa-massage-flagship" }],
  ],
};

/** The rule for this text; the catch-all is reported separately so other clues can be tried first. */
function ruleFor(rules: readonly Rule[], text: string): { pictures: Pictures; exact: boolean } | null {
  const rule = rules.find(([test]) => test.test(text));
  return rule ? { pictures: rule[1], exact: rule[0].source !== "." } : null;
}

/** Editorial asset id illustrating this kind of service, or null (then the category icon is shown). */
export function serviceArtworkId(
  entry: Pick<DashboardEntry, "name" | "parent" | "gender"> & { service?: Pick<ClassifiableService, "category" | "subcategory"> },
): string | null {
  const rules = RULES[entry.parent];
  // The library has no pictures of children, and an adult's haircut is not a child's.
  if (!rules || entry.gender === "KIDS") return null;
  const name = normalizeServiceText(entry.name);
  // "Upper Lip" says wax or thread only through the salon's own heading.
  const heading = normalizeServiceText(`${entry.service?.category ?? ""} ${entry.service?.subcategory ?? ""}`);
  if (entry.parent === "waxing" && /\b(wax\w*|rica)\b/.test(heading) && !/\bthread/.test(`${heading} ${name}`)) return null;

  let match = ruleFor(rules, name);
  if (!match?.exact) {
    // Hindi, Hinglish and misspelt names, through the same groups the search uses.
    const group = resolveServiceNameGroup(name);
    const byGroup = group && ruleFor(rules, group.id.replace(/-/g, " "));
    if (byGroup?.exact) match = byGroup;
  }
  if (!match) return null;
  const { women, men, any } = match.pictures;
  return (entry.gender === "WOMEN" ? women : entry.gender === "MEN" ? men : (any ?? women ?? men)) ?? null;
}
