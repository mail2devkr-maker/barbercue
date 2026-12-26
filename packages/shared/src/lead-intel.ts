import { z } from "zod";
import { normalizeContactPhone } from "./contact";
import {
  LEAD_KEYWORD_CATEGORY_KEYS,
  type LeadKeywordCategory,
} from "./lead-intel-keywords";

/**
 * FastQue Lead Intelligence: finds salon businesses and public business signals, scores them with
 * evidence, and hands good ones to the sales CRM. Everything deterministic lives here so the server,
 * the admin screen and the tests share one definition. Nothing here contacts anybody.
 *
 * Unknown is never treated as "no": a missing fact scores 0 but is listed in `unknown`, and
 * `possibleMax` shows what the score could become once it is known.
 */

// ---------- Vocabulary ----------

export const LEAD_SOURCES = {
  OVERTURE: {
    label: "Overture Maps",
    kind: "DISCOVERY",
    cost: "FREE",
    retentionDays: null,
    needs: null,
    note: "Open business listings (CDLA-Permissive 2.0, Apache 2.0). New release about once a month.",
  },
  OSM: {
    label: "OpenStreetMap",
    kind: "DISCOVERY",
    cost: "FREE",
    retentionDays: null,
    needs: null,
    note: 'ODbL: keep the "© OpenStreetMap contributors" credit. Few Indian salons and phone numbers.',
  },
  WEBSITE: {
    label: "Salon website",
    kind: "ENRICHMENT",
    cost: "FREE",
    retentionDays: null,
    needs: null,
    note: "Reads the salon's own public website; robots.txt is respected.",
  },
  GOOGLE_PLACES: {
    label: "Google Places check",
    kind: "VERIFICATION",
    cost: "PAID",
    retentionDays: null,
    needs: "GOOGLE_PLACES_API_KEY",
    note: "One lead at a time, on request. Google forbids storing its listings, so only the place ID is kept.",
  },
  FILE_IMPORT: {
    label: "Imported list",
    kind: "DISCOVERY",
    cost: "FREE",
    retentionDays: null,
    needs: null,
    note: "Lists FastQue may use: associations, suppliers, franchises, directories, field teams.",
  },
  MANUAL: {
    label: "Added by staff",
    kind: "SOCIAL",
    cost: "FREE",
    retentionDays: null,
    needs: null,
    note: "A public post that a team member found and pasted, with its link.",
  },
  YOUTUBE: {
    label: "YouTube",
    kind: "SOCIAL",
    cost: "FREE_QUOTA",
    retentionDays: 30,
    needs: "LEAD_INTEL_YOUTUBE_API_KEY",
    note: "Public comments through the official API. Data is deleted after 30 days. Google must accept this use first.",
  },
  INSTAGRAM: {
    label: "Instagram hashtags",
    kind: "SOCIAL",
    cost: "FREE_QUOTA",
    retentionDays: 30,
    needs: "LEAD_INTEL_INSTAGRAM_TOKEN, LEAD_INTEL_INSTAGRAM_USER_ID",
    note: "Needs a business account and Meta App Review (Public Content Access). 30 hashtags a week; authors are not shared.",
  },
  REDDIT: {
    label: "Reddit",
    kind: "SOCIAL",
    cost: "CONTRACT",
    retentionDays: 30,
    needs: "LEAD_INTEL_REDDIT_CLIENT_ID, LEAD_INTEL_REDDIT_CLIENT_SECRET",
    note: "Commercial use needs Reddit's written approval first.",
  },
  ENQUIRY: {
    label: "FastQue enquiry form",
    kind: "INBOUND",
    cost: "FREE",
    retentionDays: null,
    needs: null,
    note: "Salon owners who asked FastQue to contact them.",
  },
  META_LEAD_ADS: {
    label: "Facebook / Instagram lead ads",
    kind: "INBOUND",
    cost: "AD_SPEND",
    retentionDays: null,
    needs:
      "LEAD_INTEL_META_APP_SECRET, LEAD_INTEL_META_VERIFY_TOKEN, LEAD_INTEL_META_PAGE_TOKEN",
    note: "Receives forms people submit. FastQue never starts or pays for an ad here.",
  },
  GOOGLE_LEAD_FORM: {
    label: "Google Ads lead form",
    kind: "INBOUND",
    cost: "AD_SPEND",
    retentionDays: null,
    needs: "LEAD_INTEL_GOOGLE_LEAD_KEY",
    note: "Receives forms people submit. FastQue never starts or pays for an ad here.",
  },
} as const;
export type LeadSource = keyof typeof LEAD_SOURCES;
export const LEAD_SOURCE_KEYS = Object.keys(LEAD_SOURCES) as [
  LeadSource,
  ...LeadSource[],
];
/** Sources a scheduled run may use. The rest are on request or arrive by themselves. */
export const LEAD_RUN_SOURCES = [
  "OVERTURE",
  "OSM",
  "WEBSITE",
  "YOUTUBE",
  "INSTAGRAM",
  "REDDIT",
] as const;
export type LeadRunSource = (typeof LEAD_RUN_SOURCES)[number];

export const LEAD_BUSINESS_CATEGORIES = {
  UNISEX_SALON: "Hair salon",
  BEAUTY_SALON: "Beauty salon / parlour",
  BARBER: "Barbershop",
  SPA: "Spa",
  NAIL_SALON: "Nail salon",
  MAKEUP_ARTIST: "Makeup artist",
  SUPPLIER: "Salon supplier",
  OTHER: "Other beauty business",
} as const;
export type LeadBusinessCategory = keyof typeof LEAD_BUSINESS_CATEGORIES;
export const LEAD_BUSINESS_CATEGORY_KEYS = Object.keys(
  LEAD_BUSINESS_CATEGORIES,
) as [LeadBusinessCategory, ...LeadBusinessCategory[]];

export const LEAD_OWNER_STATUSES = {
  VERIFIED_OWNER: "Verified owner",
  SELF_DECLARED_OWNER: "Self-declared owner",
  PROBABLE_OWNER: "Probable owner",
  MANAGER: "Salon manager",
  GENERAL_CONTACT: "General business contact",
  UNKNOWN: "Unknown",
} as const;
export type LeadOwnerStatus = keyof typeof LEAD_OWNER_STATUSES;
export const LEAD_OWNER_STATUS_KEYS = Object.keys(LEAD_OWNER_STATUSES) as [
  LeadOwnerStatus,
  ...LeadOwnerStatus[],
];

export const LEAD_INTENT_LEVELS = {
  CONFIRMED: "Asked FastQue directly",
  EXPLICIT: "Said they want a solution",
  INFERRED: "Business need (inferred)",
  GENERAL: "Salon business, no need seen",
} as const;
export type LeadIntentLevel = keyof typeof LEAD_INTENT_LEVELS;
export const LEAD_INTENT_LEVEL_KEYS = Object.keys(LEAD_INTENT_LEVELS) as [
  LeadIntentLevel,
  ...LeadIntentLevel[],
];

export const LEAD_ROLES = {
  OWNER: "Salon owner",
  PROSPECTIVE_OWNER: "Planning a salon",
  MANAGER: "Salon manager",
  CUSTOMER: "Salon customer",
  JOB_SEEKER: "Job seeker",
  STUDENT: "Student / learner",
  SELLER: "Seller / promoter",
  UNKNOWN: "Not clear",
} as const;
export type LeadRole = keyof typeof LEAD_ROLES;
export const LEAD_ROLE_KEYS = Object.keys(LEAD_ROLES) as [
  LeadRole,
  ...LeadRole[],
];
export const LEAD_NOT_A_LEAD: readonly LeadRole[] = [
  "CUSTOMER",
  "JOB_SEEKER",
  "STUDENT",
  "SELLER",
];

