import { z } from "zod";
import { LEAD_NEED_KEYS, LEAD_NEEDS, type LeadNeed } from "./lead-intel";

/**
 * FastQue AI Marketing Agent, "Agent 3" (docs/marketing-agent/): finds ideas, writes and renders short
 * videos for salon owners, and hands interested owners to the AI Sales Agent. It creates demand; it
 * never talks sales. The rules that must not depend on an AI model live here: switches, limits, the
 * claims check and the release gate.
 */

export const MKT_LANGUAGES = ["en", "hinglish", "hi"] as const;
export type MktLanguage = (typeof MKT_LANGUAGES)[number];
export const MKT_LANGUAGE_NAMES: Record<MktLanguage, string> = { en: "English", hinglish: "Hinglish", hi: "Hindi" };

const keys = <T extends object>(o: T) => Object.keys(o) as [Extract<keyof T, string>, ...Extract<keyof T, string>[]];

// ---------- Switches ----------

export const MKT_PLATFORMS = {
  INSTAGRAM: { label: "Instagram", feature: "instagram", captionMax: 2200, hashtagMax: 30, ratios: ["9:16", "4:5", "1:1"], maxSeconds: 900 },
  FACEBOOK: { label: "Facebook Page", feature: "facebook", captionMax: 5000, hashtagMax: 10, ratios: ["9:16", "4:5", "1:1", "16:9"], maxSeconds: 90 },
  YOUTUBE: { label: "YouTube Shorts", feature: "youtube", captionMax: 5000, hashtagMax: 15, ratios: ["9:16", "1:1"], maxSeconds: 180 },
  LINKEDIN: { label: "LinkedIn Page", feature: "linkedin", captionMax: 3000, hashtagMax: 5, ratios: ["9:16", "4:5", "1:1", "16:9"], maxSeconds: 600 },
  WHATSAPP: { label: "WhatsApp broadcast", feature: "whatsappBroadcast", captionMax: 1024, hashtagMax: 0, ratios: ["9:16", "1:1"], maxSeconds: 60 },
  WEBSITE: { label: "FastQue website and blog", feature: "website", captionMax: 5000, hashtagMax: 0, ratios: ["9:16", "1:1", "4:5", "16:9"], maxSeconds: 600 },
} as const;
export type MktPlatform = keyof typeof MKT_PLATFORMS;
export const MKT_PLATFORM_KEYS = keys(MKT_PLATFORMS);

export const MKT_FEATURES = {
  master: { label: "AI Marketing Agent", on: true },
  research: { label: "Market research", on: true },
  trends: { label: "Trend discovery", on: true },
  ideas: { label: "Original idea generation", on: true },
  scripts: { label: "Scriptwriting", on: true },
  storyboards: { label: "Storyboards", on: true },
  reels: { label: "Automatic reel production", on: true },
  stories: { label: "Short stories", on: true },
  educational: { label: "Educational content", on: true },
  humour: { label: "Humorous content", on: true },
  productDemos: { label: "Product demonstrations", on: true },
  graphics: { label: "Graphics", on: true },
  aiImages: { label: "AI images (needs a provider)", on: true },
  lowCostVideo: { label: "Low-cost video production", on: true },
  premiumVideo: { label: "Premium AI video", on: false },
  voice: { label: "Voice narration", on: true },
  subtitles: { label: "Automatic subtitles", on: true },
  localization: { label: "Hindi, Hinglish and English versions", on: true },
  qualityReview: { label: "Creative quality review", on: true },
  calendar: { label: "Content calendar", on: true },
  instagram: { label: "Instagram publishing", on: true },
  facebook: { label: "Facebook publishing", on: true },
  youtube: { label: "YouTube publishing", on: true },
  linkedin: { label: "LinkedIn publishing", on: false },
  whatsappBroadcast: { label: "WhatsApp campaign broadcasts", on: false },
  website: { label: "Website and blog", on: true },
  autoReplies: { label: "Automatic public comment replies", on: false },
  leadCapture: { label: "Inbound lead capture", on: true },
  salesAgent: { label: "AI Sales Agent (Agent 2) integration", on: true },
  paidAds: { label: "Paid advertising", on: false },
  abTesting: { label: "A/B testing", on: true },
  learning: { label: "Continuous learning", on: true },
  autonomous: { label: "Fully autonomous publishing", on: false },
  humanApproval: { label: "A person approves before publication", on: true },
} as const satisfies Record<string, { label: string; on: boolean }>;
export type MktFeature = keyof typeof MKT_FEATURES;
export const MKT_FEATURE_KEYS = keys(MKT_FEATURES);
export const MKT_DEFAULT_FEATURES = Object.fromEntries(MKT_FEATURE_KEYS.map((k) => [k, MKT_FEATURES[k].on])) as Record<MktFeature, boolean>;
/** There is deliberately no switch for these. */
export const MKT_ALWAYS_ON = ["Factual claims check", "Copyright and licence check", "Consent and privacy check", "Spending limits", "Emergency stop", "Webhook signature check", "History of changes"] as const;
export const MKT_MODES = { SIMULATION: "Draft mode: nothing is published", LIVE: "Live: approved posts are published" } as const;
export type MktMode = keyof typeof MKT_MODES;

// ---------- Audience ----------

