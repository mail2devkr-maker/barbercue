import {
  mktScriptSchema,
  type MktScript,
  type MktScriptInput,
} from '@barbercue/shared';

/** Ten finished scripts with their storyboards. All stories and people are made up. */
type Scene = MktScriptInput['scenes'][number];
type Line = [who: string, text: string, say?: string];
const cast = (list: string): Scene['cast'] =>
  list
    .split(' ')
    .filter(Boolean)
    .map((x) => {
      const [who, mood, action] = x.split(':');
      return { who, mood, action } as NonNullable<Scene['cast']>[number];
    });
const n = (who: string) => (who === 'N' ? 'NARRATOR' : who);
const act = (
  set: Scene['set'],
  people: string,
  lines: Line[],
  o: Partial<Scene> = {},
): Omit<Scene, 'id'> => ({
  kind: 'ACT',
  set,
  cast: cast(people),
  lines: lines.map(([w, text, say]) => ({
    who: n(w),
    text,
    ...(say ? { say } : {}),
  })),
  ...o,
});
const card = (
  words: string,
  points: string[],
  lines: Line[],
  o: Partial<Scene> = {},
): Omit<Scene, 'id'> => ({
  ...act('SHOP', '', lines, o),
  kind: 'CARD',
  words,
  points,
});
const screen = (
  asset: string,
  words: string,
  lines: Line[],
  o: Partial<Scene> = {},
): Omit<Scene, 'id'> => ({
  ...act('SHOP', '', lines, o),
  kind: 'SCREEN',
  asset,
  words,
});
const make = (
  s: Omit<MktScriptInput, 'scenes' | 'captions'> & {
    scenes: Array<Omit<Scene, 'id'>>;
    caption: string;
    short: string;
  },
): MktScript => {
  const { caption, short, scenes, ...rest } = s;
  return mktScriptSchema.parse({
    ...rest,
    scenes: scenes.map((x, i) => ({ id: `s${i + 1}`, ...x })),
    captions: {
      INSTAGRAM: caption,
      FACEBOOK: caption,
      YOUTUBE: short,
      LINKEDIN: caption,
      WHATSAPP: short,
      WEBSITE: caption,
    },
  });
};
const CTA = {
  chat: {
    kind: 'WHATSAPP',
    text: 'WhatsApp par baat karein',
    say: 'अपने सैलून के लिए व्हाट्सऐप पर बात करें।',
  },
  chatHi: {
    kind: 'WHATSAPP',
    text: 'WhatsApp पर बात करें',
    say: 'अपने सैलून के लिए व्हाट्सऐप पर बात करें।',
  },
  demoEn: {
    kind: 'DEMO',
    text: 'Ask for a free demo',
    say: 'Want to see it for your salon? Ask for a free demo.',
  },
  demoHi: {
    kind: 'DEMO',
    text: 'मुफ़्त डेमो के लिए पूछें',
    say: 'अपने सैलून में देखना है? मुफ़्त डेमो के लिए पूछें।',
  },
  followHi: {
    kind: 'FOLLOW',
    text: 'ऐसे और टिप्स के लिए फ़ॉलो करें',
    say: 'ऐसी और बातों के लिए फ़ॉलो करें।',
  },
} as const;