export const LEAD_STATUSES = {
  NEW: "New",
  REVIEWED: "Reviewed",
  IN_CRM: "With sales (CRM)",
  ONBOARDED: "Onboarded",
  REJECTED: "Rejected",
  EXISTING_SALON: "Already on FastQue",
  MERGED: "Merged duplicate",
} as const;
export type LeadStatus = keyof typeof LEAD_STATUSES;
export const LEAD_STATUS_KEYS = Object.keys(LEAD_STATUSES) as [
  LeadStatus,
  ...LeadStatus[],
];
/** Statuses that still count as onboarding opportunities. */
export const LEAD_OPEN_STATUSES: readonly LeadStatus[] = [
  "NEW",
  "REVIEWED",
  "IN_CRM",
];

export const LEAD_OUTCOMES = {
  INTERESTED: "Interested",
  NOT_INTERESTED: "Not interested",
  OWNER_UNAVAILABLE: "Owner unavailable",
  INCORRECT_CONTACT: "Incorrect contact",
  NOT_SALON_OWNER: "Not a salon owner",
  USES_COMPETITOR: "Already using competitor software",
  DEMO_REQUESTED: "Demo requested",
  FOLLOW_UP: "Follow-up required",
  ONBOARDED: "Onboarded",
  INVALID_BUSINESS: "Invalid business",
  DUPLICATE: "Duplicate",
  CLOSED_BUSINESS: "Closed business",
} as const;
export type LeadOutcome = keyof typeof LEAD_OUTCOMES;
export const LEAD_OUTCOME_KEYS = Object.keys(LEAD_OUTCOMES) as [
  LeadOutcome,
  ...LeadOutcome[],
];
export const LEAD_POSITIVE_OUTCOMES: readonly LeadOutcome[] = [
  "INTERESTED",
  "DEMO_REQUESTED",
  "FOLLOW_UP",
  "ONBOARDED",
];
export const LEAD_NEGATIVE_OUTCOMES: readonly LeadOutcome[] = [
  "NOT_INTERESTED",
  "INCORRECT_CONTACT",
  "NOT_SALON_OWNER",
  "INVALID_BUSINESS",
  "DUPLICATE",
  "CLOSED_BUSINESS",
];

/** What a CRM lead status says about the prospect, so sales need not enter feedback twice. */
export const LEAD_OUTCOME_FROM_CRM: Record<string, LeadOutcome> = {
  INTERESTED: "INTERESTED",
  DEMO_SCHEDULED: "DEMO_REQUESTED",
  MEETING_COMPLETED: "INTERESTED",
  FOLLOW_UP: "FOLLOW_UP",
  CALLBACK_REQUESTED: "FOLLOW_UP",
  NO_ANSWER: "OWNER_UNAVAILABLE",
  LOST: "NOT_INTERESTED",
  DUPLICATE: "DUPLICATE",
  INVALID_CONTACT: "INCORRECT_CONTACT",
  ONBOARDED: "ONBOARDED",
};

// ---------- What FastQue can really offer ----------

/**
 * Business problem → FastQue feature. `available: false` means FastQue does NOT have it today: it is
 * shown to the team as an unmet need and never appears in a pitch (checked against the code, Dec 2026).
 */
export const LEAD_NEEDS = {
  WAITING: {
    problem: "Long waiting times",
    feature: "Live Queue",
    available: true,
    pitch:
      "Live Queue lets customers join from their phone and see their turn, so they do not have to wait outside.",
  },
  BOOKING: {
    problem: "No online booking",
    feature: "Online booking",
    available: true,
    pitch:
      "Customers can book a service and time online, and every booking is in one list.",
  },
  CUSTOMERS: {
    problem: "Not enough customers",
    feature: "Salon page, offers and QR",
    available: true,
    pitch:
      "The salon gets its own FastQue page that nearby customers can find, with offers and a QR code for the shop.",
  },
  RETENTION: {
    problem: "Customers do not come back",
    feature: "Packages and customer invites",
    available: true,
    pitch:
      "Prepaid service packages and invites help bring existing customers back.",
  },
  LOYALTY: {
    problem: "Wants loyalty points or referrals",
    feature: "Loyalty programme",
    available: false,
    pitch: "",
  },
  STAFF: {
    problem: "Managing staff",
    feature: "Staff and chair management",
    available: true,
    pitch:
      "Staff, chairs and working hours are managed in one place, with bookings per person.",
  },
  COMMISSION: {
    problem: "Staff salary or commission",
    feature: "Commission calculation",
    available: false,
    pitch: "",
  },
  HIRING: {
    problem: "Finding staff",
    feature: "FastQue Talent",
    available: false,
    pitch: "",
  },
  STOCK: {
    problem: "Product stock",
    feature: "Inventory",
    available: true,
    pitch: "Inventory keeps track of products and stock.",
  },
  BILLING: {
    problem: "Billing and daily accounts",
    feature: "Invoices and revenue reports",
    available: true,
    pitch: "Invoices and daily revenue reports replace the paper register.",
  },
  REMOTE: {
    problem: "Running the salon from away",
    feature: "Owner app and dashboard",
    available: true,
    pitch: "The owner can see bookings, queue and revenue from the phone.",
  },
  BRANCHES: {
    problem: "More than one branch",
    feature: "Several salons in one account",
    available: true,
    pitch: "One owner account can hold several salons and switch between them.",
  },
  SOFTWARE: {
    problem: "Looking for salon software",
    feature: "FastQue salon management",
    available: true,
    pitch:
      "FastQue brings booking, Live Queue, staff and reports together for Indian salons.",
  },
  NEW_SALON: {
    problem: "Opening a new salon",
    feature: "Digital setup from day one",
    available: true,
    pitch:
      "A new salon can start with its own page, online booking and QR code from opening day.",
  },
} as const;
export type LeadNeed = keyof typeof LEAD_NEEDS;
export const LEAD_NEED_KEYS = Object.keys(LEAD_NEEDS) as [
  LeadNeed,
  ...LeadNeed[],
];

/** A short opening for the salesperson. Uses only features FastQue has, and never claims interest. */
export function leadPitch(
  name: string,
  needs: readonly LeadNeed[],
  level: LeadIntentLevel,
): string {
  const usable = needs.filter((n) => LEAD_NEEDS[n].available).slice(0, 2);
  const opener =
    level === "CONFIRMED"
      ? `${name} asked FastQue to get in touch.`
      : level === "EXPLICIT"
        ? `A public post linked to ${name} asks for help with: ${
            needs
              .slice(0, 2)
              .map((n) => LEAD_NEEDS[n].problem.toLowerCase())
              .join(", ") || "salon software"
          }.`
        : `${name} has not shown interest in FastQue yet. Ask how they handle bookings and waiting today.`;
  const lines = (
    usable.length ? usable : (["BOOKING", "WAITING"] as LeadNeed[])
  ).map((n) => LEAD_NEEDS[n].pitch);
  return [opener, ...lines].join(" ");
}

// ---------- Text normalisation and keyword matching ----------

