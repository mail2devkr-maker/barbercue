/**
 * Lead Intelligence: the starting keyword library. It is copied into li_keywords the first time the
 * agent is used; after that admins own the list (this file is never re-applied over their changes).
 * Phrases are matched after normalisation (see normalizeLeadText), so common misspellings such as
 * "saloon", "parler" or "chahye" do not need their own rows.
 */
export const LEAD_KEYWORD_CATEGORIES = {
  SOFTWARE: "Software buying intent",
  NEW_SALON: "New salon opening",
  GROWTH: "Customers and growth",
  WAITING: "Appointments and waiting time",
  STAFF: "Staff management",
  FINANCE: "Billing, money and stock",
  OWNER: "Owner identification",
  EXPANSION: "Business expansion",
  COMPETITOR: "Competitor discussions",
  SIGNAL: "Other business signals",
  HASHTAG: "Hashtags",
  NEGATIVE: "Not a lead",
} as const;
export type LeadKeywordCategory = keyof typeof LEAD_KEYWORD_CATEGORIES;
export const LEAD_KEYWORD_CATEGORY_KEYS = Object.keys(
  LEAD_KEYWORD_CATEGORIES,
) as [LeadKeywordCategory, ...LeadKeywordCategory[]];

const SEED: Record<LeadKeywordCategory, string> = {
  SOFTWARE: `best salon management software|affordable salon software india|free salon management app|salon software price|salon billing software|salon pos software|salon crm software|salon appointment booking software|salon queue management software|salon inventory management app|salon employee management app|salon digital register|salon booking app|salon software demo|salon software recommendation|barber shop management software|salon software chahiye|salon ke liye app|salon ka billing software|salon ka management software|beauty parlour management app|need software for my salon|which software for salon|suggest salon software|app for my salon|app for barber shop|parlour ke liye software|parlour ke liye app|salon ke liye software batao|spa management software|सैलून के लिए ऐप|सैलून सॉफ्टवेयर|पार्लर के लिए ऐप`,
  NEW_SALON: `opening a new salon|new salon coming soon|salon grand opening|salon inauguration|starting my own salon|new barbershop opening|new beauty parlour opening|salon setup cost|salon startup|salon business plan|salon furniture required|salon equipment supplier|salon interior design|salon franchise opportunity|naya salon kholna hai|salon kaise khole|beauty parlour kaise khole|salon business shuru karna hai|nayi salon shop|salon kholne mein kitna kharcha|new salon opening|opening my salon|planning to open a salon|want to open a salon|salon khol raha hoon|salon khol rahi hoon|parlour kholna hai|barber shop kholna hai|salon opening soon|now open salon|नया सैलून|सैलून खोलना है|पार्लर खोलना है|सैलून का उद्घाटन`,
  GROWTH: `how to get more salon customers|salon marketing ideas|salon customer acquisition|salon customer retention|salon business growth|salon referral program|salon loyalty program|salon advertising ideas|salon promotion ideas|salon business not growing|increase salon revenue|increase salon footfall|salon instagram marketing|salon business loss|salon mein customer kaise badhaye|salon ka business kaise badhaye|salon mein customer nahi aa rahe|salon ki marketing kaise kare|parlour mein customer kaise laaye|salon ki sale kaise badhaye|customers bahut kam aa rahe|customer kam aa rahe|grahak nahi aa rahe|grahak kaise badhaye|less customers in salon|salon is empty|salon band karna pad raha|ग्राहक नहीं आ रहे|सैलून में ग्राहक कैसे बढ़ाएं|पार्लर में ग्राहक`,
  WAITING: `salon waiting time problem|salon appointment management|salon appointment cancellation|salon customer no-show|salon appointment scheduling|salon token system|salon queue management|salon advance booking|salon online booking|salon qr code booking|whatsapp appointment booking|salon overcrowding|salon booking confusion|salon customer waiting outside|salon mein bahut waiting hai|salon mein line lagti hai|salon appointment kaise manage kare|salon booking register|barber shop waiting time|customers leave because of waiting|weekend rush salon|sunday bheed salon|customer wait nahi karte|bheed manage kaise kare|manage bookings manually|bookings on whatsapp|diary mein booking likhte|सैलून में भीड़|बुकिंग कैसे मैनेज करें`,
  STAFF: `salon staff management|salon employee attendance|salon staff commission|salon employee salary management|salon staff performance|salon staff scheduling|salon staff shortage|hiring salon staff|need hair stylist|hiring beautician|need barber urgently|salon receptionist required|salon manager required|salon staff hiring app|salon employee leaving|salon ke liye staff chahiye|salon ke liye karigar chahiye|salon mein barber chahiye|salon staff kaise manage kare|salon staff commission calculation|need a barber for my salon|need beautician for my parlour|hairdresser required for salon|staff chhod ke chala jata|karigar nahi mil rahe|beautician chahiye parlour ke liye|staff incentive salon|कारीगर चाहिए|सैलून के लिए स्टाफ चाहिए`,
  FINANCE: `salon daily income tracking|salon expense management|salon profit calculation|salon billing register|salon gst billing|salon digital billing|salon product inventory|salon stock management|salon product consumption|salon inventory tracking|salon daily sales report|salon revenue tracking|salon accounting software|salon cash management|salon ka hisab kitab|salon ki daily kamai|salon ka kharcha kaise manage kare|salon ka stock kaise manage kare|salon profit kaise badhaye|hisab nahi mil raha|cash missing in salon|product chori ho jata|parlour ka hisab|roz ka hisab salon|सैलून का हिसाब किताब|दुकान का हिसाब`,
  OWNER: `salon owner|salon founder|salon proprietor|salon entrepreneur|salon business owner|barbershop owner|beauty parlour owner|salon director|salon franchise owner|salon chain owner|owner and hairstylist|founder and creative director|salon academy owner|salon business partner|my salon|our salon|i own a salon|i run a salon|mera salon|meri salon shop|mera beauty parlour|hamari salon chain|main salon chalata hoon|main parlour chalati hoon|salon ka malik|my parlour|our parlour|my barber shop|hamara salon|mera parlour|apna salon|owner of salon|मेरा सैलून|मेरा पार्लर|हमारा सैलून|सैलून मालिक`,
  EXPANSION: `opening second salon branch|new salon branch|salon business expansion|salon franchise expansion|multiple salon branches|salon chain management|salon remote management|salon branch management|salon renovation|salon reopening|salon business investment|salon partnership opportunity|salon takeover|salon rebranding|salon modernization|salon ki dusri branch|salon business expand karna hai|nayi branch khol rahe hain|our new branch|second outlet salon|now in new location salon|we have moved salon|दूसरी ब्रांच`,
  COMPETITOR: `fresha alternative india|fresha too expensive|booksy alternative|booksy pricing india|billu barber review|billu barber alternative|invoay pricing|invoay review|zoca alternative|zenoti too expensive|zenoti alternative|salon software without commission|salon software without subscription|salon software hidden charges|low-cost salon software|salon software free trial|best indian salon software|salon software comparison|salon software not working|switching salon software|sasta salon software|salon app bina commission|dingg alternative|miosalon alternative|salonist alternative|respark alternative|vagaro alternative|marketplace commission salon`,
  SIGNAL: `salon owner training|salon business seminar|salon business consultation|salon equipment purchase|salon chair purchase|salon furniture quotation|salon product dealership|salon distributor enquiry|salon shop for rent|commercial space for salon|salon franchise enquiry|salon business loan|salon business registration|salon digital transformation|salon automation|salon business technology|salon management course|salon owner networking|salon business exhibition|salon business conference|salon customer database|salon membership program|salon customer feedback|salon online promotion|salon google business listing|salon instagram promotion|salon whatsapp marketing|salon chair chahiye|salon ke liye dukan chahiye|mudra loan salon`,
  HASHTAG: `#salonowner|#salonbusiness|#salonownersindia|#salonentrepreneur|#salonstartup|#salonopening|#newsalon|#salongrandopening|#barbershopowner|#beautyparlourowner|#salonmanagement|#salonsoftware|#salonmarketing|#salonbusinesstips|#salongrowth|#saloneducation|#salonfranchise|#salonsetup|#salonequipment|#saloninterior|#indiansalon|#salonindia|#salonhiring|#salonstaff|#salontraining|#beautybusiness|#beautyentrepreneur|#barberbusiness|#salonbusinessindia|#salonacademy|#noidasalon|#greaternoidasalon|#ghaziabadsalon`,
  NEGATIVE: `looking for a barber job|need job in salon|salon job chahiye|barber ki job chahiye|job vacancy batao|fresher beautician|haircut near me|best salon near me|haircut price|facial price|bridal makeup price|appointment for haircut|where can i get haircut|which salon is best|makeup tutorial|hair tutorial|hairstyle tutorial|beautician course fees|learn makeup|makeup class|student of cosmetology|haircut kahan karwaye|achha salon batao|mujhe haircut karwana hai|नौकरी चाहिए|मेकअप सीखना है`,
};

export interface LeadKeywordSeed {
  phrase: string;
  category: LeadKeywordCategory;
  language: "en" | "hi" | "hinglish";
}

const HINGLISH =
  /\b(hai|hain|chahiye|kaise|mein|ka|ki|ke|mera|meri|hamari|hamara|apna|kholna|khole|nahi|raha|rahi|rahe|batao|bina|sasta|grahak|bheed|hisab|karigar|kahan|achha|mujhe|jata|likhte|nayi|naya|dusri|hoon)\b/;
export const leadPhraseLanguage = (p: string): LeadKeywordSeed["language"] =>
  /[\u0900-\u097f]/.test(p) ? "hi" : HINGLISH.test(p) ? "hinglish" : "en";

export const LEAD_KEYWORD_SEEDS: readonly LeadKeywordSeed[] =
  LEAD_KEYWORD_CATEGORY_KEYS.flatMap((category) =>
    SEED[category]
      .split("|")
      .map((phrase) => ({
        phrase,
        category,
        language: leadPhraseLanguage(phrase),
      })),
  );