export const SCRIPTS: MktScript[] = [
  make({
    title: 'Papa ki kursi',
    objective:
      'Owners of small shops see that a phone queue protects their craft instead of replacing it.',
    persona: 'FAMILY_SALON',
    pillar: 'OWNER_STORY',
    format: 'MICROFILM',
    framework: 'STORY',
    awareness: 'PROBLEM',
    language: 'hinglish',
    need: 'WAITING',
    emotion: 'PRIDE',
    series: 'papa-ka-salon',
    episode: 1,
    hook: 'Papa ne tees saal mein ek Sunday ghar par nahi khaya.',
    altHooks: [
      'Papa, aaj khaana garam khaoge?',
      'Tees saal. Ek kursi. Ek bhi garam khaana nahi.',
    ],
    scenes: [
      act(
        'SHOP',
        'ramesh:TIRED:THINK',
        [
          [
            'rohan',
            'Papa ne tees saal mein ek Sunday ghar par nahi khaya.',
            'पापा ने तीस साल में एक रविवार घर पर नहीं खाया।',
          ],
        ],
        {
          words: '30 saal. Ek bhi garam khaana nahi.',
          props: ['QUEUE', 'CLOCK'],
          shot: 'WIDE',
          sound: 'TICK',
          direction:
            'The shop is full. Ramesh looks at the clock, then at his tiffin.',
          prompt:
            'Flat vector, small Indian barber shop on a Sunday, full waiting bench, grey-haired barber in apron, warm morning light',
        },
      ),
      act(
        'SHOP',
        'chacha:ANNOYED:WAIT ramesh:WORRIED:TALK',
        [
          ['chacha', 'Ramesh, kitna time?', 'रमेश, कितना टाइम?'],
          ['ramesh', 'Bas do minute, bhaiya.', 'बस दो मिनट, भैया।'],
        ],
        {
          shot: 'MEDIUM',
          move: 'HANDHELD',
          direction:
            'Ramesh answers without looking up. He has said it a thousand times.',
          continuity: 'Same shop, same apron, clock ten minutes later',
        },
      ),
      act(
        'HOME',
        'rohan:NEUTRAL:TALK ramesh:TIRED:IDLE',
        [
          [
            'rohan',
            'Papa, line phone mein laga dete hain. Log ghar se apni baari dekh lenge.',
            'पापा, लाइन फ़ोन में लगा देते हैं। लोग घर से अपनी बारी देख लेंगे।',
          ],
          [
            'ramesh',
            'Meri dukaan app nahi, haath se chalti hai.',
            'मेरी दुकान ऐप नहीं, हाथ से चलती है।',
          ],
        ],
        {
          time: 'NIGHT',
          cut: 'FADE',
          shot: 'MEDIUM',
          move: 'PUSH',
          direction:
            'Late dinner. Rohan is careful, Ramesh is hurt more than angry.',
        },
      ),
      act(
        'HOME',
        'rohan:HAPPY:TALK',
        [
          [
            'rohan',
            'Haath aapke hi rahenge, Papa. Bas line phone mein aa jaayegi.',
            'हाथ आपके ही रहेंगे, पापा। बस लाइन फ़ोन में आ जाएगी।',
          ],
        ],
        {
          time: 'NIGHT',
          shot: 'CLOSE',
          direction: 'The line the film is about. Say it softly.',
        },
      ),
      act(
        'SHOP',
        'chacha:HAPPY:SIT ramesh:HAPPY:CUT',
        [
          [
            'chacha',
            'Main to ghar se nikla jab meri baari aane wali thi!',
            'मैं तो घर से निकला जब मेरी बारी आने वाली थी!',
          ],
        ],
        {
          cut: 'SLIDE',
          sound: 'SNIP',
          shot: 'MEDIUM',
          direction: 'Next Sunday. The bench is empty, the chair is not.',
        },
      ),
      act(
        'HOME',
        'ramesh:PROUD:TALK rohan:HAPPY:CHEER',
        [['ramesh', 'Roti garam hai aaj.', 'रोटी गरम है आज।']],
        {
          cut: 'FADE',
          words: 'Dukaan wahi. Haath wahi.',
          hold: 0.9,
          direction:
            'Sunday noon at home. Ramesh does not say thank you. He says this instead.',
        },
      ),
    ],
    cta: CTA.chat,
    music: 'velvet',
    cover: 'Papa ka pehla garam Sunday',
    thumbnail: 'Ramesh looking at the clock in a full shop',
    hashtags: ['#PapaKaSalon', '#BarberShop', '#SalonOwner', '#FastQue'],
    facts: [
      {
        claim: 'Customers join the line by phone and see their turn',
        source: 'WAITING',
      },
    ],
    caption:
      'Tees saal ki dukaan, aur ek bhi garam Sunday lunch nahi. Aapke ghar mein bhi aisi koi kursi khaali rehti hai?\n\nPapa Ka Salon, episode 1. Kalpanik kahani.',
    short: 'Papa ka pehla garam Sunday | Papa Ka Salon, episode 1',
  }),
  make({
    title: 'Bas do minute',
    objective:
      'Make owners laugh at the sentence they all say, and remember FastQue for it.',
    persona: 'ROADSIDE_BARBER',
    pillar: 'HUMOUR',
    format: 'SKETCH',
    framework: 'HOOK_STORY_OFFER',
    awareness: 'UNAWARE',
    language: 'hinglish',
    need: 'WAITING',
    emotion: 'HUMOUR',
    series: 'salon-owner-problems',
    episode: 1,
    hook: 'Duniya ka sabse lamba do minute.',
    altHooks: [
      'Barber ke do minute ka asli matlab.',
      'Bas do minute, bhaiya. Suna hai na?',
    ],
    scenes: [
      act(
        'SHOP',
        'ramesh:HAPPY:CUT chacha:NEUTRAL:WAIT',
        [
          ['chacha', 'Kitna time lagega?', 'कितना टाइम लगेगा?'],
          ['ramesh', 'Bas do minute!', 'बस दो मिनट!'],
        ],
        {
          words: 'Duniya ka sabse lamba 2 minute',
          shot: 'WIDE',
          props: ['CLOCK'],
          sound: 'DING',
          hold: 0.2,
          direction:
            'Bright and fast. Ramesh answers before the question ends.',
        },
      ),
      act(
        'SHOP',
        'chacha:ANNOYED:WAIT',
        [
          ['N', 'Aadhe ghante baad.', 'आधे घंटे बाद।'],
          ['ramesh', 'Bas do minute!', 'बस दो मिनट!'],
        ],
        {
          props: ['CLOCK', 'QUEUE'],
          sound: 'TICK',
          shot: 'WIDE',
          move: 'STILL',
          hold: 0.2,
          direction:
            'Exactly the same picture, more people. Ramesh is only heard.',
        },
      ),
      act(
        'SHOP',
        'chacha:TIRED:THINK',
        [
          [
            'chacha',
            'Main yahan aaya tha tab meri shaadi nahi hui thi.',
            'मैं यहाँ आया था तब मेरी शादी नहीं हुई थी।',
          ],
        ],
        {
          shot: 'CLOSE',
          move: 'PUSH',
          time: 'EVENING',
          direction: 'Completely serious. That is the joke.',
        },
      ),
      act(
        'SHOP',
        'ramesh:SURPRISED:TALK',
        [['ramesh', 'Arre! Sach mein do minute!', 'अरे! सच में दो मिनट!']],
        {
          shot: 'CLOSE',
          cut: 'SLIDE',
          direction:
            'Ramesh looks at a phone and is more surprised than anyone.',
        },
      ),
      act(
        'STREET',
        'chacha:HAPPY:PHONE',
        [
          [
            'chacha',
            'Line phone mein. Main chai ki dukaan par.',
            'लाइन फ़ोन में। मैं चाय की दुकान पर।',
          ],
        ],
        {
          words: 'Baari phone par dikhti hai',
          cut: 'SLIDE',
          shot: 'MEDIUM',
          direction: 'Chacha in the evening light, relaxed at last.',
          time: 'EVENING',
        },
      ),
      act(
        'SHOP',
        'ramesh:HAPPY:WAVE',
        [
          [
            'ramesh',
            'Ab do minute matlab do minute. Lagbhag.',
            'अब दो मिनट मतलब दो मिनट। लगभग।',
          ],
        ],
        {
          hold: 0.7,
          shot: 'MEDIUM',
          sound: 'POP',
          direction: 'He cannot help himself: "lagbhag".',
        },
      ),
    ],
    cta: CTA.chat,
    music: 'spark',
    cover: 'Bas do minute!',
    thumbnail: 'Chacha, bored, under the clock',
    hashtags: [
      '#BasDoMinute',
      '#SalonOwnerProblems',
      '#BarberLife',
      '#FastQue',
    ],
    facts: [
      {
        claim: 'The customer waits elsewhere and sees the turn on the phone',
        source: 'WAITING',
      },
    ],
    caption:
      'Us barber ko tag karein jiske do minute kabhi khatam nahi hote.\n\nKalpanik kahani, asli dard.',
    short: 'Barber ke "do minute" ka asli matlab',
  }),
  make({
    title: 'मंगलवार की ख़ाली कुर्सी',
    objective:
      'Teach owners three ways to use a slow weekday; build trust without selling.',
    persona: 'MENS_SALON',
    pillar: 'EDUCATION',
    format: 'LESSON',
    framework: 'EDUCATE',
    awareness: 'PROBLEM',
    language: 'hi',
    need: null,
    emotion: 'CURIOSITY',
    series: 'barber-business-school',
    episode: 1,
    fictional: true,
    hook: 'रविवार को भीड़, मंगलवार को सन्नाटा?',
    altHooks: [
      'ख़ाली कुर्सी भी किराया देती है।',
      'मंगलवार को ग्राहक कहाँ जाते हैं?',
    ],
    scenes: [
      act(
        'SHOP',
        'imran:WORRIED:WAIT',
        [['imran', 'रविवार को भीड़, मंगलवार को सन्नाटा?']],
        {
          words: 'मंगलवार की ख़ाली कुर्सी',
          shot: 'WIDE',
          props: ['CLOCK'],
          sound: 'TICK',
          direction: 'Empty shop. Only the clock is busy.',
        },
      ),
      act(
        'SHOP',
        'imran:NEUTRAL:POINT',
        [['imran', 'किराया तो मंगलवार को भी लगता है। तीन काम आज़माइए।']],
        {
          shot: 'MEDIUM',
          direction:
            'Straight to the viewer, like a friend from the next shop.',
        },
      ),
      card(
        'ख़ाली दिन के 3 काम',
        [
          'पुराने ग्राहक को ख़ुद बुलाइए',
          'लंबा काम इसी दिन रखिए',
          'हर हफ़्ते गिनिए',
        ],
        [
          ['N', 'पहला। जो ग्राहक महीने भर से नहीं आया, उसे ख़ुद बुलाइए।'],
          ['N', 'दूसरा। हेयर कलर जैसा लंबा काम इसी दिन रखिए।'],
          ['N', 'और हर हफ़्ते लिखिए, किस दिन कितने लोग आए।'],
        ],
        {
          sound: 'POP',
          cut: 'SLIDE',
          direction: 'Each point appears with its sentence.',
        },
      ),
      act(
        'SHOP',
        'chacha:HAPPY:SIT imran:HAPPY:CUT',
        [['chacha', 'आज तो आराम से काम हो रहा है।']],
        {
          cut: 'FADE',
          shot: 'MEDIUM',
          sound: 'SNIP',
          direction: 'A quiet weekday is a luxury for a customer.',
        },
      ),
      act(
        'COUNTER',
        'imran:PROUD:BOOK',
        [['imran', 'भीड़ कम करना नहीं, भीड़ बाँटना सीखिए।']],
        {
          words: 'भीड़ बाँटिए',
          shot: 'CLOSE',
          hold: 0.8,
          direction: 'The one sentence to take home.',
        },
      ),
    ],
    cta: CTA.followHi,
    music: 'clean',
    cover: 'मंगलवार की ख़ाली कुर्सी',
    thumbnail: 'Imran alone in the shop',
    hashtags: [
      '#BarberBusinessSchool',
      '#सैलून',
      '#SalonTips',
      '#SmallBusiness',
    ],
    caption:
      'आपकी दुकान का सबसे ख़ाली दिन कौन सा है? कमेंट में लिखिए।\n\n1. एक महीने से न आए ग्राहक को ख़ुद बुलाइए\n2. लंबे काम ख़ाली दिन पर रखिए\n3. हर हफ़्ते गिनती लिखिए',
    short: 'ख़ाली दिन के 3 काम | Barber Business School',
  }),
  make({
    title: 'One scan at the door',
    objective: 'Show the phone queue on the real screen in one situation.',
    persona: 'UNISEX',
    pillar: 'PRODUCT',
    format: 'WALKTHROUGH',
    framework: 'ABCD',
    awareness: 'SOLUTION',
    language: 'en',
    need: 'WAITING',
    emotion: 'RELIEF',
    series: 'fastque-in-action',
    episode: 1,
    hook: 'Your waiting area is full. Your chairs are not the problem.',
    altHooks: [
      'What if the queue stood in their pocket?',
      'Six people, two benches, one question: how long?',
    ],
    scenes: [
      act(
        'SHOP',
        'imran:WORRIED:TALK',
        [
          [
            'imran',
            'Your waiting area is full. Your chairs are not the problem.',
          ],
        ],
        {
          words: 'Full bench. One question: how long?',
          props: ['QUEUE'],
          shot: 'WIDE',
          direction: 'Imran in front of two people waiting.',
        },
      ),
      act(
        'COUNTER',
        'pooja:HAPPY:PHONE',
        [['N', 'A customer scans the code at your shop and joins the queue.']],
        {
          props: ['QR'],
          cut: 'SLIDE',
          sound: 'POP',
          shot: 'WIDE',
          direction: 'The code on the counter is real and opens FastQue.',
        },
      ),
      screen(
        'screen-customer-queue',
        'Their turn, on their phone',
        [
          [
            'N',
            'On the phone they see their place in the line. They can wait wherever they like.',
          ],
        ],
        { cut: 'SLIDE', hold: 0.8, direction: 'Real screen, sample names.' },
      ),
      screen(
        'screen-owner-queue',
        'The whole queue, on yours',
        [['N', 'You see everyone in one list and call the next person.']],
        {
          cut: 'SLIDE',
          hold: 0.8,
          direction: 'The real screen of an owner, sample names.',
        },
      ),
      act(
        'SHOP',
        'pooja:HAPPY:SIT imran:HAPPY:CUT',
        [['pooja', 'I had a coffee and came back for my turn.']],
        { cut: 'FADE', sound: 'SNIP', shot: 'MEDIUM' },
      ),
    ],
    cta: CTA.demoEn,
    music: 'pulse',
    cover: 'One scan. No crowd at the door.',
    thumbnail: 'Pooja with the counter code',
    hashtags: ['#FastQueInAction', '#SalonSoftware', '#SalonOwner', '#FastQue'],
    facts: [
      {
        claim:
          'Customers join by phone, see their turn; the owner sees one list',
        source: 'WAITING',
      },
    ],
    caption:
      'Six people on the bench and all of them ask the same question. Here is how the queue looks when it lives on their phone.\n\nReal FastQue screens with sample names.',
    short: 'How a salon queue on the phone works',
  }),
  make({
    title: 'ग्यारह बजे तीन दुल्हनें',
    objective:
      'Parlour owners recognise the double booking and see one shared list as the answer.',
    persona: 'PARLOUR',
    pillar: 'HUMOUR',
    format: 'TWIST',
    framework: 'PAS',
    awareness: 'PROBLEM',
    language: 'hi',
    need: 'BOOKING',
    emotion: 'HUMOUR',
    series: 'salon-owner-problems',
    episode: 2,
    hook: 'ग्यारह बजे तीन दुल्हनें।',
    altHooks: [
      'डायरी में एक नाम, दरवाज़े पर तीन।',
      'शादी का मौसम, एक ही कुर्सी।',
    ],
    scenes: [
      act(
        'PARLOUR',
        'meena:SURPRISED:PHONE',
        [['meena', 'ग्यारह बजे? हाँ, पक्का!']],
        {
          words: 'ग्यारह बजे। तीन दुल्हनें।',
          props: ['CALLS'],
          sound: 'RING',
          shot: 'MEDIUM',
          direction: 'Meena on the phone, already turning to the next task.',
        },
      ),
      act(
        'PARLOUR',
        'meena:HAPPY:PHONE',
        [
          ['N', 'थोड़ी देर बाद।'],
          ['meena', 'ग्यारह बजे? हाँ हाँ, पक्का!'],
        ],
        {
          props: ['CALLS'],
          sound: 'RING',
          shot: 'CLOSE',
          move: 'STILL',
          hold: 0.2,
          direction: 'Same call, same smile. The viewer knows before she does.',
        },
      ),
      act(
        'PARLOUR',
        'pooja:ANNOYED:WAIT meena:WORRIED:THINK',
        [
          ['pooja', 'मेरा टाइम ग्यारह बजे का है।'],
          ['N', 'और उनका भी। और उनका भी।'],
        ],
        {
          cut: 'SLIDE',
          props: ['BUBBLES'],
          shot: 'MEDIUM',
          direction: 'Pooja is polite. That makes it worse.',
        },
      ),
      act(
        'COUNTER',
        'meena:TIRED:BOOK',
        [['meena', 'डायरी में तो एक ही नाम लिखा है!']],
        { shot: 'CLOSE', direction: 'She turns the page twice.' },
      ),
      act(
        'PARLOUR',
        'meena:HAPPY:TALK',
        [
          [
            'meena',
            'अब ग्राहक ऑनलाइन समय चुनती है। सारी बुकिंग एक ही सूची में।',
          ],
        ],
        {
          cut: 'FADE',
          words: 'एक सूची। एक समय।',
          shot: 'MEDIUM',
          props: ['CALENDAR'],
          sound: 'DING',
          direction: 'Calm for the first time in the video.',
        },
      ),
      act(
        'PARLOUR',
        'pooja:HAPPY:TALK meena:PROUD:IDLE',
        [
          ['pooja', 'ग्यारह बजे?'],
          ['meena', 'सिर्फ़ आप।'],
        ],
        { hold: 0.8, shot: 'MEDIUM', direction: 'Two words, one smile.' },
      ),
    ],
    cta: CTA.demoHi,
    music: 'spark',
    cover: 'ग्यारह बजे तीन दुल्हनें',
    thumbnail: 'Meena, eyes wide, two phones',
    hashtags: ['#ब्यूटीपार्लर', '#ParlourLife', '#BridalMakeup', '#FastQue'],
    facts: [
      {
        claim:
          'Customers choose service and time online; all bookings are in one list',
        source: 'BOOKING',
      },
    ],
    caption:
      'एक ही समय पर दो ग्राहक, कभी आपके साथ हुआ है? सच बताइए।\n\nकाल्पनिक कहानी।',
    short: 'डायरी में एक नाम, दरवाज़े पर तीन दुल्हनें',
  }),
  make({
    title: 'App to bade salon ke liye hai',
    objective: 'Answer the most common objection of small shops with respect.',
    persona: 'LOW_DIGITAL',
    pillar: 'EDUCATION',
    format: 'MYTH',
    framework: 'VALUE',
    awareness: 'SOLUTION',
    language: 'hinglish',
    need: 'SOFTWARE',
    emotion: 'BELONGING',
    series: 'salon-business-myths',
    episode: 1,
    hook: 'Ek kursi wali dukaan ko app chahiye?',
    altHooks: [
      'App bade salon ke liye hota hai. Sach?',
      'UPI bhi kabhi bade logon ki cheez thi.',
    ],
    scenes: [
      act(
        'STREET',
        'ramesh:NEUTRAL:TALK rohan:NEUTRAL:WAIT',
        [
          [
            'ramesh',
            'App to bade salon ke liye hota hai.',
            'ऐप तो बड़े सैलून के लिए होता है।',
          ],
        ],
        {
          words: 'Ek kursi wali dukaan ko app chahiye?',
          shot: 'WIDE',
          direction: 'In front of the shop, arms crossed on both sides.',
        },
      ),
      act(
        'STREET',
        'rohan:HAPPY:POINT',
        [
          [
            'rohan',
            'Papa, UPI ke time bhi yahi bola tha.',
            'पापा, यू पी आई के टाइम भी यही बोला था।',
          ],
        ],
        { shot: 'CLOSE', sound: 'POP', direction: 'Teasing, not winning.' },
      ),
      act(
        'COUNTER',
        'ramesh:SURPRISED:THINK',
        [
          [
            'ramesh',
            'Hmm. Ab to sabzi wala bhi scan karta hai.',
            'हम्म। अब तो सब्ज़ी वाला भी स्कैन करता है।',
          ],
        ],
        {
          props: ['QR'],
          shot: 'CLOSE',
          direction: 'He looks at the code on his own counter.',
        },
      ),
      card(
        'Chhoti dukaan, bade kaam',
        ['Line phone par', 'Booking ek list mein', 'Roz ka hisaab saaf'],
        [
          [
            'N',
            'Line, booking aur roz ka hisaab. Chhoti dukaan mein bhi yahi teen kaam hain.',
            'लाइन, बुकिंग और रोज़ का हिसाब। छोटी दुकान में भी यही तीन काम हैं।',
          ],
        ],
        { cut: 'SLIDE', sound: 'WHOOSH', hold: 1 },
      ),
      act(
        'SHOP',
        'chacha:HAPPY:SIT ramesh:PROUD:CUT',
        [
          [
            'ramesh',
            'Dukaan chhoti hai. Kaam chhota nahi.',
            'दुकान छोटी है। काम छोटा नहीं।',
          ],
        ],
        {
          cut: 'FADE',
          words: 'Kaam chhota nahi.',
          sound: 'SNIP',
          hold: 0.8,
          direction: 'Pride, not irony.',
        },
      ),
    ],
    cta: CTA.chat,
    music: 'sunrise',
    cover: 'App sirf bade salon ke liye?',
    thumbnail: 'Ramesh and Rohan in front of the shop',
    hashtags: ['#SalonMyths', '#ChhotiDukaan', '#BarberShop', '#FastQue'],
    facts: [
      {
        claim: 'Booking, Live Queue and reports are in one place',
        source: 'SOFTWARE',
      },
      { claim: 'Daily revenue report', source: 'BILLING' },
    ],
    caption:
      'Yeh baat aapne bhi kabhi boli hai? "App bade logon ke liye hota hai."\n\nSalon Business Myths, episode 1. Kalpanik kahani.',
    short: 'Ek kursi wali dukaan ko app chahiye?',
  }),
  make({
    title: 'Three salons, one cup of tea',
    objective:
      'Owners with branches see that they can look at a shop without driving there.',
    persona: 'MULTI_BRANCH',
    pillar: 'ASPIRATION',
    format: 'BEFORE_AFTER',
    framework: 'JTBD',
    awareness: 'PROBLEM',
    language: 'en',
    need: 'REMOTE',
    emotion: 'CALM',
    series: 'salon-ki-kahani',
    episode: 1,
    hook: 'She owned three salons and saw only the traffic between them.',
    altHooks: [
      'Three salons. Zero cups of hot tea.',
      'Her office was the back seat of a car.',
    ],
    scenes: [
      act(
        'STREET',
        'kavya:TIRED:PHONE',
        [
          [
            'N',
            'She owned three salons, and saw only the traffic between them.',
          ],
        ],
        {
          words: 'Three salons. No time.',
          shot: 'WIDE',
          move: 'PAN_RIGHT',
          time: 'EVENING',
          sound: 'RING',
          direction: 'Kavya on the street between two shops.',
        },
      ),
      act(
        'COUNTER',
        'kavya:WORRIED:BOOK',
        [['kavya', 'How was today? How many came? Who was free?']],
        {
          shot: 'CLOSE',
          props: ['CALLS'],
          direction:
            'The three questions she asks in every shop, every evening.',
        },
      ),
      act(
        'OFFICE',
        'kavya:NEUTRAL:THINK',
        [['kavya', 'I did not need to be everywhere. I needed to see.']],
        {
          cut: 'FADE',
          shot: 'CLOSE',
          move: 'PUSH',
          direction: 'The turning point. Leave a breath after "everywhere".',
          hold: 0.7,
        },
      ),
      screen(
        'screen-owner-home',
        'Bookings, queue and revenue',
        [
          [
            'N',
            "Now she opens one screen: bookings, the queue and the day's revenue.",
          ],
        ],
        { cut: 'SLIDE', hold: 0.9 },
      ),
      act(
        'HOME',
        'kavya:HAPPY:TALK',
        [['kavya', 'Same three salons. And the tea is still hot.']],
        {
          time: 'EVENING',
          cut: 'FADE',
          words: 'And the tea is still hot.',
          hold: 1,
          shot: 'MEDIUM',
        },
      ),
    ],
    cta: CTA.demoEn,
    music: 'skyline',
    cover: 'Three salons. One cup of tea.',
    thumbnail: 'Kavya at home, calm',
    hashtags: ['#SalonOwner', '#WomenInBusiness', '#SalonChain', '#FastQue'],
    facts: [
      {
        claim: 'The owner sees bookings, queue and revenue on the phone',
        source: 'REMOTE',
      },
      { claim: 'Several salons in one account', source: 'BRANCHES' },
    ],
    caption:
      'If you run more than one salon, how many hours a week do you spend between them?\n\nA fictional story about a very real Tuesday.',
    short: 'Three salons, one cup of hot tea',
  }),
  make({
    title: 'Pehla din',
    objective: 'New owners feel seen on their most frightening day.',
    persona: 'NEW_OWNER',
    pillar: 'ASPIRATION',
    format: 'SHORT_STORY',
    framework: 'STORY',
    awareness: 'PROBLEM',
    language: 'hinglish',
    need: 'NEW_SALON',
    emotion: 'HOPE',
    series: 'salon-ki-kahani',
    episode: 2,
    hook: 'Aath saal doosron ki dukaan. Aaj apni.',
    altHooks: ['Shutter uthaya. Koi nahi tha.', 'Pehla customer kaun hoga?'],
    scenes: [
      act(
        'STREET',
        'imran:PROUD:IDLE',
        [
          [
            'imran',
            'Aath saal doosron ki dukaan mein kaam kiya. Aaj apni kholi.',
            'आठ साल दूसरों की दुकान में काम किया। आज अपनी खोली।',
          ],
        ],
        {
          words: 'Aath saal baad, apni dukaan',
          shot: 'WIDE',
          direction: 'Early morning, new sign, clean apron.',
        },
      ),
      act(
        'SHOP',
        'imran:WORRIED:WAIT',
        [
          ['N', 'Das baje. Koi nahi.', 'दस बजे। कोई नहीं।'],
          ['N', 'Barah baje. Koi nahi.', 'बारह बजे। कोई नहीं।'],
        ],
        {
          props: ['CLOCK'],
          sound: 'TICK',
          move: 'PULL',
          shot: 'MEDIUM',
          cut: 'FADE',
          direction: 'The camera moves away from him.',
        },
      ),
      act(
        'SHOP',
        'imran:NEUTRAL:PHONE',
        [
          [
            'imran',
            'Phir maine apna page banaya. Services, time, aur dukaan ka QR.',
            'फिर मैंने अपना पेज बनाया। सर्विस, टाइम, और दुकान का क्यू आर।',
          ],
        ],
        {
          words: 'Apna page. Pehle din se.',
          cut: 'SLIDE',
          props: ['QR'],
          shot: 'WIDE',
        },
      ),
      act(
        'SHOP',
        'pooja:HAPPY:ENTER imran:SURPRISED:IDLE',
        [
          [
            'pooja',
            'Aapka page dekha tha. Bhai ke baal katne hain, abhi ho jaayega?',
            'आपका पेज देखा था। भाई के बाल कटने हैं, अभी हो जाएगा?',
          ],
        ],
        {
          sound: 'DING',
          shot: 'MEDIUM',
          direction: 'She is the first person through the door.',
        },
      ),
      act(
        'SHOP',
        'imran:HAPPY:TALK',
        [
          [
            'imran',
            'Aaiye. Aap pehle customer hain.',
            'आइए। आप पहले कस्टमर हैं।',
          ],
        ],
        {
          shot: 'CLOSE',
          hold: 1,
          words: 'Pehla customer.',
          direction: 'His voice nearly breaks. Do not overplay it.',
        },
      ),
    ],
    cta: CTA.chat,
    music: 'sunrise',
    cover: 'Pehla din. Pehla customer.',
    thumbnail: 'Imran in front of his new shop',
    hashtags: ['#SalonKiKahani', '#NewBusiness', '#ApniDukaan', '#FastQue'],
    facts: [
      {
        claim: 'A new salon gets its own page, online booking and QR',
        source: 'NEW_SALON',
      },
    ],
    caption:
      'Aapko apna pehla customer yaad hai? Unka naam comment mein likhiye.\n\nSalon Ki Kahani, episode 2. Kalpanik kahani.',
    short: 'Aath saal baad apni dukaan | Salon Ki Kahani',
  }),
  make({
    title: 'त्योहार से एक दिन पहले',
    objective:
      'Owners plan the festival rush before it starts; useful in any festival week.',
    persona: 'FAMILY_SALON',
    pillar: 'SEASONAL',
    format: 'FESTIVAL',
    framework: 'JOURNEY',
    awareness: 'PROBLEM',
    language: 'hi',
    need: 'WAITING',
    emotion: 'BELONGING',
    series: null,
    episode: null,
    hook: 'त्योहार सबका है। दुकानदार का भी।',
    altHooks: [
      'त्योहार से एक दिन पहले, रात के दस बजे।',
      'सबके बाल कट गए। अपने घर कौन पहुँचा?',
    ],
    scenes: [
      act(
        'STREET',
        'ramesh:TIRED:IDLE',
        [['N', 'त्योहार से एक दिन पहले। रात के नौ बजे।']],
        {
          words: 'त्योहार दुकानदार का भी है',
          time: 'NIGHT',
          props: ['DIYAS'],
          shot: 'WIDE',
          direction: 'Lights everywhere, the shop is still open.',
        },
      ),
      act(
        'SHOP',
        'ramesh:WORRIED:TALK',
        [['ramesh', 'अभी चार लोग बाक़ी हैं। बच्चे घर पर राह देख रहे हैं।']],
        {
          props: ['QUEUE'],
          shot: 'WIDE',
          time: 'NIGHT',
          direction: 'He is not complaining, only counting.',
        },
      ),
      card(
        'त्योहार की तैयारी',
        ['आख़िरी समय पहले तय करें', 'काम का समय बता दें', 'लाइन फ़ोन पर रखें'],
        [
          ['N', 'पहले से बता दीजिए कि आख़िरी ग्राहक कितने बजे।'],
          ['N', 'और लाइन फ़ोन पर रखिए, ताकि सबको अपनी बारी दिखे।'],
        ],
        { cut: 'SLIDE', sound: 'POP', hold: 0.8 },
      ),
      act(
        'HOME',
        'ramesh:HAPPY:CHEER rohan:HAPPY:CHEER',
        [['rohan', 'पापा! आज आप सबसे पहले आ गए!']],
        {
          time: 'EVENING',
          props: ['DIYAS'],
          cut: 'FADE',
          shot: 'MEDIUM',
          hold: 1,
          direction: 'Next festival. The family photo has everyone in it.',
        },
      ),
    ],
    cta: CTA.chatHi,
    music: 'velvet',
    cover: 'त्योहार दुकानदार का भी है',
    thumbnail: 'Ramesh between festival lights',
    hashtags: ['#त्योहार', '#SalonOwner', '#BarberLife', '#FastQue'],
    facts: [
      {
        claim: 'The line is on the phone and everybody sees their turn',
        source: 'WAITING',
      },
    ],
    caption:
      'उस दुकानदार को टैग करें जो हर त्योहार पर सबसे आख़िर में घर पहुँचता है।\n\nकाल्पनिक कहानी।',
    short: 'त्योहार दुकानदार का भी है',
  }),
  make({
    title: 'Register kahan hai?',
    objective:
      'Owners who write everything by hand feel the risk of one book, with a smile.',
    persona: 'FAMILY_SALON',
    pillar: 'OWNER_STORY',
    format: 'SUSPENSE',
    framework: 'PAS',
    awareness: 'PROBLEM',
    language: 'hinglish',
    need: 'BILLING',
    emotion: 'SURPRISE',
    series: 'papa-ka-salon',
    episode: 2,
    hook: 'Poore saal ka hisaab. Aur register gayab.',
    altHooks: [
      'Raat ke gyarah baje register gayab hai.',
      'Chor nahi aaya tha. Phir register kahan gaya?',
    ],
    scenes: [
      act(
        'COUNTER',
        'ramesh:SURPRISED:IDLE',
        [['ramesh', 'Rohan! Register kahan hai?', 'रोहन! रजिस्टर कहाँ है?']],
        {
          words: 'Poore saal ka hisaab. Gayab.',
          time: 'NIGHT',
          shot: 'CLOSE',
          move: 'PUSH',
          sound: 'TICK',
          direction: 'Dark shop, one lamp. Play it like a crime film.',
        },
      ),
      act(
        'SHOP',
        'rohan:WORRIED:THINK ramesh:WORRIED:POINT',
        [
          ['rohan', 'Yahin tha. Kal shaam tak.', 'यहीं था। कल शाम तक।'],
          [
            'ramesh',
            'Salon ka poore saal ka hisaab hai usmein!',
            'सैलून का पूरे साल का हिसाब है उसमें!',
          ],
        ],
        { time: 'NIGHT', shot: 'MEDIUM', move: 'HANDHELD' },
      ),
      act(
        'SHOP',
        'chacha:HAPPY:BOOK',
        [
          [
            'chacha',
            'Achhi kitaab hai. Thodi boring hai.',
            'अच्छी किताब है। थोड़ी बोरिंग है।',
          ],
        ],
        {
          cut: 'SLIDE',
          sound: 'POP',
          shot: 'CLOSE',
          move: 'STILL',
          direction:
            'Sharma Chacha has been reading it while waiting. Beat before the line.',
        },
      ),
      act(
        'SHOP',
        'ramesh:TIRED:TALK rohan:HAPPY:PHONE',
        [
          [
            'rohan',
            'Papa, invoice aur roz ki report phone mein. Chacha ke haath nahi lagegi.',
            'पापा, इनवॉइस और रोज़ की रिपोर्ट फ़ोन में। चाचा के हाथ नहीं लगेगी।',
          ],
        ],
        { words: 'Hisaab phone mein', shot: 'MEDIUM', cut: 'FADE' },
      ),
      act(
        'SHOP',
        'chacha:SURPRISED:WAIT ramesh:HAPPY:IDLE',
        [['chacha', 'To ab main kya padhunga?', 'तो अब मैं क्या पढ़ूँगा?']],
        {
          hold: 0.9,
          sound: 'DING',
          shot: 'MEDIUM',
          direction: 'Honestly disappointed.',
        },
      ),
    ],
    cta: CTA.chat,
    music: 'pulse',
    cover: 'Register gayab!',
    thumbnail: 'Ramesh under one lamp',
    hashtags: ['#PapaKaSalon', '#SalonOwner', '#Hisaab', '#FastQue'],
    facts: [
      {
        claim: 'Invoices and a daily revenue report replace the register',
        source: 'BILLING',
      },
    ],
    caption:
      'Aapka hisaab aaj bhi ek hi register mein hai? Woh register abhi kahan hai, dekh lijiye.\n\nPapa Ka Salon, episode 2. Kalpanik kahani.',
    short: 'Register gayab! | Papa Ka Salon, episode 2',
  }),
];
