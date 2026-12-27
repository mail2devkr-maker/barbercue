import {
  MKT_CTAS,
  MKT_PERSONAS,
  MKT_PERSONA_KEYS,
  mktScriptSchema,
  type LeadNeed,
  type MktEmotion,
  type MktFormat,
  type MktLanguage,
  type MktPersona,
  type MktPillar,
  type MktScene,
  type MktScript,
} from '@barbercue/shared';

/**
 * Building blocks for new stories without a language model: real moments of salon life, written by hand
 * in all three languages, and ways to tell them. Hinglish is shown in Latin letters and spoken from the
 * Hindi line. With a model switched on these are its examples; without one they are the scriptwriter.
 */
type Say = readonly [en: string, hinglish: string, hi: string];
export interface MomentSeed {
  key: string;
  what: string;
  need: LeadNeed | null;
  pillar: MktPillar;
  emotion: MktEmotion;
  set: MktScene['set'];
  owner: string;
  other: string;
  props: MktScene['props'];
  hook: Say;
  pain: Say;
  turn: Say;
  close: Say;
  words: Say;
  personas: MktPersona[];
}
const m = (
  key: string,
  what: string,
  need: LeadNeed | null,
  pillar: MktPillar,
  emotion: MktEmotion,
  set: MktScene['set'],
  owner: string,
  other: string,
  props: MktScene['props'],
  personas: MktPersona[],
  hook: Say,
  pain: Say,
  turn: Say,
  close: Say,
  words: Say,
): MomentSeed => ({
  key,
  what,
  need,
  pillar,
  emotion,
  set,
  owner,
  other,
  props,
  personas,
  hook,
  pain,
  turn,
  close,
  words,
});