const SPELLING: Array<[RegExp, string]> = [
  [/\b(saloon|salun|sallon|saloan|selun|slon)(s?)\b/g, "salon$2"],
  [/\b(parlor|parler|parlar|palour|parlur|parloor)(s?)\b/g, "parlour$2"],
  [/\b(barbar|barbor|babar|barbour)(s?)\b/g, "barber$2"],
  [/\bbarber ?shop(s?)\b/g, "barbershop$1"],
  [/\b(chahye|chaiye|chahie|chaahiye|chiye|chahiy|chaheye)\b/g, "chahiye"],
  [/\b(kese|kaisay|kesay|kaisey)\b/g, "kaise"],
  [/\b(me|mai|main|mei|mein)\b/g, "mein"],
  [/\b(nai|nhi|nahin|nehi)\b/g, "nahi"],
  [/\b(he|h|hey)\b/g, "hai"],
  [/\b(hu|hun|hoo)\b/g, "hoon"],
  [/\b(custmer|costumer|coustmer|customar|custumer|cust)(s?)\b/g, "customer$2"],
  [/\b(softwear|softwere|sofware|softwar|sotware)\b/g, "software"],
  [/\b(managment|mangement|manegement)\b/g, "management"],
  [/\b(apointment|appoinment|appointmnt|apointmnt)\b/g, "appointment"],
  [/\b(beautition|beautican|beuticion|butician)\b/g, "beautician"],
  [/\b(badhae|badhaen|badaye|barhaye|badhayen)\b/g, "badhaye"],
  [/\b(plz|pls)\b/g, "please"],
  [/\b(sallery|selery)\b/g, "salary"],
];

/** Lower case, one spelling for common variants, punctuation to spaces. Keeps letters of every script. */
export function normalizeLeadText(text: string): string {
  let t = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{M}\p{N}#]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [re, to] of SPELLING) t = t.replace(re, to);
  return t;
}

const STOP = new Set([
  "a",
  "an",
  "the",
  "for",
  "of",
  "to",
  "in",
  "on",
  "my",
  "and",
  "is",
  "ka",
  "ki",
  "ke",
  "mein",
  "hai",
  "hain",
  "ko",
  "se",
]);

export interface LeadKeywordRef {
  id: string;
  phrase: string;
  category: LeadKeywordCategory;
}
export interface LeadKeywordHit extends LeadKeywordRef {
  exact: boolean;
}

/** Exact phrase, or every meaningful word of it close together in any order. */
export function matchLeadKeywords(
  text: string,
  keywords: readonly LeadKeywordRef[],
): LeadKeywordHit[] {
  const t = normalizeLeadText(text);
  if (!t) return [];
  const padded = ` ${t} `;
  const words = t.split(" ");
  const at = new Map<string, number[]>();
  words.forEach((w, i) => at.set(w, [...(at.get(w) ?? []), i]));
  const hits: LeadKeywordHit[] = [];
  for (const k of keywords) {
    const p = normalizeLeadText(k.phrase);
    if (!p) continue;
    if (padded.includes(` ${p} `)) {
      hits.push({ ...k, exact: true });
      continue;
    }
    const need = [...new Set(p.split(" ").filter((w) => !STOP.has(w)))];
    if (need.length < 3 || p.startsWith("#")) continue;
    const spots = need.map((w) => at.get(w));
    if (spots.some((s) => !s)) continue;
    const window = need.length + 4;
    if (
      spots[0]!.some((i) =>
        spots.every((s) => s!.some((j) => Math.abs(j - i) <= window)),
      )
    )
      hits.push({ ...k, exact: false });
  }
  return hits;
}

// ---------- Intent rules ----------

export interface LeadIntent {
  role: LeadRole;
  roleConfidence: number;
  level: LeadIntentLevel;
  category: LeadKeywordCategory | null;
  needs: LeadNeed[];
  competitor: string | null;
  /** 0–1: how strongly the text states it. */
  strength: number;
  isLead: boolean;
  /** True when the rules are unsure and a model (or a person) should look. */
  ambiguous: boolean;
  reasons: string[];
}

const SALON =
  /\b(salon|parlour|barbershop|barber|spa|nai ki dukan)\b|सैलून|पार्लर|नाई|ਸੈਲੂਨ|সেলুন|পার্লার|સલૂન|சலூன்|సెలూన్|ಸಲೂನ್|സലൂൺ/;