export const MKT_PERSONAS = {
  ROADSIDE_BARBER: { label: "Small roadside barber shop", goals: "Steady daily customers and less rush-hour chaos", pains: ["WAITING", "CUSTOMERS"], comfort: "Uses WhatsApp and UPI every day, little other software", objection: "My shop is too small for an app", language: "hi", formats: ["SKETCH", "SHORT_STORY"] },
  FAMILY_SALON: { label: "Traditional family salon", goals: "Keep the family name and pass the shop on", pains: ["WAITING", "BILLING"], comfort: "Mixed between generations", objection: "We have always done it this way", language: "hi", formats: ["SHORT_STORY", "MICROFILM"] },
  MENS_SALON: { label: "Local men's salon", goals: "Full chairs on weekdays too", pains: ["WAITING", "BOOKING"], comfort: "Comfortable with phone apps", objection: "Customers just walk in anyway", language: "hinglish", formats: ["SKETCH", "POV"] },
  PARLOUR: { label: "Women's beauty parlour", goals: "Regular clients and calm appointments", pains: ["BOOKING", "RETENTION"], comfort: "Books on WhatsApp and phone", objection: "My clients call me directly", language: "hinglish", formats: ["DAY_IN_LIFE", "SHORT_STORY"] },
  UNISEX: { label: "Unisex salon", goals: "One clear view of all staff and services", pains: ["STAFF", "BOOKING"], comfort: "Comfortable", objection: "Another app for my staff to learn", language: "hinglish", formats: ["EXPLAINER", "WALKTHROUGH"] },
  MEDIUM: { label: "Medium-sized salon", goals: "Grow without losing control", pains: ["STAFF", "BILLING", "BOOKING"], comfort: "Comfortable", objection: "Will it fit how we work?", language: "hinglish", formats: ["EXPLAINER", "BEFORE_AFTER"] },
  PREMIUM: { label: "Premium salon", goals: "A smooth experience from booking to goodbye", pains: ["BOOKING", "RETENTION", "STOCK"], comfort: "High", objection: "It must match our standard", language: "en", formats: ["MINI_DOC", "WALKTHROUGH"] },
  LUXURY: { label: "Luxury salon", goals: "Discreet, well-planned service", pains: ["BOOKING", "STAFF"], comfort: "High", objection: "We rely on personal relationships", language: "en", formats: ["VISUAL_METAPHOR", "MINI_DOC"] },
  SPA: { label: "Spa", goals: "Rooms and therapists used well", pains: ["BOOKING", "STAFF"], comfort: "Medium to high", objection: "Our sessions are long and special", language: "en", formats: ["VISUAL_METAPHOR", "EXPLAINER"] },
  NEW_OWNER: { label: "New salon entrepreneur", goals: "A good start and the first regulars", pains: ["NEW_SALON", "CUSTOMERS"], comfort: "High", objection: "I have many costs already", language: "hinglish", formats: ["LESSON", "SHORT_STORY"] },
  MULTI_BRANCH: { label: "Salon chain with several branches", goals: "See every branch without driving there", pains: ["BRANCHES", "REMOTE"], comfort: "High", objection: "We already have a system", language: "en", formats: ["WALKTHROUGH", "CASE"] },
  FRANCHISE: { label: "Franchise owner", goals: "The same way of working in every shop", pains: ["BRANCHES", "STAFF"], comfort: "High", objection: "Head office decides", language: "en", formats: ["EXPLAINER", "CASE"] },
  LOW_DIGITAL: { label: "Owner with little computer experience", goals: "Something as easy as WhatsApp", pains: ["WAITING", "BILLING"], comfort: "Low; learns by watching", objection: "I cannot handle computers", language: "hi", formats: ["WALKTHROUGH", "MYTH"] },
  DIGITAL: { label: "Digitally experienced owner", goals: "Numbers they can act on", pains: ["REMOTE", "BILLING"], comfort: "High", objection: "Show me what is different", language: "en", formats: ["WALKTHROUGH", "LESSON"] },
  SWITCHER: { label: "Owner using other software", goals: "Less effort for the same work", pains: ["SOFTWARE", "WAITING"], comfort: "High", objection: "Changing is a lot of work", language: "hinglish", formats: ["BEFORE_AFTER", "WALKTHROUGH"] },
} as const satisfies Record<string, { label: string; goals: string; pains: readonly LeadNeed[]; comfort: string; objection: string; language: MktLanguage; formats: readonly string[] }>;
export type MktPersona = keyof typeof MKT_PERSONAS;
export const MKT_PERSONA_KEYS = keys(MKT_PERSONAS);
export const MKT_CITIES = ["Greater Noida", "Delhi NCR", "Ghaziabad", "Indore", "Bhopal", "Patna", "Bhubaneswar"] as const;

// ---------- Creative vocabulary ----------

export const MKT_PILLARS = {
  OWNER_STORY: { label: "Salon-owner stories", share: 25, feature: "stories" },
  EDUCATION: { label: "Business education", share: 20, feature: "educational" },
  HUMOUR: { label: "Humorous salon situations", share: 15, feature: "humour" },
  PRODUCT: { label: "FastQue demonstrations", share: 15, feature: "productDemos" },
  ASPIRATION: { label: "Entrepreneurship stories", share: 10, feature: "stories" },
  SEASONAL: { label: "Seasonal and festival", share: 5, feature: "master" },
  SUCCESS: { label: "Verified customer stories", share: 5, feature: "master" },
  OFFER: { label: "Direct offers", share: 5, feature: "master" },
} as const satisfies Record<string, { label: string; share: number; feature: MktFeature }>;
export type MktPillar = keyof typeof MKT_PILLARS;
export const MKT_PILLAR_KEYS = keys(MKT_PILLARS);

export const MKT_FORMATS = {
  SHORT_STORY: "Cinematic short story", MICROFILM: "Emotional microfilm", SKETCH: "Humorous sketch", CONVERSATION: "Salon conversation", BEFORE_AFTER: "Before and after", POV: "Owner, customer or employee view", MINI_DOC: "Mini documentary", DAY_IN_LIFE: "Day in the life",
  EXPLAINER: "Animated explainer", WALKTHROUGH: "Product walkthrough", CASE: "Fictional example", MYTH: "Myth or fact", LESSON: "Business lesson", VISUAL_METAPHOR: "Visual metaphor", SUSPENSE: "Suspense", TWIST: "Unexpected ending", SERIES: "Series episode", FESTIVAL: "Festival story", QUESTION: "Question to the viewer", POSTER: "Graphic or poster",
} as const;
export type MktFormat = keyof typeof MKT_FORMATS;
export const MKT_FORMAT_KEYS = keys(MKT_FORMATS);