export const MOMENTS: MomentSeed[] = [
  m(
    'left-door',
    'a customer opens the door, sees the crowd and leaves',
    'WAITING',
    'OWNER_STORY',
    'CURIOSITY',
    'SHOP',
    'ramesh',
    'pooja',
    ['QUEUE'],
    ['ROADSIDE_BARBER', 'MENS_SALON', 'FAMILY_SALON'],
    [
      'He opened the door, looked, and left.',
      'Darwaza khola, bheed dekhi, aur chala gaya.',
      'दरवाज़ा खोला, भीड़ देखी, और चला गया।',
    ],
    [
      'I did not even see his face. I was busy with my scissors.',
      'Maine uska chehra bhi nahi dekha. Main kaam mein tha.',
      'मैंने उसका चेहरा भी नहीं देखा। मैं काम में था।',
    ],
    [
      'Now people join the line on their phone and come when it is their turn.',
      'Ab log phone se line mein lagte hain, aur apni baari par aate hain.',
      'अब लोग फ़ोन से लाइन में लगते हैं, और अपनी बारी पर आते हैं।',
    ],
    [
      'The crowd is the same. Nobody stands at the door.',
      'Kaam utna hi hai. Bas darwaze par bheed nahi.',
      'काम उतना ही है। बस दरवाज़े पर भीड़ नहीं।',
    ],
    ['He looked. He left.', 'Dekha. Aur chala gaya.', 'देखा। और चला गया।'],
  ),
  m(
    'phone-foam',
    'the phone rings while the hands are full of foam',
    'BOOKING',
    'HUMOUR',
    'HUMOUR',
    'SHOP',
    'imran',
    'chacha',
    ['CALLS'],
    ['MENS_SALON', 'UNISEX', 'ROADSIDE_BARBER'],
    [
      'The phone only rings when your hands are full of foam.',
      'Phone tabhi bajta hai jab haath mein jhaag ho.',
      'फ़ोन तभी बजता है जब हाथ में झाग हो।',
    ],
    [
      'Three calls, one shave, and foam on the screen.',
      'Teen call, ek shave, aur screen par jhaag.',
      'तीन कॉल, एक शेव, और स्क्रीन पर झाग।',
    ],
    [
      'Now customers choose the time themselves, online.',
      'Ab customer khud online time chunta hai.',
      'अब ग्राहक ख़ुद ऑनलाइन समय चुनता है।',
    ],
    [
      'The phone is quiet. The foam stays where it belongs.',
      'Phone shaant hai. Jhaag apni jagah hai.',
      'फ़ोन शांत है। झाग अपनी जगह है।',
    ],
    ['Foam and phone', 'Jhaag aur phone', 'झाग और फ़ोन'],
  ),
  m(
    'day-total',
    "the owner counts the day's money late at night",
    'BILLING',
    'OWNER_STORY',
    'RELIEF',
    'COUNTER',
    'meena',
    'pooja',
    ['REGISTER'],
    ['PARLOUR', 'FAMILY_SALON', 'MEDIUM'],
    [
      'The shop closes at nine. The day ends at eleven.',
      'Dukaan nau baje band hoti hai. Din gyarah baje.',
      'दुकान नौ बजे बंद होती है। दिन ग्यारह बजे।',
    ],
    [
      'I add it up three times and get three totals.',
      'Teen baar jodti hoon, teen alag jawab aate hain.',
      'तीन बार जोड़ती हूँ, तीन अलग जवाब आते हैं।',
    ],
    [
      "Now the invoices and the day's report are ready on the phone.",
      'Ab invoice aur din ki report phone par taiyaar rehti hai.',
      'अब इनवॉइस और दिन की रिपोर्ट फ़ोन पर तैयार रहती है।',
    ],
    [
      "Nine o'clock means nine o'clock.",
      'Nau baje matlab nau baje.',
      'नौ बजे मतलब नौ बजे।',
    ],
    [
      'Three times. Three totals.',
      'Teen baar joda. Teen jawab.',
      'तीन बार जोड़ा। तीन जवाब।',
    ],
  ),
  m(
    'who-is-free',
    'nobody knows which employee is free',
    'STAFF',
    'HUMOUR',
    'HUMOUR',
    'PARLOUR',
    'meena',
    'pooja',
    ['BUBBLES'],
    ['UNISEX', 'MEDIUM', 'SPA'],
    [
      'Four employees. One question: who is free?',
      'Chaar log staff mein. Ek sawaal: khaali kaun hai?',
      'चार लोग स्टाफ़ में। एक सवाल: ख़ाली कौन है?',
    ],
    [
      'Everybody pointed at somebody else.',
      'Sabne ek doosre ki taraf ishaara kiya.',
      'सबने एक दूसरे की तरफ़ इशारा किया।',
    ],
    [
      "Now every employee's bookings are in one place.",
      'Ab har staff ki booking ek jagah dikhti hai.',
      'अब हर स्टाफ़ की बुकिंग एक जगह दिखती है।',
    ],
    [
      'Nobody asks. Everybody knows.',
      'Ab koi poochhta nahi. Sabko pata hai.',
      'अब कोई पूछता नहीं। सबको पता है।',
    ],
    ['Who is free?', 'Khaali kaun hai?', 'ख़ाली कौन है?'],
  ),
  m(
    'colour-finished',
    'the hair colour runs out in the middle of a service',
    'STOCK',
    'HUMOUR',
    'SURPRISE',
    'PARLOUR',
    'meena',
    'pooja',
    [],
    ['PARLOUR', 'PREMIUM', 'UNISEX'],
    [
      'Half the hair is coloured. The tube is empty.',
      'Aadhe baal color ho gaye. Tube khatam.',
      'आधे बाल कलर हो गए। ट्यूब ख़त्म।',
    ],
    [
      'It was on the shelf yesterday. I am sure. Almost.',
      'Kal tak shelf par tha. Pakka. Shayad.',
      'कल तक शेल्फ़ पर था। पक्का। शायद।',
    ],
    [
      'Now I look at my stock on the phone before I start.',
      'Ab shuru karne se pehle phone par stock dekh leti hoon.',
      'अब शुरू करने से पहले फ़ोन पर स्टॉक देख लेती हूँ।',
    ],
    [
      'A full shelf, and both halves in one colour.',
      'Shelf bhi poori, aur baal bhi poore ek rang ke.',
      'शेल्फ़ भी पूरी, और बाल भी पूरे एक रंग के।',
    ],
    [
      'Half done. Tube empty.',
      'Aadha kaam. Tube khatam.',
      'आधा काम। ट्यूब ख़त्म।',
    ],
  ),
  m(
    'village-trip',
    'the owner travels and worries about the shop',
    'REMOTE',
    'ASPIRATION',
    'CALM',
    'HOME',
    'imran',
    'chacha',
    [],
    ['MENS_SALON', 'DIGITAL', 'MEDIUM'],
    [
      'He went to his village. His mind stayed in the shop.',
      'Woh gaon gaya. Dimaag dukaan mein reh gaya.',
      'वह गाँव गया। दिमाग़ दुकान में रह गया।',
    ],
    [
      'I called the shop nine times in one day.',
      'Ek din mein nau baar dukaan par phone kiya.',
      'एक दिन में नौ बार दुकान पर फ़ोन किया।',
    ],
    [
      'Now I see bookings, the queue and the revenue on my phone.',
      'Ab booking, line aur kamai phone par dikh jaati hai.',
      'अब बुकिंग, लाइन और कमाई फ़ोन पर दिख जाती है।',
    ],
    [
      'Nine calls became one look. Then I ate mangoes.',
      'Nau call ki jagah ek nazar. Phir aam khaye.',
      'नौ कॉल की जगह एक नज़र। फिर आम खाए।',
    ],
    ['Nine calls a day', 'Ek din. Nau call.', 'एक दिन। नौ कॉल।'],
  ),
  m(
    'old-regular',
    'a regular customer of many years has quietly stopped coming',
    'RETENTION',
    'OWNER_STORY',
    'NOSTALGIA',
    'SHOP',
    'ramesh',
    'chacha',
    ['CALENDAR'],
    ['FAMILY_SALON', 'ROADSIDE_BARBER', 'PARLOUR'],
    [
      'He came every month for ten years. Then he did not.',
      'Das saal har mahine aaya. Phir nahi aaya.',
      'दस साल हर महीने आया। फिर नहीं आया।',
    ],
    [
      'I noticed after half a year. That is what hurts.',
      'Mujhe chhe mahine baad pata chala. Yahi baat chubhti hai.',
      'मुझे छह महीने बाद पता चला। यही बात चुभती है।',
    ],
    [
      'So I sent him an invite: your chair is waiting.',
      'Maine ek invite bheja: aapki kursi khaali hai.',
      'मैंने एक इनवाइट भेजा: आपकी कुर्सी ख़ाली है।',
    ],
    [
      'He came on Sunday. And he brought his grandson.',
      'Woh ravivar ko aaye. Pote ko saath laaye.',
      'वह रविवार को आए। पोते को साथ लाए।',
    ],
    [
      'When did he last come?',
      'Woh aakhri baar kab aaye the?',
      'वह आख़िरी बार कब आए थे?',
    ],
  ),
  m(
    'shop-nobody-finds',
    'a good shop in a side street that nobody finds',
    'CUSTOMERS',
    'ASPIRATION',
    'HOPE',
    'STREET',
    'imran',
    'pooja',
    [],
    ['ROADSIDE_BARBER', 'NEW_OWNER', 'MENS_SALON'],
    [
      'The best haircut in the lane. Nobody knew the lane.',
      'Haath mein hunar tha. Gali ka pata kisi ko nahi.',
      'हाथ में हुनर था। गली का पता किसी को नहीं।',
    ],
    [
      'People asked for the way and gave up at the second corner.',
      'Log rasta poochhte the aur doosre mod se laut jaate the.',
      'लोग रास्ता पूछते थे और दूसरे मोड़ से लौट जाते थे।',
    ],
    [
      'Now the shop has its own page that people nearby can see.',
      'Ab dukaan ka apna page hai, jo aas paas ke log dekh sakte hain.',
      'अब दुकान का अपना पेज है, जो आस पास के लोग देख सकते हैं।',
    ],
    [
      'The lane is still narrow. The way is known.',
      'Gali ab bhi patli hai. Bas ab pata sabko hai.',
      'गली अब भी पतली है। बस अब पता सबको है।',
    ],
    ['Good work. Hidden shop.', 'Hunar tha. Pata nahi.', 'हुनर था। पता नहीं।'],
  ),
  m(
    'three-keys',
    'an owner with three branches carries three diaries',
    'BRANCHES',
    'PRODUCT',
    'RELIEF',
    'OFFICE',
    'kavya',
    'pooja',
    ['REGISTER'],
    ['MULTI_BRANCH', 'FRANCHISE'],
    [
      'Three branches. Three diaries. One headache.',
      'Teen branch. Teen diary. Ek sardard.',
      'तीन ब्रांच। तीन डायरी। एक सरदर्द।',
    ],
    [
      'By the time I read the third one, the first was old.',
      'Teesri padhne tak pehli purani ho jaati thi.',
      'तीसरी पढ़ने तक पहली पुरानी हो जाती थी।',
    ],
    [
      'Now all my salons are in one account, and I switch between them.',
      'Ab saare salon ek account mein hain, bas badalna hota hai.',
      'अब सारे सैलून एक अकाउंट में हैं, बस बदलना होता है।',
    ],
    [
      'Three branches. One look. No headache.',
      'Teen branch. Ek nazar. Sardard gaya.',
      'तीन ब्रांच। एक नज़र। सरदर्द गया।',
    ],
    ['3 branches. 3 diaries.', '3 branch. 3 diary.', '3 ब्रांच। 3 डायरी।'],
  ),
  m(
    'open-day',
    'the last night before opening the first own salon',
    'NEW_SALON',
    'ASPIRATION',
    'AMBITION',
    'SHOP',
    'imran',
    'chacha',
    [],
    ['NEW_OWNER'],
    [
      'Tomorrow the shutter goes up for the first time.',
      'Kal pehli baar apna shutter uthega.',
      'कल पहली बार अपना शटर उठेगा।',
    ],
    [
      'The chairs are ready. My stomach is not.',
      'Kursiyan taiyaar hain. Dil taiyaar nahi.',
      'कुर्सियाँ तैयार हैं। दिल तैयार नहीं।',
    ],
    [
      'The page is ready too, with online booking and a code at the door.',
      'Page bhi taiyaar hai, online booking aur darwaze par code ke saath.',
      'पेज भी तैयार है, ऑनलाइन बुकिंग और दरवाज़े पर कोड के साथ।',
    ],
    [
      'Whoever comes first, the tea is on me.',
      'Jo pehle aayega, chai meri taraf se.',
      'जो पहले आएगा, चाय मेरी तरफ़ से।',
    ],
    ['One night before', 'Bas ek raat baaki', 'बस एक रात बाक़ी'],
  ),
  m(
    'greet-by-name',
    'greeting every customer by name',
    null,
    'EDUCATION',
    'BELONGING',
    'SHOP',
    'ramesh',
    'chacha',
    [],
    ['ROADSIDE_BARBER', 'FAMILY_SALON', 'PARLOUR', 'NEW_OWNER'],
    [
      'The cheapest thing in your shop is also the strongest.',
      'Dukaan ki sabse sasti cheez, sabse taakatwar bhi hai.',
      'दुकान की सबसे सस्ती चीज़, सबसे ताक़तवर भी है।',
    ],
    [
      "It is the customer's name. Say it when they come in.",
      'Customer ka naam. Andar aate hi lijiye.',
      'ग्राहक का नाम। अंदर आते ही लीजिए।',
    ],
    [
      'Write down one small thing after every visit: tea, tea without sugar, short on the sides.',
      'Har baar ek chhoti baat likh lijiye. Chai bina cheeni, side se chhote baal.',
      'हर बार एक छोटी बात लिख लीजिए। चाय बिना चीनी, साइड से छोटे बाल।',
    ],
    [
      'Next time, you remember. And so do they.',
      'Agli baar aapko yaad rahega. Aur unhe bhi.',
      'अगली बार आपको याद रहेगा। और उन्हें भी।',
    ],
    ['Say the name', 'Naam lijiye', 'नाम लीजिए'],
  ),
  m(
    'price-board',
    'a price list everybody can read',
    null,
    'EDUCATION',
    'CURIOSITY',
    'SHOP',
    'imran',
    'pooja',
    [],
    ['ROADSIDE_BARBER', 'NEW_OWNER', 'PARLOUR', 'UNISEX'],
    [
      'The question customers do not ask, and then do not come back.',
      'Woh sawaal jo customer poochhta nahi, aur phir aata bhi nahi.',
      'वह सवाल जो ग्राहक पूछता नहीं, और फिर आता भी नहीं।',
    ],
    [
      'How much will it cost? Many are too shy to ask.',
      'Kitna lagega? Bahut log poochhne mein sharmaate hain.',
      'कितना लगेगा? बहुत लोग पूछने में शरमाते हैं।',
    ],
    [
      'Put the price list where they sit, not where you stand.',
      'Rate list wahan lagaiye jahan woh baithte hain.',
      'रेट लिस्ट वहाँ लगाइए जहाँ वे बैठते हैं।',
    ],
    [
      'A clear price is a kind of respect.',
      'Saaf daam bhi ek izzat hai.',
      'साफ़ दाम भी एक इज़्ज़त है।',
    ],
    [
      'The unasked question',
      'Jo sawaal koi nahi poochhta',
      'जो सवाल कोई नहीं पूछता',
    ],
  ),
  m(
    'clean-minute',
    'one clean minute between two customers',
    null,
    'EDUCATION',
    'CALM',
    'PARLOUR',
    'meena',
    'pooja',
    ['CLOCK'],
    ['PARLOUR', 'UNISEX', 'PREMIUM', 'SPA'],
    [
      'One minute decides whether she trusts your salon.',
      'Ek minute mein bharosa banta hai.',
      'एक मिनट में भरोसा बनता है।',
    ],
    [
      'The minute between two customers. She is watching.',
      'Do customer ke beech ka ek minute. Woh dekh rahi hoti hai.',
      'दो ग्राहक के बीच का एक मिनट। वह देख रही होती है।',
    ],
    [
      'Clean the comb and the chair in front of her, not behind the curtain.',
      'Kanghi aur kursi unke saamne saaf kijiye, parde ke peechhe nahi.',
      'कंघी और कुर्सी उनके सामने साफ़ कीजिए, परदे के पीछे नहीं।',
    ],
    [
      'Clean work is good. Seen clean work is trust.',
      'Safai achhi hai. Dikhti hui safai, bharosa hai.',
      'सफ़ाई अच्छी है। दिखती हुई सफ़ाई, भरोसा है।',
    ],
    ['One minute of trust', 'Bharose ka ek minute', 'भरोसे का एक मिनट'],
  ),
  m(
    'festival-list',
    'planning the week before a festival',
    'WAITING',
    'SEASONAL',
    'BELONGING',
    'SHOP',
    'ramesh',
    'rohan',
    ['DIYAS'],
    ['FAMILY_SALON', 'MENS_SALON', 'PARLOUR'],
    [
      'Everyone wants a haircut on the same evening.',
      'Tyohaar se pehle sabko ek hi shaam baal katwane hain.',
      'त्योहार से पहले सबको एक ही शाम बाल कटवाने हैं।',
    ],
    [
      'The whole street is in my shop, and my family is at home.',
      'Poora mohalla dukaan mein, aur ghar wale raah dekh rahe hain.',
      'पूरा मोहल्ला दुकान में, और घर वाले राह देख रहे हैं।',
    ],
    [
      'This time the line is on the phone, and everyone sees their turn.',
      'Is baar line phone par hai, sabko apni baari dikhti hai.',
      'इस बार लाइन फ़ोन पर है, सबको अपनी बारी दिखती है।',
    ],
    [
      'A happy festival, for the shopkeeper as well.',
      'Tyohaar mubarak. Dukaandaar ko bhi.',
      'त्योहार मुबारक। दुकानदार को भी।',
    ],
    [
      'One evening. The whole street.',
      'Ek shaam. Poora mohalla.',
      'एक शाम। पूरा मोहल्ला।',
    ],
  ),
  m(
    'expensive-software',
    'an owner who had bad experience with software',
    'SOFTWARE',
    'PRODUCT',
    'RELIEF',
    'OFFICE',
    'kavya',
    'imran',
    [],
    ['SWITCHER', 'DIGITAL', 'MEDIUM', 'FRANCHISE'],
    [
      'She had five apps for one salon.',
      'Ek salon ke liye paanch app.',
      'एक सैलून के लिए पाँच ऐप।',
    ],
    [
      'One for booking, one for bills, one for staff, and two I forgot.',
      'Ek booking ka, ek bill ka, ek staff ka, aur do yaad nahi.',
      'एक बुकिंग का, एक बिल का, एक स्टाफ़ का, और दो याद नहीं।',
    ],
    [
      'Now booking, the live queue, staff and reports are together.',
      'Ab booking, live line, staff aur report ek saath hain.',
      'अब बुकिंग, लाइव लाइन, स्टाफ़ और रिपोर्ट एक साथ हैं।',
    ],
    [
      'One password. I can even remember it.',
      'Ek password. Woh bhi yaad rehta hai.',
      'एक पासवर्ड। वह भी याद रहता है।',
    ],
    ['5 apps. 1 salon.', '5 app. 1 salon.', '5 ऐप। 1 सैलून।'],
  ),
  m(
    'tea-break',
    'an owner who never sits down',
    'WAITING',
    'HUMOUR',
    'HUMOUR',
    'SHOP',
    'ramesh',
    'rohan',
    ['CLOCK'],
    ['ROADSIDE_BARBER', 'LOW_DIGITAL', 'FAMILY_SALON'],
    [
      'This tea was hot this morning.',
      'Yeh chai subah garam thi.',
      'यह चाय सुबह गरम थी।',
    ],
    [
      'Every sip, someone asks: how long?',
      'Har ghoont par koi poochhta hai: kitna time?',
      'हर घूँट पर कोई पूछता है: कितना टाइम?',
    ],
    [
      'Now they see their turn on the phone and stop asking me.',
      'Ab baari phone par dikhti hai, mujhse koi nahi poochhta.',
      'अब बारी फ़ोन पर दिखती है, मुझसे कोई नहीं पूछता।',
    ],
    [
      'First hot tea in years. I burnt my tongue.',
      'Barson baad garam chai. Zabaan jal gayi.',
      'बरसों बाद गरम चाय। ज़बान जल गई।',
    ],
    ['Hot this morning', 'Subah garam thi', 'सुबह गरम थी'],
  ),
];