const RULES = {
  owner:
    /\b(my|our|mera|meri|mere|hamara|hamari|hamare|apna|apni|apne) (own |new |beauty |hair |unisex |small |chota |ladies |gents )*(salon|parlour|barbershop|spa|shop|dukan)\b|\bi (own|run|have|started) (a |an |my |the )*(\w+ )?(salon|parlour|barbershop|spa)|\b(salon|parlour|barbershop) (owner|founder|proprietor|ka malik|malik) (here|hoon|hai)?|\bowner of [\w ]{0,40}(salon|parlour|barbershop)|\bmein (salon|parlour) (chalata|chalati)|\b(salon|parlour|barbershop) (chalata|chalati) (hoon|hai)|\bfounder and creative director\b|मेरा सैलून|मेरे सैलून|मेरा पार्लर|मेरे पार्लर|हमारा सैलून|हमारे सैलून/,
  prospective:
    /\b(open|opening|start|starting|setup|set up|launch|launching|kholna|khol|kholne|khole|kholu|kholunga|kholungi)\b.{0,40}\b(salon|parlour|barbershop|spa)\b|\b(salon|parlour|barbershop|spa)\b.{0,30}\b(kholna|khol raha|khol rahi|khole|kholu|kholne|shuru karna|opening soon|coming soon|startup|setup cost|business plan)\b|(सैलून|पार्लर) (खोलना|खोल|शुरू)/,
  manager:
    /\b(i manage|manager (at|of)|mein manager|salon manager here|i am (the |a )*manager)\b/,
  hiring:
    /\b(need|needed|hiring|required|require|wanted|want|chahiye|looking for|urgent|urgently|vacancy)\b.{0,40}\b(barber|stylist|beautician|hairdresser|hair dresser|karigar|staff|receptionist|helper)s?\b|\b(barber|stylist|beautician|hairdresser|karigar|staff|receptionist|helper)s?\b.{0,30}\b(chahiye|required|needed|wanted|vacancy|nahi mil)\b|कारीगर चाहिए|स्टाफ चाहिए/,
  jobSeeker:
    /\b(job|naukri|kaam|work)\b.{0,25}\b(chahiye|dhund|dhoond|search|needed|need|do please|dila)\b|\b(looking for|need|want|searching for|search) (a |any |some )*(\w+ ){0,3}(job|naukri|work)\b|\bi am (a )?(barber|beautician|hair stylist|stylist|fresher)\b.{0,60}\b(job|work|vacancy|experience)\b|\b(any|koi) (vacancy|job)\b|नौकरी चाहिए|काम चाहिए/,
  customer:
    /\b(near mein|haircut (karwana|karana|kahan|price|rate)|which salon|best salon in|achha salon|accha salon|suggest (a |mein )*(good |best )?(salon|parlour) (in|near|for)|bridal (makeup|package)|price of (haircut|facial)|(haircut|facial|makeup|waxing|threading|keratin|smoothening).{0,30}(price|rate|cost|charge|kitna|kitne)|appointment for|my hair|mere baal|got my (hair|haircut)|visited (this|the) salon)\b/,
  student:
    /\b(course|courses|academy fees|learn|sikhna|seekhna|class|classes|training institute|tutorial|student|certificate|diploma)\b/,
  seller:
    /\b(we (sell|supply|provide|offer|manufacture)|dm (for|to) (order|price)|wholesale|dealer|distributor of|buy now|order now|our software|book a demo|link in bio|contact us for)\b/,
  seeks:
    /\b(need|want|looking for|chahiye|suggest|recommend|recommendation|batao|bataye|bataiye|koi|which|best|any|price|cost|demo|trial|alternative|solution|help|please|kaise|how|switch|switching)\b|चाहिए|बताओ|बताइए|कैसे|कोई/,
  software:
    /\b(software|app|application|crm|pos|system|platform)\b|ऐप|सॉफ्टवेयर/,
};
const NEEDS: Array<[LeadNeed, RegExp]> = [
  [
    "WAITING",
    /\b(waiting|wait|queues?|line lag|line lagti|token|bheed|rush|crowd|overcrowd|overcrowding)\b|भीड़|लाइन/,
  ],
  [
    "BOOKING",
    /\b(booking|bookings|appointment|appointments|no show|scheduling|slot|double booking|diary)\b|बुकिंग|अपॉइंटमेंट/,
  ],
  [
    "CUSTOMERS",
    /\b(more customer|more customers|customer (kam|nahi|kaise|bahut kam)|customers (kam|nahi|kaise|bahut kam)|less customer|less customers|no customer|no customers|footfall|marketing|promotion|advertis\w*|grahak|visibility|business (down|slow|not growing|kaise badhaye|badhaye)|sale (kam|kaise)|customer acquisition|instagram marketing)\b|ग्राहक/,
  ],
  [
    "RETENTION",
    /\b(retention|repeat customer|repeat customers|customers? (do not|dont|not) (return|come back)|wapas nahi|dobara nahi|membership|package)\b/,
  ],
  ["LOYALTY", /\b(loyalty|referral|reward points)\b/],
  [
    "COMMISSION",
    /\b(commission calculation|staff commission|salary|incentive|payroll|attendance)\b/,
  ],
  ["HIRING", RULES.hiring],
  [
    "STAFF",
    /\b(staff (management|manage|scheduling|performance|kaise)|manage staff|employee management|staff leaving|employee leaving|staff chhod|chairs?)\b/,
  ],
  ["STOCK", /\b(inventory|stock|product (consumption|chori|missing))\b/],
  [
    "BILLING",
    /\b(billing|bill|gst|hisab|accounting|accounts|daily (income|sales|kamai)|cash|kamai|expense|kharcha|profit)\b|हिसाब/,
  ],
  [
    "REMOTE",
    /\b(remote|remotely|from home|ghar se|cannot (be|sit) at (the )?(salon|shop)|dur se)\b/,
  ],
  [
    "BRANCHES",
    /\b(branch|branches|chain|outlets?|second (salon|branch|outlet)|dusri branch|nayi branch|franchise)\b|ब्रांच/,
  ],
];
export const LEAD_COMPETITORS = [
  "fresha",
  "booksy",
  "billu barber",
  "invoay",
  "zoca",
  "zenoti",
  "dingg",
  "miosalon",
  "salonist",
  "respark",
  "vagaro",
  "treatwell",
  "urban company",
] as const;
const UNHAPPY =
  /\b(expensive|costly|mehenga|mehnga|hidden|not working|problem|bad|worst|issue|alternative|switch|switching|leave|leaving|commission|bekar|poor support|refund)\b/;

const CATEGORY_FOR_NEED: Partial<Record<LeadNeed, LeadKeywordCategory>> = {
  WAITING: "WAITING",
  BOOKING: "WAITING",
  CUSTOMERS: "GROWTH",
  RETENTION: "GROWTH",
  LOYALTY: "GROWTH",
  STAFF: "STAFF",
  COMMISSION: "STAFF",
  HIRING: "STAFF",
  STOCK: "FINANCE",
  BILLING: "FINANCE",
  REMOTE: "EXPANSION",
  BRANCHES: "EXPANSION",
};

/**
 * Reads one public text. Context decides, not single words: "need a barber for my salon" is an owner
 * hiring, "looking for a barber job" is a job seeker. It can never return CONFIRMED: only someone who
 * contacts FastQue has confirmed interest.
 */
export function analyseLeadText(
  text: string,
  keywords: readonly LeadKeywordRef[] = [],
): LeadIntent & { hits: LeadKeywordHit[] } {
  const t = normalizeLeadText(text.replace(/([a-z])no-show/gi, "$1 no show"));
  const hits = matchLeadKeywords(text, keywords);
  const reasons: string[] = [];
  const has = (re: RegExp) => re.test(t);
  const salon = has(SALON);
  const owner = has(RULES.owner);
  const prospective = has(RULES.prospective);
  const hiring = has(RULES.hiring);
  const jobSeeker = has(RULES.jobSeeker);
  const competitor =
    LEAD_COMPETITORS.find((c) => ` ${t} `.includes(` ${c} `)) ?? null;
  const software = has(RULES.software) && (salon || !!competitor);
  const seeks = has(RULES.seeks);

  let role = "UNKNOWN" as LeadRole;
  let roleConfidence = 0.2;
  const set = (r: LeadRole, c: number, why: string) => {
    role = r;
    roleConfidence = c;
    reasons.push(why);
  };
  if (jobSeeker && !(owner && hiring))
    set("JOB_SEEKER", 0.85, "Asks for a job");
  else if (has(RULES.seller) && !owner)
    set("SELLER", 0.75, "Selling or promoting something");
  else if (owner) set("OWNER", 0.8, "Speaks about their own salon");
  else if (has(RULES.manager) && salon)
    set("MANAGER", 0.7, "Says they manage a salon");
  else if (has(RULES.customer) && !software)
    set("CUSTOMER", 0.8, "Looks for a salon service");
  else if (has(RULES.student) && !software && !hiring)
    set("STUDENT", 0.7, "About learning or courses");
  else if (prospective)
    set("PROSPECTIVE_OWNER", 0.7, "Talks about opening a salon");
  else if (hiring && salon) set("OWNER", 0.55, "Hiring for a salon");
  else if (software && seeks) set("OWNER", 0.5, "Looks for salon software");

  const needs = NEEDS.filter(([, re]) => has(re)).map(([n]) => n);
  if (prospective && !needs.includes("NEW_SALON")) needs.unshift("NEW_SALON");
  if (software && seeks) needs.unshift("SOFTWARE");
  if (needs.length)
    reasons.push(
      `Mentions: ${needs.map((n) => LEAD_NEEDS[n].problem.toLowerCase()).join(", ")}`,
    );

  const notLead = LEAD_NOT_A_LEAD.includes(role);
  const business =
    role === "OWNER" || role === "MANAGER" || role === "PROSPECTIVE_OWNER";
  let level: LeadIntentLevel = "GENERAL";
  let strength = salon ? 0.2 : 0;
  let category: LeadKeywordCategory | null = null;
  if (!notLead) {
    if (competitor && has(UNHAPPY)) {
      level = "EXPLICIT";
      strength = 0.85;
      category = "COMPETITOR";
      reasons.push(`Unhappy with or comparing ${competitor}`);
    } else if (software && seeks) {
      level = "EXPLICIT";
      strength = 0.9;
      category = "SOFTWARE";
      reasons.push("Asks for salon software");
    } else if (business && needs.length && seeks) {
      // The owner asks for help with a real problem, e.g. "customers bahut kam aa rahe hain, koi solution batao".
      level = needs.every((n) => n === "HIRING" || n === "NEW_SALON")
        ? "INFERRED"
        : "EXPLICIT";
      strength = level === "EXPLICIT" ? 0.75 : 0.5;
    } else if (business && needs.length) {
      level = "INFERRED";
      strength = 0.5;
    }
    if (!category && needs.length)
      category =
        needs[0] === "NEW_SALON"
          ? "NEW_SALON"
          : (CATEGORY_FOR_NEED[needs[0]] ?? null);
    if (!category)
      category =
        hits.find((h) => h.category !== "NEGATIVE" && h.category !== "HASHTAG")
          ?.category ?? null;
  } else category = "NEGATIVE";

  const negativeHit = hits.some((h) => h.category === "NEGATIVE" && h.exact);
  const isLead =
    !notLead &&
    !(negativeHit && role === "UNKNOWN") &&
    (business || level === "EXPLICIT");
  const positiveHit = hits.some((h) => h.category !== "NEGATIVE");
  return {
    role,
    roleConfidence,
    level,
    category,
    needs,
    competitor,
    strength: Math.round(strength * 100) / 100,
    isLead,
    ambiguous:
      (role === "UNKNOWN" && (salon || positiveHit)) ||
      (business && roleConfidence < 0.6) ||
      (notLead && positiveHit && roleConfidence < 0.8),
    reasons,
    hits,
  };
}