export const MKT_EMOTIONS = { PRIDE: "Pride", RELIEF: "Relief", HOPE: "Hope", HUMOUR: "Laughter", NOSTALGIA: "Nostalgia", CURIOSITY: "Curiosity", BELONGING: "Belonging", CALM: "Calm", AMBITION: "Ambition", SURPRISE: "Surprise" } as const;
export type MktEmotion = keyof typeof MKT_EMOTIONS;
export const MKT_EMOTION_KEYS = keys(MKT_EMOTIONS);
export const MKT_AWARENESS = { UNAWARE: "Does not see the problem", PROBLEM: "Knows the problem", SOLUTION: "Knows solutions exist", PRODUCT: "Knows FastQue", READY: "Ready to start" } as const;
export type MktAwareness = keyof typeof MKT_AWARENESS;
export const MKT_FRAMEWORKS = {
  AIDA: "Attention, Interest, Desire, Action", PAS: "Problem, Agitate (without exaggerating), Solution", ABCD: "Google ABCD: Attention, Branding, Connection, Direction", HOOK_STORY_OFFER: "Hook, Story, Offer", JTBD: "Jobs to be done", JOURNEY: "Customer journey", VALUE: "Value proposition", STORY: "Emotional storytelling", EDUCATE: "Educational marketing", PRODUCT_LED: "Product-led", HYPERLOCAL: "Hyperlocal", COMMUNITY: "Community",
} as const;
export type MktFramework = keyof typeof MKT_FRAMEWORKS;
export const MKT_CTAS = {
  WHATSAPP: { label: "WhatsApp chat", say: { en: "Write to us on WhatsApp", hinglish: "WhatsApp par baat karein", hi: "WhatsApp पर बात करें" } },
  DEMO: { label: "Free demo", say: { en: "Ask for a free demo", hinglish: "Free demo ke liye poochhein", hi: "मुफ़्त डेमो के लिए पूछें" } },
  ENQUIRY: { label: "Call me back", say: { en: "Leave your number, we call you", hinglish: "Number chhodein, hum call karenge", hi: "नंबर छोड़ें, हम कॉल करेंगे" } },
  REGISTER: { label: "Register the salon", say: { en: "Register your salon", hinglish: "Apna salon register karein", hi: "अपना सैलून रजिस्टर करें" } },
  FOLLOW: { label: "Follow for more", say: { en: "Follow for more salon tips", hinglish: "Aise aur tips ke liye follow karein", hi: "ऐसे और टिप्स के लिए फ़ॉलो करें" } },
} as const;
export type MktCta = keyof typeof MKT_CTAS;
export const MKT_CTA_KEYS = keys(MKT_CTAS);

export const MKT_RATIOS = { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080], "16:9": [1920, 1080] } as const;
export type MktRatio = keyof typeof MKT_RATIOS;
export const MKT_RATIO_KEYS = keys(MKT_RATIOS);
export const MKT_TIERS = { ECONOMY: "Economy: drawings, own pictures, local voice", STANDARD: "Standard: adds AI images", PREMIUM: "Premium: adds AI video scenes" } as const;
export type MktTier = keyof typeof MKT_TIERS;

// ---------- Script and storyboard ----------

const text = (max: number) => z.string().trim().min(1).max(max);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const usd = z.number().min(0).max(100_000);
const uuid = z.string().uuid();
const slug = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);

export const MKT_SETS = ["SHOP", "STREET", "COUNTER", "PARLOUR", "SPA", "HOME", "OFFICE"] as const;
export const MKT_ACTIONS = ["IDLE", "TALK", "PHONE", "CUT", "WAIT", "LEAVE", "ENTER", "WAVE", "THINK", "SIT", "BOOK", "POINT", "CHEER"] as const;
export const MKT_MOODS = ["NEUTRAL", "HAPPY", "WORRIED", "TIRED", "SURPRISED", "PROUD", "ANNOYED"] as const;
export const MKT_PROPS = ["CLOCK", "QUEUE", "CALLS", "REGISTER", "QR", "DIYAS", "COINS", "CALENDAR", "BUBBLES"] as const;
export const MKT_SOUNDS = ["NONE", "POP", "WHOOSH", "DING", "TICK", "SNIP", "RING"] as const;

export const mktLineSchema = z
  .object({
    /** A character's key, or NARRATOR. */
    who: z.union([z.literal("NARRATOR"), slug]),
    text: text(260),
    /** How it is spoken: Devanagari for Hindi and Hinglish. Left out when it equals `text`. */
    say: text(400).optional(),
  })
  .strict();
export const mktSceneSchema = z
  .object({
    id: z.string().regex(/^s\d{1,2}$/),
    kind: z.enum(["ACT", "PHOTO", "SCREEN", "CARD", "CLIP"]),
    set: z.enum(MKT_SETS).default("SHOP"),
    time: z.enum(["DAY", "EVENING", "NIGHT"]).default("DAY"),
    shot: z.enum(["WIDE", "MEDIUM", "CLOSE"]).default("MEDIUM"),
    move: z.enum(["STILL", "PUSH", "PULL", "PAN_LEFT", "PAN_RIGHT", "HANDHELD"]).default("PUSH"),
    cast: z.array(z.object({ who: slug, mood: z.enum(MKT_MOODS).default("NEUTRAL"), action: z.enum(MKT_ACTIONS).default("IDLE") }).strict()).max(4).default([]),
    props: z.array(z.enum(MKT_PROPS)).max(3).default([]),
    lines: z.array(mktLineSchema).max(6).default([]),
    /** Big words on the picture. */
    words: text(120).optional(),
    /** CARD: short points shown one after another. */
    points: z.array(text(80)).max(5).default([]),
    /** PHOTO, SCREEN, CLIP: key of an approved asset. */
    asset: z.string().max(80).optional(),
    sound: z.enum(MKT_SOUNDS).default("NONE"),
    cut: z.enum(["CUT", "FADE", "SLIDE"]).default("CUT"),
    /** Silence kept after the last line, in seconds. */
    hold: z.number().min(0).max(4).default(0.4),
    direction: z.string().max(400).default(""),
    prompt: z.string().max(900).default(""),
    continuity: z.string().max(300).default(""),
  })
  .strict()
  .refine((s) => !["PHOTO", "SCREEN", "CLIP"].includes(s.kind) || !!s.asset, { message: "Choose a picture for this scene.", path: ["asset"] })
  .refine((s) => s.kind !== "CARD" || s.points.length > 0 || !!s.words, { message: "Write something on this card.", path: ["words"] });