export const TELLINGS: Partial<
  Record<MktFormat, { idea: string; fits: (x: MomentSeed) => boolean }>
> = {
  SHORT_STORY: {
    idea: 'Told as a small film in five pictures',
    fits: (x) => x.pillar !== 'EDUCATION',
  },
  SKETCH: {
    idea: 'Played as a quick sketch with a serious face',
    fits: (x) => x.pillar === 'HUMOUR' || x.emotion === 'SURPRISE',
  },
  POV: { idea: 'Seen by the customer in the chair', fits: () => true },
  BEFORE_AFTER: {
    idea: 'The same shop twice: before and after',
    fits: (x) => !!x.need,
  },
  LESSON: {
    idea: 'One lesson with something to try tomorrow',
    fits: (x) => x.pillar === 'EDUCATION',
  },
  QUESTION: { idea: 'Ends with a question to the viewer', fits: () => true },
  CONVERSATION: {
    idea: 'Two people talk while the work goes on',
    fits: () => true,
  },
};
const L: Record<MktLanguage, 0 | 1 | 2> = { en: 0, hinglish: 1, hi: 2 };
export const said = (s: Say, l: MktLanguage) => ({
  text: s[L[l]],
  ...(l === 'hinglish' ? { say: s[2] } : {}),
});
const ASK: Say = [
  'Does this happen in your salon too?',
  'Aapke salon mein bhi aisa hota hai?',
  'आपके सैलून में भी ऐसा होता है?',
];
export const CTA_SAY: Say = [
  'Message us for your salon.',
  'Apne salon ke liye humse baat karein.',
  'अपने सैलून के लिए हमसे बात करें।',
];
const FOLLOW_SAY: Say = [
  'Follow for more.',
  'Aise aur video ke liye follow karein.',
  'ऐसे और वीडियो के लिए फ़ॉलो करें।',
];
const TAGS: Record<MktLanguage, string[]> = {
  en: ['#SalonOwner', '#SalonBusiness', '#FastQue'],
  hinglish: ['#SalonOwner', '#BarberLife', '#FastQue'],
  hi: ['#सैलून', '#SalonOwner', '#FastQue'],
};
const MUSIC: Record<MktEmotion, string> = {
  PRIDE: 'velvet',
  RELIEF: 'clean',
  HOPE: 'sunrise',
  HUMOUR: 'spark',
  NOSTALGIA: 'velvet',
  CURIOSITY: 'pulse',
  BELONGING: 'sunrise',
  CALM: 'skyline',
  AMBITION: 'skyline',
  SURPRISE: 'spark',
};