/** What a model may answer. CONFIRMED is not offered: a model cannot confirm interest in FastQue. */
export const leadModelIntentSchema = z
  .object({
    role: z.enum(LEAD_ROLE_KEYS),
    level: z.enum(["EXPLICIT", "INFERRED", "GENERAL"]),
    needs: z.array(z.enum(LEAD_NEED_KEYS)).max(6),
    confidence: z.number().min(0).max(1),
    evidence: z.string().max(300),
    language: z.string().max(20),
  })
  .strict();
export type LeadModelIntent = z.infer<typeof leadModelIntentSchema>;

// ---------- Scoring ----------

export const LEAD_SCORE_DIMENSIONS = {
  buying: "Explicit buying intent",
  feature: "FastQue feature relevance",
  need: "Business need or pain point",
  owner: "Owner or decision-maker confidence",
  contact: "Contact availability",
  geo: "Geographic relevance",
  recency: "Signal recency",
} as const;
export type LeadScoreDimension = keyof typeof LEAD_SCORE_DIMENSIONS;
export const LEAD_SCORE_DIMENSION_KEYS = Object.keys(
  LEAD_SCORE_DIMENSIONS,
) as LeadScoreDimension[];
export type LeadScoreWeights = Record<LeadScoreDimension, number>;
export const LEAD_DEFAULT_WEIGHTS: LeadScoreWeights = {
  buying: 30,
  feature: 20,
  need: 15,
  owner: 15,
  contact: 10,
  geo: 5,
  recency: 5,
};

const weight = z.number().int().min(0).max(100);
export const leadWeightsSchema = z
  .object({
    buying: weight,
    feature: weight,
    need: weight,
    owner: weight,
    contact: weight,
    geo: weight,
    recency: weight,
  })
  .strict()
  .refine((w) => Object.values(w).reduce((a, b) => a + b, 0) === 100, {
    message: "The weights must add up to 100.",
  });

export const LEAD_BANDS = {
  VERY_HOT: "Very hot",
  HOT: "Hot",
  WARM: "Warm",
  COLD: "Cold",
  LOW: "Low priority",
} as const;
export type LeadBand = keyof typeof LEAD_BANDS;
export const LEAD_BAND_KEYS = Object.keys(LEAD_BANDS) as [
  LeadBand,
  ...LeadBand[],
];
export const leadBand = (score: number): LeadBand =>
  score >= 90
    ? "VERY_HOT"
    : score >= 80
      ? "HOT"
      : score >= 60
        ? "WARM"
        : score >= 40
          ? "COLD"
          : "LOW";

export interface LeadScoreSignal {
  level: LeadIntentLevel;
  strength: number;
  needs: LeadNeed[];
  at: Date;
  role: LeadRole;
}
export interface LeadScoreInput {
  signals: LeadScoreSignal[];
  ownerStatus: LeadOwnerStatus;
  hasPhone: boolean;
  hasEmail: boolean;
  hasSocial: boolean;
  /** Null when the location or the search area is not known. */
  distanceKm: number | null;
  radiusKm: number | null;
  /** From reading the salon's own website; null when it was not checked. */
  onlineBooking: boolean | null;
  branches: number | null;
  now?: Date;
}
export interface LeadScorePart {
  dimension: LeadScoreDimension;
  points: number;
  max: number;
  known: boolean;
  why: string;
}
export interface LeadScoreResult {
  score: number;
  possibleMax: number;
  band: LeadBand;
  parts: LeadScorePart[];
  unknown: LeadScoreDimension[];
  needs: LeadNeed[];
  level: LeadIntentLevel;
}

const OWNER_VALUE: Record<LeadOwnerStatus, number> = {
  VERIFIED_OWNER: 1,
  SELF_DECLARED_OWNER: 0.85,
  PROBABLE_OWNER: 0.6,
  MANAGER: 0.6,
  GENERAL_CONTACT: 0.25,
  UNKNOWN: 0,
};
const LEVEL_RANK: Record<LeadIntentLevel, number> = {
  CONFIRMED: 3,
  EXPLICIT: 2,
  INFERRED: 1,
  GENERAL: 0,
};