export type MktScene = z.infer<typeof mktSceneSchema>;

export const mktScriptSchema = z
  .object({
    title: text(120),
    objective: text(300),
    persona: z.enum(MKT_PERSONA_KEYS),
    pillar: z.enum(MKT_PILLAR_KEYS),
    format: z.enum(MKT_FORMAT_KEYS),
    framework: z.enum(keys(MKT_FRAMEWORKS)),
    awareness: z.enum(keys(MKT_AWARENESS)),
    language: z.enum(MKT_LANGUAGES),
    city: z.string().trim().max(80).nullable().default(null),
    need: z.enum(LEAD_NEED_KEYS).nullable(),
    emotion: z.enum(MKT_EMOTION_KEYS),
    series: slug.nullable().default(null),
    episode: int(1, 999).nullable().default(null),
    /** Drama with made-up people. Shown on screen as "fictional story". */
    fictional: z.boolean().default(true),
    hook: text(160),
    altHooks: z.array(text(160)).max(5).default([]),
    scenes: z.array(mktSceneSchema).min(1).max(14),
    cta: z.object({ kind: z.enum(MKT_CTA_KEYS), text: text(80), say: text(200).optional() }).strict(),
    music: z.string().max(20).default("clean"),
    captions: z.record(z.enum(MKT_PLATFORM_KEYS), text(2200)).default({}),
    hashtags: z.array(z.string().regex(/^#[\p{L}\p{M}\p{N}_]{2,40}$/u)).max(15).default([]),
    cover: text(60),
    thumbnail: z.string().max(300).default(""),
    /** Every claim about FastQue, with the approved fact behind it. */
    facts: z.array(z.object({ claim: text(300), source: text(120) }).strict()).max(12).default([]),
  })
  .strict()
  .refine((s) => new Set(s.scenes.map((x) => x.id)).size === s.scenes.length, { message: "Two scenes have the same number.", path: ["scenes"] });
export type MktScript = z.infer<typeof mktScriptSchema>;
export type MktScriptInput = z.input<typeof mktScriptSchema>;

export const MKT_LOOK = {
  hair: ["SHORT", "SIDE", "CURLY", "BALD", "BUN", "LONG", "GREY"], beard: ["NONE", "MOUSTACHE", "STUBBLE", "FULL"], outfit: ["SHIRT", "TSHIRT", "APRON", "KURTA", "SAREE", "BLAZER"],
} as const;
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const mktLookSchema = z.object({ skin: hex, hairColor: hex, hair: z.enum(MKT_LOOK.hair), beard: z.enum(MKT_LOOK.beard), outfit: z.enum(MKT_LOOK.outfit), color: hex, accent: hex, glasses: z.boolean() }).strict();
export type MktLook = z.infer<typeof mktLookSchema>;
export const MKT_VOICES = { asha: "Asha (woman, bright)", meera: "Meera (woman, warm)", dev: "Dev (man, deep)", arjun: "Arjun (man, clear)" } as const;
export type MktVoice = keyof typeof MKT_VOICES;
export const mktCharacterSchema = z.object({ key: slug, name: text(60), role: text(120), description: text(600), look: mktLookSchema, voice: z.enum(keys(MKT_VOICES)), speed: z.number().min(0.7).max(1.4), active: z.boolean().default(true) }).strict();
export type MktCharacter = z.infer<typeof mktCharacterSchema>;

// ---------- Claims about FastQue ----------

export interface MktProblem { rule: string; text: string; quote?: string }
/** Things nobody may say, in any language: promises, invented numbers, invented people. */
const FORBIDDEN: Array<[string, RegExp, string]> = [
  ["GUARANTEE", /\bguarante|\bassured (?:growth|income|customers)|\bgaranti\b|\bpakka (?:munafa|fayda|customers?)|गारंटी|गारन्टी|पक्का मुनाफ/iu, "It promises a result."],
  ["GROWTH_NUMBER", /\b\d+(?:\.\d+)?\s?(?:%|percent|pratishat|x\b|times|guna)|\b(?:double|triple|dugn[aie]|do guna|teen guna|10x)\b.{0,30}(?:income|revenue|kamai|customer|sale|business|grahak)|(?:income|revenue|kamai|customer|sale|business|grahak)\S*.{0,30}\b(?:double|triple|dugn[aie]|do guna|10x)\b|\d+\s?(?:प्रतिशत|गुना)|(?:कमाई|ग्राहक|बिक्री).{0,30}(?:दोगुन|दुगुन|दुगन|तिगुन)|(?:दोगुन|दुगुन|दुगन|तिगुन).{0,30}(?:कमाई|ग्राहक|बिक्री)/iu, "It names a business result nobody measured."],
  ["CUSTOMER_COUNT", /\b(?:\d[\d,]*\+?|hundreds|thousands|lakhs?|hazaar?on|sainkdon|sainkdo) (?:of )?(?:happy |more )?(?:salons?|shops?|parlou?rs?|owners?|barbers?)\b.{0,40}(?:trust|use|join|love|bharosa|jud)|(?:हज़ारों|हजारों|सैकड़ों|लाखों)\s*(?:सैलून|दुकान|मालिक)/iu, "It names a number of FastQue salons."],
  ["BEST_CLAIM", /\b(?:india'?s|bharat ka|no\.?\s?1|number one|sabse (?:accha|achha|badhiya)|the best|world'?s best)\b.{0,25}(?:app|software|platform)|(?:भारत का|नंबर वन|नंबर 1|सबसे अच्छा).{0,25}(?:ऐप|सॉफ़्टवेयर|प्लेटफ़ॉर्म)/iu, "It says FastQue is the best or number one."],
  ["FREE_FOREVER", /\b(?:free forever|always free|hamesha (?:free|muft)|lifetime free|bilkul (?:free|muft))\b|हमेशा (?:मुफ़्त|मुफ्त|फ्री|फ़्री)|बिल्कुल (?:मुफ़्त|मुफ्त|फ्री|फ़्री)/iu, "It says FastQue costs nothing."],
  ["TESTIMONIAL", /\b(?:our customer|hamare customer|real owner|asli maalik|true story|sacchi kahani|based on a true)\b|सच्ची कहानी|असली मालिक|सच्ची घटना/iu, "It presents the story as real."],
  ["SCARCITY", /\b(?:only today|last chance|sirf aaj|aakhri mauka|offer ends (?:today|tonight)|hurry)\b|सिर्फ़? आज|आख़?िरी मौक़?ा|जल्दी करें/iu, "It creates false time pressure."],
];
/** FastQue does not have these today (LEAD_NEEDS with available: false), or never said it does. */
const NOT_AVAILABLE: Array<[string, RegExp]> = [
  ["loyalty points", /\bloyalty (?:points?|program(?:me)?|card)|लॉयल्टी/iu],
  ["salary or commission calculation", /\b(?:commission|salary|payroll) (?:calculat|automatic|hisaab|management)|कमीशन का हिसाब|वेतन का हिसाब/iu],
  ["hiring", /\bfastque\b.{0,60}\b(?:hire|hiring|recruit|bharti)|\b(?:hire|recruit)\w* (?:staff |barbers? )?(?:with|through|on) fastque|FastQue.{0,40}भर्ती/iu],
  ["an AI receptionist", /\bai receptionist|\bchat ?bot|एआई रिसेप्शनिस्ट/iu],
  ["digital tips", /\bdigital tips?\b|डिजिटल टिप/iu],
];
const PRICE = /(?:₹|\brs\.?\s?|\binr\s?)\s?\d[\d,]*|\b\d[\d,]*\s?(?:rupees?|rupaye|rupay|\/-)|\d[\d,]*\s?(?:रुपये|रुपए|रुपया)/giu;
const digits = (s: string) => s.replace(/\D/g, "");

export interface MktClaimContext {
  /** Prices an admin approved, in rupees, for example from the live plan. */
  prices: readonly number[];
  offers: ReadonlyArray<{ key: string; validUntil: string }>;
  /** Approved facts a script may point to. */
  sources: readonly string[];
  /** Other companies' names; naming one needs a person. */
  competitors?: readonly string[];
  publicPeople?: readonly string[];
  now?: Date;
}
export const mktScriptText = (s: Pick<MktScript, "title" | "hook" | "altHooks" | "scenes" | "cta" | "captions" | "cover">): string[] =>
  [s.title, s.hook, ...s.altHooks, s.cover, s.cta.text, ...s.scenes.flatMap((x) => [x.words ?? "", ...x.points, ...x.lines.flatMap((l) => [l.text, l.say ?? ""])]), ...Object.values(s.captions)].filter((x): x is string => !!x);

/** Every reason why these words may not be published. This check has no switch. */
export function mktClaimProblems(texts: readonly string[], ctx: MktClaimContext): MktProblem[] {
  const out: MktProblem[] = [];
  const add = (rule: string, why: string, quote?: string) => {
    if (!out.some((p) => p.rule === rule && p.quote === quote)) out.push({ rule, text: why, quote });
  };
  for (const raw of texts) {
    const t = raw.normalize("NFC");
    for (const [rule, re, why] of FORBIDDEN) {
      const m = re.exec(t);
      if (m) add(rule, why, m[0].trim());
    }
    for (const [what, re] of NOT_AVAILABLE) {
      const m = re.exec(t);
      if (m) add("NOT_AVAILABLE", `FastQue does not offer ${what} today.`, m[0].trim());
    }
    for (const m of t.matchAll(PRICE)) if (!ctx.prices.includes(Number(digits(m[0])))) add("PRICE", "This price is not an approved FastQue price.", m[0].trim());
    if (/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/.test(t)) add("PHONE", "It contains a phone number. Use the approved link instead.");
    const plain = t.toLowerCase();
    for (const n of ctx.competitors ?? []) if (n.length > 2 && plain.includes(n.toLowerCase())) add("COMPETITOR", "It names another company.", n);
    for (const n of ctx.publicPeople ?? []) if (n.length > 3 && plain.includes(n.toLowerCase())) add("PUBLIC_PERSON", "It names a well-known person.", n);
  }
  return out;
}
export function mktScriptProblems(s: MktScript, ctx: MktClaimContext, characters: readonly string[]): MktProblem[] {
  const out = mktClaimProblems(mktScriptText(s), ctx);
  for (const f of s.facts) if (!ctx.sources.includes(f.source)) out.push({ rule: "SOURCE", text: "The proof for this claim is not in the Brand Kit.", quote: f.claim });
  if (s.need && !LEAD_NEEDS[s.need].available) out.push({ rule: "NOT_AVAILABLE", text: `FastQue does not solve "${LEAD_NEEDS[s.need].problem}" today.` });
  for (const x of s.scenes) for (const who of [...x.cast.map((c) => c.who), ...x.lines.map((l) => l.who)]) if (who !== "NARRATOR" && !characters.includes(who)) out.push({ rule: "CHARACTER", text: "This character does not exist.", quote: who });
  if (s.pillar === "OFFER") {
    const now = (ctx.now ?? new Date()).getTime();
    if (!ctx.offers.some((o) => new Date(o.validUntil).getTime() > now)) out.push({ rule: "OFFER", text: "There is no approved offer that is still valid." });
  }
  // Drama must never pass for a customer's experience.
  if (s.pillar === "SUCCESS" && s.fictional) out.push({ rule: "TESTIMONIAL", text: "A customer story must be real and have written permission." });
  return out;
}

// ---------- Quality ----------

export const MKT_RUBRIC = {
  hook: { label: "Opening hook", max: 15 }, relevance: { label: "Relevance to salon owners", max: 15 }, story: { label: "Storytelling", max: 15 }, originality: { label: "Originality", max: 10 }, emotion: { label: "Emotional connection", max: 10 },
  visual: { label: "Picture quality", max: 10 }, accuracy: { label: "Brand and facts", max: 10 }, cta: { label: "Call to action", max: 10 }, language: { label: "Natural language", max: 5 },
} as const;
export type MktFactor = keyof typeof MKT_RUBRIC;
export const MKT_FACTOR_KEYS = keys(MKT_RUBRIC);
/** Must all hold, whatever the score. */
export const MKT_GATES = {
  facts: "No wrong or forbidden claim", licence: "Every picture, sound and font may be used", consent: "No real person without permission", brand: "Real FastQue logo and link", technical: "The video file is sound", audio: "Speech is in place and loud enough", captions: "Subtitles fit the speech and the screen", link: "The QR code and link lead to FastQue",
} as const;
export type MktGate = keyof typeof MKT_GATES;
export const MKT_GATE_KEYS = keys(MKT_GATES);
export interface MktReview {
  score: number;
  factors: Record<MktFactor, { points: number; note: string }>;
  gates: Record<MktGate, { ok: boolean; note: string }>;
  problems: Array<{ scene: string | null; part: "SCRIPT" | "PICTURE" | "VOICE" | "MUSIC" | "CAPTIONS" | "BRAND" | "FILE"; text: string }>;
  /** RULES: measured by fixed checks. MODEL: an AI model also looked at frames and script. */
  method: "RULES" | "MODEL";
}
export const mktScore = (f: Record<MktFactor, { points: number }>) => MKT_FACTOR_KEYS.reduce((n, k) => n + Math.max(0, Math.min(MKT_RUBRIC[k].max, Math.round(f[k].points))), 0);
export function mktPasses(r: MktReview, minScore: number): { ok: boolean; missing: string[] } {
  const missing = MKT_GATE_KEYS.filter((g) => !r.gates[g]?.ok).map((g) => MKT_GATES[g] as string);
  const score = mktScore(r.factors);
  if (score < minScore) missing.push(`Score ${score} is below ${minScore}`);
  return { ok: !missing.length, missing };
}

// ---------- Settings ----------

const flags = z.object(Object.fromEntries(MKT_FEATURE_KEYS.map((k) => [k, z.boolean()])) as Record<MktFeature, z.ZodBoolean>).strict();
const mix = z.object(Object.fromEntries(MKT_PILLAR_KEYS.map((k) => [k, int(0, 100)])) as Record<MktPillar, z.ZodNumber>).strict();
const hours = z.object(Object.fromEntries(MKT_PLATFORM_KEYS.map((k) => [k, int(6, 23)])) as Record<MktPlatform, z.ZodNumber>).strict();
export const mktSettingsSchema = z
  .object({
    features: flags,
    tier: z.enum(keys(MKT_TIERS)),
    languages: z.array(z.enum(MKT_LANGUAGES)).min(1).max(3),
    cities: z.array(text(80)).max(100),
    ideasPerDay: int(0, 100), shortlistPerDay: int(0, 20), reelsPerDay: int(0, 10), graphicsPerDay: int(0, 10),
    mix,
    /** Sunday first, like Date.getDay(). */
    week: z.array(z.enum(MKT_PILLAR_KEYS)).length(7),
    postHour: hours,
    minScore: int(50, 100), maxFixes: int(0, 5), experimentShare: int(0, 60), similarityLimit: z.number().min(0.5).max(0.99),
    dailyBudgetUsd: usd, monthlyBudgetUsd: usd, dailyModelTokens: int(0, 50_000_000), dailyImages: int(0, 200), dailyVideoSeconds: int(0, 600), dailyNarrationUsd: usd,
    adDailyUsd: usd, adMonthlyUsd: usd,
    /** What a provider charges. Null = not entered, and then nothing is bought from it. */
    prices: z.object({ imageUsd: z.number().min(0).max(5).nullable(), narrationUsdPer1000Chars: z.number().min(0).max(5).nullable(), videoUsdPerSecond: z.number().min(0).max(5).nullable(), usdToInr: z.number().min(1).max(500).nullable() }).strict(),
    trendFeeds: z.array(z.string().url().max(300).refine((u) => u.startsWith("https://"), "Use an https link.")).max(20),
    youtubeTopics: z.array(text(80)).max(20),
    retentionDays: int(30, 1095),
  })
  .strict()
  .refine((s) => Object.values(s.mix).reduce((a, b) => a + b, 0) === 100, { message: "The content mix must add up to 100.", path: ["mix"] })
  .refine((s) => s.dailyBudgetUsd <= s.monthlyBudgetUsd && s.adDailyUsd <= s.adMonthlyUsd, { message: "A daily limit cannot be higher than the monthly limit.", path: ["dailyBudgetUsd"] })
  .refine((s) => s.features.humanApproval || s.features.autonomous, { message: "Switch on \"Fully autonomous publishing\" before removing the approval by a person.", path: ["features"] });
export type MktSettings = z.infer<typeof mktSettingsSchema>;
export const MKT_DEFAULT_SETTINGS: MktSettings = {
  features: MKT_DEFAULT_FEATURES, tier: "ECONOMY", languages: ["hinglish", "hi", "en"], cities: [...MKT_CITIES],
  ideasPerDay: 20, shortlistPerDay: 5, reelsPerDay: 1, graphicsPerDay: 1,
  mix: Object.fromEntries(MKT_PILLAR_KEYS.map((k) => [k, MKT_PILLARS[k].share])) as Record<MktPillar, number>,
  week: ["EDUCATION", "EDUCATION", "OWNER_STORY", "HUMOUR", "PRODUCT", "ASPIRATION", "OWNER_STORY"],
  postHour: { INSTAGRAM: 19, FACEBOOK: 19, YOUTUBE: 18, LINKEDIN: 11, WHATSAPP: 12, WEBSITE: 10 },
  minScore: 85, maxFixes: 2, experimentShare: 20, similarityLimit: 0.8,
  dailyBudgetUsd: 1, monthlyBudgetUsd: 20, dailyModelTokens: 500_000, dailyImages: 10, dailyVideoSeconds: 0, dailyNarrationUsd: 0.5, adDailyUsd: 0, adMonthlyUsd: 0,
  prices: { imageUsd: null, narrationUsdPer1000Chars: null, videoUsdPerSecond: null, usdToInr: null },
  trendFeeds: [], youtubeTopics: ["salon business tips hindi", "barber shop business"], retentionDays: 365,
};

// ---------- States ----------

export const MKT_IDEA_STATES = { NEW: "New", SHORTLISTED: "Shortlisted", APPROVED: "Approved", REJECTED: "Rejected", USED: "Made into content" } as const;
export type MktIdeaState = keyof typeof MKT_IDEA_STATES;
export const MKT_CONTENT_STATES = { SCRIPT: "Script ready", PRODUCING: "In production", NEEDS_WORK: "Needs a person", READY: "Waiting for approval", APPROVED: "Approved", REJECTED: "Rejected", ARCHIVED: "Archived" } as const;
export type MktContentState = keyof typeof MKT_CONTENT_STATES;
export const MKT_POST_STATES = { PLANNED: "Planned", PUBLISHING: "Being published", PUBLISHED: "Published", SIMULATED: "Simulated, not published", MANUAL: "Publish by hand", FAILED: "Failed", CANCELLED: "Cancelled" } as const;
export type MktPostState = keyof typeof MKT_POST_STATES;
export const MKT_ENQUIRIES = { SALON_OWNER: "Possible salon owner", EXISTING_OWNER: "Salon already on FastQue", CUSTOMER: "Customer", JOB_SEEKER: "Looking for work", DISTRIBUTOR: "Distributor", PARTNER: "Business partner", GENERAL: "General question", SPAM: "Spam", COMPLAINT: "Complaint" } as const;
export type MktEnquiry = keyof typeof MKT_ENQUIRIES;
export const MKT_EVIDENCE = { VERIFIED: "Current, from a named source", REPORTED: "Reported by a person", OWN_DATA: "FastQue's own totals", EVERGREEN: "Always true, not a trend" } as const;
export type MktEvidence = keyof typeof MKT_EVIDENCE;

// ---------- Requests ----------

const opt = (max: number) => z.string().trim().max(max).optional().nullable();
const when = z.string().datetime({ offset: true });
export const mktStopSchema = z.object({ stopped: z.boolean(), reason: opt(200) }).strict();
export const mktModeSchema = z.object({ mode: z.enum(["SIMULATION", "LIVE"]) }).strict();
export const mktGenerateSchema = z.object({ count: int(1, 40).default(20), persona: z.enum(MKT_PERSONA_KEYS).optional(), pillar: z.enum(MKT_PILLAR_KEYS).optional(), language: z.enum(MKT_LANGUAGES).optional(), city: opt(80), brief: opt(600) }).strict();
export type MktGenerateInput = z.infer<typeof mktGenerateSchema>;
export const mktIdeaActionSchema = z.object({ action: z.enum(["approve", "reject", "shortlist", "alternative"]), reason: opt(300) }).strict().refine((x) => x.action !== "reject" || !!x.reason, { message: "Write why, so the agent can learn from it.", path: ["reason"] });
export const mktIdeaQuerySchema = z.object({ state: z.enum(keys(MKT_IDEA_STATES)).optional(), pillar: z.enum(MKT_PILLAR_KEYS).optional(), persona: z.enum(MKT_PERSONA_KEYS).optional(), language: z.enum(MKT_LANGUAGES).optional(), q: z.string().trim().max(100).optional(), ready: z.literal("1").optional(), page: z.coerce.number().int().min(1).max(1000).default(1) }).strict();
export const mktContentQuerySchema = z.object({ state: z.enum(keys(MKT_CONTENT_STATES)).optional(), language: z.enum(MKT_LANGUAGES).optional(), pillar: z.enum(MKT_PILLAR_KEYS).optional(), page: z.coerce.number().int().min(1).max(1000).default(1) }).strict();
export const mktWriteSchema = z.object({ language: z.enum(MKT_LANGUAGES).optional(), city: opt(80) }).strict();
export const mktProduceSchema = z.object({ tier: z.enum(keys(MKT_TIERS)).optional(), ratios: z.array(z.enum(MKT_RATIO_KEYS)).min(1).max(4).default(["9:16"]), scene: z.string().regex(/^s\d{1,2}$/).optional() }).strict();
export const mktDecisionSchema = z.object({ approve: z.boolean(), note: opt(500) }).strict().refine((x) => x.approve || !!x.note, { message: "Write what is wrong.", path: ["note"] });
export const mktScheduleSchema = z.object({ contentId: uuid, platforms: z.array(z.enum(MKT_PLATFORM_KEYS)).min(1).max(6), at: when, campaignId: uuid.optional().nullable(), cta: z.enum(MKT_CTA_KEYS).optional() }).strict();
export const mktPostActionSchema = z.discriminatedUnion("action", [z.object({ action: z.literal("cancel") }).strict(), z.object({ action: z.literal("retry") }).strict(), z.object({ action: z.literal("move"), at: when }).strict(), z.object({ action: z.literal("done"), url: z.string().url().max(500) }).strict(), z.object({ action: z.literal("delete") }).strict()]);
export const mktCampaignSchema = z
  .object({ name: text(120), objective: text(300), personas: z.array(z.enum(MKT_PERSONA_KEYS)).max(15), cities: z.array(text(80)).max(50), language: z.enum(MKT_LANGUAGES), cta: z.enum(MKT_CTA_KEYS), platforms: z.array(z.enum(MKT_PLATFORM_KEYS)).min(1).max(6), budgetUsd: usd, startsAt: when, endsAt: when, contentIds: z.array(uuid).max(100).default([]) })
  .strict()
  .refine((c) => new Date(c.endsAt) > new Date(c.startsAt), { message: "The end must be after the start.", path: ["endsAt"] });
export type MktCampaignInput = z.infer<typeof mktCampaignSchema>;
export const mktCampaignActionSchema = z.object({ action: z.enum(["approve", "pause", "resume", "finish"]) }).strict();
export const mktAdSchema = z.object({ campaignId: uuid, contentId: uuid, network: z.enum(["META", "GOOGLE"]), dailyBudgetUsd: z.number().positive().max(10_000), totalBudgetUsd: z.number().positive().max(100_000), days: int(1, 90) }).strict();
export const mktAdActionSchema = z.object({ action: z.enum(["approve", "launch", "pause", "resume", "stop"]) }).strict();
export const mktBrandSchema = z
  .object({
    tagline: text(80), site: z.string().url().max(200).refine((u) => u.startsWith("https://"), "Use an https link."),
    /** Digits with country code. Empty until a person approves the number. */
    whatsapp: z.string().regex(/^91[6-9]\d{9}$/).nullable(),
    accounts: z.record(z.enum(MKT_PLATFORM_KEYS), z.string().url().max(300)),
    voice: z.array(text(200)).max(20),
    facts: z.array(z.object({ key: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/), need: z.enum(LEAD_NEED_KEYS).nullable(), en: text(300), hinglish: text(300), hi: text(300) }).strict()).max(60),
    offers: z.array(z.object({ key: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/), text: text(200), validUntil: when }).strict()).max(20),
    competitors: z.array(text(60)).max(60), publicPeople: z.array(text(60)).max(200),
    pronunciations: z.array(z.object({ word: text(40), say: text(60) }).strict()).max(200),
  })
  .strict();