/** A complete script from one moment, one telling and one language. */
export function scriptFrom(
  x: MomentSeed,
  format: MktFormat,
  language: MktLanguage,
  o: {
    persona?: MktPersona;
    city?: string | null;
    series?: string | null;
    episode?: number | null;
  } = {},
): MktScript {
  const line = (who: string, s: Say) => ({ who, ...said(s, language) });
  const words = (s: Say) => s[L[language]];
  const follow = x.need === null;
  const kind = follow ? 'FOLLOW' : 'WHATSAPP';
  const chair = x.set === 'SHOP' && x.owner !== 'meena';
  const pov = format === 'POV';
  const talk = format === 'CONVERSATION';
  const scenes = [
    {
      id: 's1',
      kind: 'ACT',
      set: x.set,
      shot: 'WIDE',
      props: x.props,
      words: words(x.words),
      sound: x.props.includes('CALLS')
        ? 'RING'
        : x.props.includes('CLOCK')
          ? 'TICK'
          : 'WHOOSH',
      cast: [
        {
          who: x.owner,
          mood: 'NEUTRAL',
          action: x.props.includes('CALLS') ? 'PHONE' : 'IDLE',
        },
      ],
      lines: [line(pov ? x.other : 'NARRATOR', x.hook)],
      direction: `Open on ${x.what}. The words are on the first frame.`,
    },
    {
      id: 's2',
      kind: 'ACT',
      set: x.set,
      shot: talk ? 'MEDIUM' : 'CLOSE',
      move: format === 'SKETCH' ? 'STILL' : 'PUSH',
      cast: [
        { who: x.owner, mood: follow ? 'NEUTRAL' : 'WORRIED', action: 'TALK' },
        ...(talk ? [{ who: x.other, mood: 'NEUTRAL', action: 'WAIT' }] : []),
      ],
      lines: [line(x.owner, x.pain)],
      hold: 0.6,
      direction:
        format === 'SKETCH'
          ? 'Completely serious face. Wait a beat after the line.'
          : 'Honest, never pitiful.',
    },
    {
      id: 's3',
      kind: 'ACT',
      set: x.set,
      shot: 'MEDIUM',
      cut: 'SLIDE',
      sound: 'POP',
      cast: [
        { who: x.owner, mood: 'HAPPY', action: follow ? 'POINT' : 'PHONE' },
      ],
      props: x.key === 'open-day' ? ['QR'] : [],
      lines: [line(x.owner, x.turn)],
      direction: 'The turn. Lighter, a little faster.',
    },
    {
      id: 's4',
      kind: 'ACT',
      set: x.set,
      shot: 'MEDIUM',
      cut: 'FADE',
      sound: chair ? 'SNIP' : 'DING',
      cast: chair
        ? [
            { who: x.other, mood: 'HAPPY', action: 'SIT' },
            { who: x.owner, mood: 'PROUD', action: 'CUT' },
          ]
        : [
            { who: x.other, mood: 'HAPPY', action: 'IDLE' },
            { who: x.owner, mood: 'PROUD', action: 'WAVE' },
          ],
      lines: [line(x.owner, x.close)],
      hold: 0.8,
      direction: 'The new normal. The owner has the last word.',
    },
    ...(format === 'QUESTION'
      ? [
          {
            id: 's5',
            kind: 'CARD',
            words: words(ASK),
            points: [],
            cut: 'SLIDE',
            lines: [line('NARRATOR', ASK)],
          },
        ]
      : []),
  ];
  const hook = words(x.hook);
  const persona = o.persona ?? x.personas[0];
  const caption = [hook, words(x.close), words(ASK)].join('\n\n');
  return mktScriptSchema.parse({
    title: words(x.words),
    objective: `${MKT_PERSONAS[persona].label}: recognise ${x.what}${follow ? ' and try one thing tomorrow' : ' and see one simple way out'}.`,
    persona,
    pillar: x.pillar,
    format,
    framework: follow ? 'EDUCATE' : format === 'BEFORE_AFTER' ? 'PAS' : 'STORY',
    awareness: 'PROBLEM',
    language,
    city: o.city ?? null,
    need: x.need,
    emotion: x.emotion,
    series: o.series ?? null,
    episode: o.episode ?? null,
    fictional: true,
    hook,
    altHooks: [words(x.words)],
    scenes,
    cta: {
      kind,
      text: MKT_CTAS[kind].say[language],
      ...(language === 'hinglish'
        ? { say: follow ? FOLLOW_SAY[2] : CTA_SAY[2] }
        : { say: words(follow ? FOLLOW_SAY : CTA_SAY) }),
    },
    music: MUSIC[x.emotion],
    cover: words(x.words),
    thumbnail: x.what,
    hashtags: TAGS[language],
    facts: x.need ? [{ claim: x.turn[0], source: x.need }] : [],
    captions: {
      INSTAGRAM: caption,
      FACEBOOK: caption,
      YOUTUBE: hook,
      LINKEDIN: caption,
      WHATSAPP: hook,
      WEBSITE: caption,
    },
  });
}
export const momentsFor = (p?: MktPersona, pillar?: MktPillar) =>
  MOMENTS.filter(
    (x) => (!p || x.personas.includes(p)) && (!pillar || x.pillar === pillar),
  );
export { MKT_PERSONA_KEYS };