export function scoreLead(
  i: LeadScoreInput,
  w: LeadScoreWeights = LEAD_DEFAULT_WEIGHTS,
): LeadScoreResult {
  const now = (i.now ?? new Date()).getTime();
  const strongest = [...i.signals].sort(
    (a, b) =>
      LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.strength - a.strength,
  )[0];
  const level = strongest?.level ?? "GENERAL";
  const needs = [...new Set(i.signals.flatMap((s) => s.needs))];
  if ((i.branches ?? 0) > 1 && !needs.includes("BRANCHES"))
    needs.push("BRANCHES");
  if (i.onlineBooking === false && !needs.includes("BOOKING"))
    needs.push("BOOKING");
  const usable = needs.filter((n) => LEAD_NEEDS[n].available);
  const parts: LeadScorePart[] = [];
  const add = (
    dimension: LeadScoreDimension,
    value: number | null,
    why: string,
  ) =>
    parts.push({
      dimension,
      points:
        value == null
          ? 0
          : Math.round(w[dimension] * Math.min(1, Math.max(0, value)) * 10) /
            10,
      max: w[dimension],
      known: value != null,
      why,
    });

  const buying = i.signals.filter(
    (s) => s.level === "CONFIRMED" || s.level === "EXPLICIT",
  );
  add(
    "buying",
    buying.length
      ? Math.max(
          ...buying.map((s) => (s.level === "CONFIRMED" ? 1 : s.strength)),
        )
      : null,
    buying.length ? LEAD_INTENT_LEVELS[level] : "No buying signal seen yet",
  );
  add(
    "feature",
    usable.length
      ? Math.min(
          1,
          0.5 +
            0.25 * (usable.length - 1) +
            (level === "CONFIRMED" || level === "EXPLICIT" ? 0.25 : 0),
        )
      : needs.length
        ? 0
        : null,
    usable.length
      ? `Fits: ${usable.map((n) => LEAD_NEEDS[n].feature).join(", ")}`
      : needs.length
        ? "The need seen is not something FastQue offers today"
        : "No need known yet",
  );
  const pain = i.signals.filter((s) => s.needs.length);
  add(
    "need",
    pain.length
      ? Math.max(
          ...pain.map((s) =>
            s.level === "CONFIRMED"
              ? 0.9
              : s.level === "EXPLICIT"
                ? Math.max(0.8, s.strength)
                : 0.6,
          ),
        )
      : needs.length
        ? 0.3
        : null,
    needs.length
      ? needs.map((n) => LEAD_NEEDS[n].problem).join(", ")
      : "No need known yet",
  );
  add(
    "owner",
    i.ownerStatus === "UNKNOWN" ? null : OWNER_VALUE[i.ownerStatus],
    LEAD_OWNER_STATUSES[i.ownerStatus],
  );
  const contact =
    (i.hasPhone ? 0.7 : 0) + (i.hasEmail ? 0.15 : 0) + (i.hasSocial ? 0.15 : 0);
  add(
    "contact",
    contact || null,
    contact
      ? [
          i.hasPhone && "phone",
          i.hasEmail && "email",
          i.hasSocial && "social page",
        ]
          .filter(Boolean)
          .join(", ")
      : "No public contact found",
  );
  const near =
    i.distanceKm != null && i.radiusKm
      ? i.distanceKm <= i.radiusKm
        ? 1 - 0.5 * (i.distanceKm / i.radiusKm)
        : 0
      : null;
  add(
    "geo",
    near,
    near == null
      ? "Location not known"
      : `${i.distanceKm!.toFixed(1)} km from the area centre`,
  );
  const latest = i.signals.length
    ? Math.max(...i.signals.map((s) => s.at.getTime()))
    : null;
  const days = latest == null ? null : Math.max(0, (now - latest) / 86_400_000);
  add(
    "recency",
    days == null
      ? null
      : days <= 7
        ? 1
        : days <= 30
          ? 0.7
          : days <= 90
            ? 0.4
            : 0.1,
    days == null
      ? "No dated signal"
      : `Latest signal ${Math.floor(days)} days ago`,
  );

  const score = Math.round(parts.reduce((s, p) => s + p.points, 0));
  const unknown = parts.filter((p) => !p.known).map((p) => p.dimension);
  return {
    score,
    possibleMax: Math.min(
      100,
      Math.round(score + unknown.reduce((s, d) => s + w[d], 0)),
    ),
    band: leadBand(score),
    parts,
    unknown,
    needs,
    level,
  };
}

/**
 * Order for leads nobody has heard from yet: how easy and sensible it is to approach them. Separate
 * from the score on purpose, so a good listing is never shown as buying interest.
 */
export function leadFit(i: {
  category: LeadBusinessCategory;
  hasPhone: boolean;
  hasSocial: boolean;
  hasEmail: boolean;
  dataConfidence: number;
  distanceKm: number | null;
  radiusKm: number | null;
  open: boolean | null;
}): number {
  if (i.open === false) return 0;
  const core = {
    UNISEX_SALON: 30,
    BARBER: 30,
    BEAUTY_SALON: 28,
    SPA: 18,
    NAIL_SALON: 18,
    MAKEUP_ARTIST: 8,
    SUPPLIER: 0,
    OTHER: 5,
  }[i.category];
  const near =
    i.distanceKm != null && i.radiusKm
      ? Math.max(0, 1 - i.distanceKm / i.radiusKm) * 10
      : 0;
  return Math.round(
    core +
      (i.hasPhone ? 25 : 0) +
      (i.hasSocial ? 5 : 0) +
      (i.hasEmail ? 5 : 0) +
      (i.dataConfidence / 100) * 25 +
      near,
  );
}

export interface LeadConfidence {
  existence: number;
  location: number;
  owner: number;
  decisionMaker: number;
  contact: number;
  need: number;
  interest: number;
}
/** 0–100: how sure we are of the facts, whatever the score says. */
export const leadDataConfidence = (c: LeadConfidence) =>
  Math.round(
    c.existence * 0.4 + c.location * 0.25 + c.contact * 0.25 + c.owner * 0.1,
  );

// ---------- Identity and duplicates ----------