export type MktBrand = z.infer<typeof mktBrandSchema>;
export const mktInsightSchema = z.object({ topic: text(160), summary: text(1000), source: text(200), url: z.string().url().max(500).refine((u) => u.startsWith("https://"), "Use an https link.").optional().nullable(), observedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), city: opt(80), personas: z.array(z.enum(MKT_PERSONA_KEYS)).max(15).default([]), need: z.enum(LEAD_NEED_KEYS).optional().nullable(), strength: int(1, 5), relevance: int(1, 5) }).strict();
export type MktInsightInput = z.infer<typeof mktInsightSchema>;
export const mktSeriesSchema = z.object({ key: slug, name: text(80), premise: text(500), pillar: z.enum(MKT_PILLAR_KEYS), language: z.enum(MKT_LANGUAGES), characters: z.array(slug).max(6), active: z.boolean() }).strict();
export const mktAssetSchema = z.object({ key: slug, kind: z.enum(["PHOTO", "SCREEN", "CLIP", "MUSIC", "SOUND"]), title: text(160), licence: z.enum(["OWNED", "AI_OWN", "STOCK", "CC0", "CC_BY", "PERMISSION"]), source: text(300), attribution: opt(300), people: z.enum(["NONE", "AI", "CONSENT"]), consentNote: opt(300), expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable() })
  .strict()
  .refine((a) => a.licence !== "CC_BY" || !!a.attribution, { message: "This licence needs a credit line.", path: ["attribution"] })
  .refine((a) => a.people !== "CONSENT" || !!a.consentNote, { message: "Write where the written permission is kept.", path: ["consentNote"] });