const GENERIC = new Set([
  "salon",
  "parlour",
  "beauty",
  "hair",
  "unisex",
  "the",
  "and",
  "spa",
  "barbershop",
  "barber",
  "mens",
  "men",
  "ladies",
  "gents",
  "family",
  "studio",
  "n",
  "by",
  "makeover",
  "makeovers",
  "makeup",
  "nail",
  "nails",
  "academy",
  "pvt",
  "ltd",
  "shop",
  "care",
  "noida",
  "greater",
  "ghaziabad",
  "delhi",
  "india",
  "gurgaon",
  "gurugram",
  "faridabad",
  "indirapuram",
  "west",
  "extension",
  "sector",
]);
export const leadNameKey = (name: string) =>
  normalizeLeadText(name).replace(/#/g, "").replace(/\s+/g, " ").trim();
/** The part of the name that tells two salons apart ("Looks Unisex Salon Noida" → "looks"). */
export const leadBrandKey = (name: string) => {
  const words = leadNameKey(name).split(" ").filter(Boolean);
  const own = words.filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w));
  return (own.length ? own : words).join(" ");
};
const grams = (s: string) => {
  const p = ` ${s} `;
  const out = new Map<string, number>();
  for (let i = 0; i < p.length - 1; i++)
    out.set(p.slice(i, i + 2), (out.get(p.slice(i, i + 2)) ?? 0) + 1);
  return out;
};
/** 0–1 similarity of the telling part of two names (letter pairs, so small spelling changes still match). */
export function leadNameSimilarity(a: string, b: string): number {
  const x = leadBrandKey(a);
  const y = leadBrandKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const ga = grams(x);
  const gb = grams(y);
  let same = 0;
  for (const [g, n] of ga) same += Math.min(n, gb.get(g) ?? 0);
  const total =
    [...ga.values()].reduce((s, n) => s + n, 0) +
    [...gb.values()].reduce((s, n) => s + n, 0);
  return (2 * same) / total;
}
export function leadDistanceKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * r) / 2) ** 2 +
    Math.cos(aLat * r) *
      Math.cos(bLat * r) *
      Math.sin(((bLng - aLng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const leadPhone = (raw: string | null | undefined): string | null => {
  const p = normalizeContactPhone(raw);
  if (p) return p;
  // Indian landlines ("+91 120 432 1000") are fine business contacts too.
  const d = (raw ?? "")
    .replace(/\D/g, "")
    .replace(/^(?:0|91)(?=[1-9]\d{9}$)/, "");
  return /^[1-9]\d{9}$/.test(d) ? `+91${d}` : null;
};
/** Site name without www. Shared platforms are not an identity. */
export function leadDomain(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const h = new URL(
      /^https?:\/\//i.test(url) ? url : `https://${url}`,
    ).hostname
      .toLowerCase()
      .replace(/^www\./, "");
    return !h.includes(".") ||
      /(^|\.)(facebook|instagram|google|goo|youtube|youtu|linkedin|justdial|sulekha|wixsite|blogspot|wordpress|business|g|wa|whatsapp|linktr|bit|magicpin|urbancompany|zomato|nearbuy|indiamart|jsdl)\.(com|gl|ee|site|page|me|in|ly|be|co)$/.test(
        h,
      )
      ? null
      : h;
  } catch {
    return null;
  }
}

export interface LeadIdentity {
  name: string;
  phone: string | null;
  lat: number | null;
  lng: number | null;
  city: string | null;
  domain: string | null;
}
export type LeadMatchVerdict = "SAME" | "BRANCH" | "REVIEW" | "DIFFERENT";
/**
 * SAME merges automatically; REVIEW asks a person; BRANCH is another shop of one chain and is kept
 * apart. Only strong evidence merges, because a wrong merge hides a real salon.
 */
export function compareLeads(
  a: LeadIdentity,
  b: LeadIdentity,
): { verdict: LeadMatchVerdict; reason: string } {
  const sim = leadNameSimilarity(a.name, b.name);
  const phone = !!a.phone && a.phone === b.phone;
  const domain = !!a.domain && a.domain === b.domain;
  const km =
    a.lat != null && a.lng != null && b.lat != null && b.lng != null
      ? leadDistanceKm(a.lat, a.lng, b.lat, b.lng)
      : null;
  const sameCity =
    !!a.city && !!b.city && leadNameKey(a.city) === leadNameKey(b.city);
  const m =
    km == null
      ? ""
      : `, ${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} apart`;
  if (phone) {
    if (sim >= 0.7)
      return km == null || km <= 0.5
        ? { verdict: "SAME", reason: `Same phone and name${m}` }
        : { verdict: "BRANCH", reason: `Same phone and name${m}` };
    return km != null && km > 2
      ? { verdict: "BRANCH", reason: `Same phone, other name${m}` }
      : { verdict: "REVIEW", reason: `Same phone, other name${m}` };
  }
  if (km != null) {
    if (sim >= 0.9 && km <= 0.1)
      return a.phone && b.phone
        ? { verdict: "REVIEW", reason: `Same name, other phone${m}` }
        : { verdict: "SAME", reason: `Same name${m}` };
    if (sim >= 0.75 && km <= 0.15)
      return { verdict: "REVIEW", reason: `Similar name${m}` };
    if (domain || (sim >= 0.9 && leadBrandKey(a.name).length >= 5 && km <= 60))
      return {
        verdict: "BRANCH",
        reason: `${domain ? "Same website" : "Same name"}${m}`,
      };
    return { verdict: "DIFFERENT", reason: "" };
  }
  if (sim >= 0.95 && sameCity)
    return {
      verdict: "REVIEW",
      reason: "Same name and city, exact place not known",
    };
  if (domain)
    return { verdict: "REVIEW", reason: "Same website, exact place not known" };
  return { verdict: "DIFFERENT", reason: "" };
}

// ---------- Schedule (India time) ----------

export const LEAD_FREQUENCIES = [
  "HOURLY",
  "DAILY",
  "WEEKLY",
  "MANUAL",
] as const;
export type LeadFrequency = (typeof LEAD_FREQUENCIES)[number];
const IST_MS = 5.5 * 3600_000;
/** The next start strictly after `after`. Weekly runs on Monday. */
export function nextLeadRunAt(
  frequency: LeadFrequency,
  hourIst: number,
  after: Date,
): Date | null {
  if (frequency === "MANUAL") return null;
  const local = new Date(after.getTime() + IST_MS);
  if (frequency === "HOURLY")
    return new Date(
      Date.UTC(
        local.getUTCFullYear(),
        local.getUTCMonth(),
        local.getUTCDate(),
        local.getUTCHours() + 1,
      ) - IST_MS,
    );
  const next = new Date(
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate(),
      hourIst,
    ),
  );
  if (next.getTime() <= local.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  if (frequency === "WEEKLY")
    while (next.getUTCDay() !== 1) next.setUTCDate(next.getUTCDate() + 1);
  return new Date(next.getTime() - IST_MS);
}

// ---------- Settings and requests ----------

const perSource = z
  .object({
    enabled: z.boolean(),
    dailyRequests: z.number().int().min(0).max(10_000),
    minHoursBetweenRuns: z.number().int().min(0).max(720),
  })
  .strict();
export const leadSettingsSchema = z
  .object({
    dailyTargetPerCity: z.number().int().min(1).max(1000),
    minScore: z.number().int().min(0).max(100),
    categories: z.array(z.enum(LEAD_BUSINESS_CATEGORY_KEYS)).min(1),
    languages: z.array(z.enum(["en", "hi", "hinglish"])).min(1),
    sources: z
      .object({
        OVERTURE: perSource,
        OSM: perSource,
        WEBSITE: perSource,
        YOUTUBE: perSource,
        INSTAGRAM: perSource,
        REDDIT: perSource,
        GOOGLE_PLACES: perSource,
      })
      .strict(),
    aiEnabled: z.boolean(),
    aiMaxPerRun: z.number().int().min(0).max(500),
    dailyBudgetUsd: z.number().min(0).max(100),
    monthlyBudgetUsd: z.number().min(0).max(1000),
    signalRetentionDays: z.number().int().min(7).max(365),
    rejectedRetentionDays: z.number().int().min(30).max(730),
  })
  .strict();
export type LeadSettings = z.infer<typeof leadSettingsSchema>;
/** Only free map data and the salon's own website are on. Nothing that costs money or needs approval is. */
export const LEAD_DEFAULT_SETTINGS: LeadSettings = {
  dailyTargetPerCity: 100,
  minScore: 70,
  categories: ["UNISEX_SALON", "BEAUTY_SALON", "BARBER", "SPA", "NAIL_SALON"],
  languages: ["en", "hi", "hinglish"],
  sources: {
    OVERTURE: { enabled: true, dailyRequests: 2000, minHoursBetweenRuns: 24 },
    OSM: { enabled: false, dailyRequests: 20, minHoursBetweenRuns: 168 },
    WEBSITE: { enabled: true, dailyRequests: 300, minHoursBetweenRuns: 0 },
    YOUTUBE: { enabled: false, dailyRequests: 60, minHoursBetweenRuns: 24 },
    INSTAGRAM: { enabled: false, dailyRequests: 60, minHoursBetweenRuns: 24 },
    REDDIT: { enabled: false, dailyRequests: 60, minHoursBetweenRuns: 24 },
    GOOGLE_PLACES: {
      enabled: false,
      dailyRequests: 20,
      minHoursBetweenRuns: 0,
    },
  },
  aiEnabled: false,
  aiMaxPerRun: 50,
  dailyBudgetUsd: 0,
  monthlyBudgetUsd: 0,
  signalRetentionDays: 180,
  rejectedRetentionDays: 365,
};

const words = (max: number) => z.string().trim().min(1).max(max);
const opt = (max: number) => z.string().trim().max(max).optional().nullable();
export const leadAreaSchema = z
  .object({
    name: words(120),
    city: words(80),
    state: words(80),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .default("IN"),
    district: opt(80),
    pinCodes: z
      .array(z.string().regex(/^\d{6}$/))
      .max(50)
      .default([]),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    radiusKm: z.number().min(1).max(50),
    enabled: z.boolean(),
    priority: z.number().int().min(1).max(100).default(50),
    frequency: z.enum(LEAD_FREQUENCIES),
    hourIst: z.number().int().min(0).max(23),
  })
  .strict();
export type LeadAreaInput = z.infer<typeof leadAreaSchema>;

export const leadKeywordCreateSchema = z
  .object({
    phrases: z.array(words(120)).min(1).max(100),
    category: z.enum(LEAD_KEYWORD_CATEGORY_KEYS),
  })
  .strict();
export const leadKeywordUpdateSchema = z
  .object({ status: z.enum(["ACTIVE", "DISABLED", "REJECTED"]) })
  .strict();
export const LEAD_KEYWORD_STATUSES = [
  "ACTIVE",
  "DISABLED",
  "SUGGESTED",
  "REJECTED",
] as const;
export type LeadKeywordStatus = (typeof LEAD_KEYWORD_STATUSES)[number];

export const leadRunSchema = z
  .object({
    areaIds: z.array(z.string().uuid()).max(50).optional(),
    sources: z.array(z.enum(LEAD_RUN_SOURCES)).max(6).optional(),
    force: z.boolean().optional(),
  })
  .strict();
export type LeadRunInput = z.infer<typeof leadRunSchema>;

const flag = z.enum(["true", "false"]).optional();
export const leadListQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    status: z.string().trim().max(200).optional(),
    band: z.enum(LEAD_BAND_KEYS).optional(),
    source: z.enum(LEAD_SOURCE_KEYS).optional(),
    ownerStatus: z.enum(LEAD_OWNER_STATUS_KEYS).optional(),
    intent: z.enum(LEAD_INTENT_LEVEL_KEYS).optional(),
    category: z.enum(LEAD_BUSINESS_CATEGORY_KEYS).optional(),
    city: z.string().trim().max(80).optional(),
    locality: z.string().trim().max(120).optional(),
    areaId: z.string().uuid().optional(),
    employeeId: z.string().uuid().optional(),
    hasPhone: flag,
    minScore: z.coerce.number().int().min(0).max(100).optional(),
    minConfidence: z.coerce.number().int().min(0).max(100).optional(),
    maxKm: z.coerce.number().min(0.1).max(100).optional(),
    sort: z
      .enum([
        "score",
        "fit",
        "distance",
        "recent",
        "updated",
        "name",
        "confidence",
      ])
      .default("score"),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type LeadListQuery = z.infer<typeof leadListQuerySchema>;
export const LEAD_EXPORT_MAX_ROWS = 10_000;
export const LEAD_MAP_MAX_POINTS = 3000;

const ids = z.array(z.string().uuid()).min(1).max(200);
export const leadBulkSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("review"), ids }).strict(),
  z.object({ action: z.literal("reject"), ids, reason: words(300) }).strict(),
  z.object({ action: z.literal("reopen"), ids }).strict(),
  z
    .object({ action: z.literal("assign"), ids, employeeId: z.string().uuid() })
    .strict(),
]);
export type LeadBulkInput = z.infer<typeof leadBulkSchema>;
export const leadUpdateSchema = z
  .object({
    ownerName: opt(120),
    ownerDesignation: opt(80),
    ownerStatus: z.enum(LEAD_OWNER_STATUS_KEYS).optional(),
    /** How the person knows: needed before anyone can be called a verified owner. */
    ownerProof: opt(300),
    phone: opt(20),
    email: z.string().trim().email().max(254).optional().nullable(),
    existingSoftware: opt(120),
    branches: z.number().int().min(1).max(5000).optional().nullable(),
    notes: opt(2000),
  })
  .strict()
  .refine(
    (v) =>
      v.ownerStatus !== "VERIFIED_OWNER" || (v.ownerProof?.length ?? 0) >= 5,
    { message: "Say how the owner was verified.", path: ["ownerProof"] },
  );
export type LeadUpdateInput = z.infer<typeof leadUpdateSchema>;
export const leadFeedbackSchema = z
  .object({ outcome: z.enum(LEAD_OUTCOME_KEYS), note: opt(500) })
  .strict();
export const leadMergeSchema = z
  .object({ keepId: z.string().uuid(), removeId: z.string().uuid() })
  .strict()
  .refine((v) => v.keepId !== v.removeId, "Choose two different leads.");
export const leadDuplicateDecisionSchema = z
  .object({ decision: z.enum(["MERGE", "KEEP_BOTH"]) })
  .strict();
export const leadEraseSchema = z.object({ reason: words(300) }).strict();
export const leadSignalCreateSchema = z
  .object({
    text: z.string().trim().min(5).max(4000),
    url: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine((u) => /^https?:\/\//i.test(u), "Use a web link."),
    postedAt: z.string().datetime({ offset: true }).optional(),
    prospectId: z.string().uuid().optional(),
    businessName: opt(160),
    city: opt(80),
  })
  .strict();
export type LeadSignalCreateInput = z.infer<typeof leadSignalCreateSchema>;
export const leadWeightsProposalSchema = z
  .object({ weights: leadWeightsSchema, note: words(200) })
  .strict();
export const leadPauseSchema = z
  .object({ paused: z.boolean(), reason: opt(200) })
  .strict();
export const leadImportSchema = z
  .object({
    sourceName: words(120),
    sourceUrl: opt(500),
    mayUse: z.literal("true", {
      errorMap: () => ({ message: "Confirm that FastQue may use this list." }),
    }),
    city: opt(80),
  })
  .strict();

/** What a salon owner sends when they ask FastQue to contact them. */
export const leadEnquirySchema = z
  .object({
    ownerName: words(120),
    salonName: words(160),
    phone: z
      .string()
      .trim()
      .max(20)
      .refine(
        (p) => !!normalizeContactPhone(p),
        "Enter a valid mobile number.",
      ),
    city: words(80),
    locality: opt(120),
    branches: z.coerce.number().int().min(1).max(500).optional().nullable(),
    challenge: opt(1000),
    needs: z.array(z.enum(LEAD_NEED_KEYS)).max(8).default([]),
    consent: z.literal(true, {
      errorMap: () => ({ message: "Please agree to be contacted." }),
    }),
    campaign: opt(120),
    /** Hidden from people; robots fill it in. */
    website: z.string().max(200).optional(),
  })
  .strict();
export type LeadEnquiryInput = z.infer<typeof leadEnquirySchema>;
export const LEAD_CONSENT_VERSION = "2026-12-25";
export const LEAD_CONSENT_TEXT =
  "I agree that FastQue may contact me on this number about its services for salons. I can ask FastQue to stop and delete my details at any time.";

// ---------- What the screens receive ----------

export interface LeadMeDto {
  can: { view: boolean; manage: boolean; configure: boolean; export: boolean };
  paused: boolean;
  pausedReason: string | null;
  schedulerOn: boolean;
  ai: { on: boolean; note: string };
}
export interface LeadRowDto {
  id: string;
  name: string;
  category: LeadBusinessCategory;
  ownerName: string | null;
  ownerStatus: LeadOwnerStatus;
  phone: string | null;
  email: string | null;
  city: string | null;
  locality: string | null;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  score: number;
  possibleMax: number;
  band: LeadBand;
  fit: number;
  dataConfidence: number;
  intentLevel: LeadIntentLevel;
  intentCategory: LeadKeywordCategory | null;
  sources: LeadSource[];
  lastSignalAt: string | null;
  needs: LeadNeed[];
  assignedTo: string | null;
  status: LeadStatus;
  updatedAt: string;
}