export type MktAssetInput = z.infer<typeof mktAssetSchema>;
export const mktExperimentSchema = z.object({ name: text(120), variable: z.enum(["HOOK", "FORMAT", "LANGUAGE", "LENGTH", "EMOTION", "CTA", "THUMBNAIL", "TIME", "PERSONA"]), contentIds: z.array(uuid).min(2).max(4), metric: z.enum(["LEADS", "CLICKS", "COMPLETION", "ENGAGEMENT"]), minViews: int(100, 1_000_000), days: int(3, 60) }).strict();
export const mktMetricSchema = z.object({ postId: uuid, views: int(0, 1e9), reach: int(0, 1e9).optional(), impressions: int(0, 1e9).optional(), avgWatchSeconds: z.number().min(0).max(3600).optional(), completionRate: z.number().min(0).max(1).optional(), likes: int(0, 1e9).optional(), comments: int(0, 1e9).optional(), shares: int(0, 1e9).optional(), saves: int(0, 1e9).optional(), profileVisits: int(0, 1e9).optional(), follows: int(0, 1e9).optional() }).strict();
export type MktMetricInput = z.infer<typeof mktMetricSchema>;
export const mktReplySchema = z.object({ send: z.boolean(), text: opt(1000) }).strict();
export const mktAnalyticsSchema = z.object({ days: z.coerce.number().int().min(1).max(365).default(30), city: z.string().trim().max(80).optional(), language: z.enum(MKT_LANGUAGES).optional(), campaignId: uuid.optional(), platform: z.enum(MKT_PLATFORM_KEYS).optional(), pillar: z.enum(MKT_PILLAR_KEYS).optional(), series: slug.optional(), persona: z.enum(MKT_PERSONA_KEYS).optional(), format: z.enum(MKT_FORMAT_KEYS).optional(), cta: z.enum(MKT_CTA_KEYS).optional() }).strict();
export type MktAnalyticsQuery = z.infer<typeof mktAnalyticsSchema>;

/** Not enough evidence means no winner. Two-proportion z-test, 95 percent. */
export function mktCompare(a: { hits: number; views: number }, b: { hits: number; views: number }, minViews: number): { verdict: "TOO_EARLY" | "NO_DIFFERENCE" | "A" | "B"; z: number } {
  if (a.views < minViews || b.views < minViews || a.hits + b.hits < 20) return { verdict: "TOO_EARLY", z: 0 };
  const p = (a.hits + b.hits) / (a.views + b.views);
  const se = Math.sqrt(p * (1 - p) * (1 / a.views + 1 / b.views));
  const zed = se ? (a.hits / a.views - b.hits / b.views) / se : 0;
  return { verdict: Math.abs(zed) < 1.96 ? "NO_DIFFERENCE" : zed > 0 ? "A" : "B", z: Math.round(zed * 100) / 100 };
}
