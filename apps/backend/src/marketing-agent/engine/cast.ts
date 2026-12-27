import {
  LEAD_NEEDS,
  type LeadNeed,
  type MktBrand,
  type MktCharacter,
  type MktPillar,
  type MktLanguage,
} from '@barbercue/shared';
import { PLAYBOOK_SEED } from '../../sales-agent/engine/playbook-seed';

/** The people of the stories. All are made up and drawn; none is modelled on a real person. */
export const CHARACTERS: MktCharacter[] = [
  {
    key: 'ramesh',
    name: 'Ramesh',
    role: 'Barber, father',
    description:
      'Runs a small shop for thirty years. Proud, dry humour, does not trust new things until he has tried them.',
    voice: 'dev',
    speed: 0.98,
    active: true,
    look: {
      skin: '#b67b52',
      hairColor: '#2a1d18',
      hair: 'GREY',
      beard: 'MOUSTACHE',
      outfit: 'APRON',
      color: '#5b7fa6',
      accent: '#7a3b2a',
      glasses: true,
    },
  },
  {
    key: 'rohan',
    name: 'Rohan',
    role: 'Son of Ramesh',
    description:
      'Twenty-four, came back from college. Impatient but kind, wants his father to go home on time.',
    voice: 'arjun',
    speed: 1.06,
    active: true,
    look: {
      skin: '#c98f65',
      hairColor: '#241914',
      hair: 'SIDE',
      beard: 'STUBBLE',
      outfit: 'TSHIRT',
      color: '#f2295c',
      accent: '#ffffff',
      glasses: false,
    },
  },
  {
    key: 'meena',
    name: 'Meena',
    role: 'Owner of a beauty parlour',
    description:
      'Warm, quick, does five things at once. Remembers every client, forgets lunch.',
    voice: 'meera',
    speed: 1.04,
    active: true,
    look: {
      skin: '#c08457',
      hairColor: '#1f1512',
      hair: 'BUN',
      beard: 'NONE',
      outfit: 'SAREE',
      color: '#7b2f63',
      accent: '#e0567a',
      glasses: false,
    },
  },
  {
    key: 'kavya',
    name: 'Kavya',
    role: 'Owner of three salons',
    description: 'Calm and exact. Used to drive between her branches all day.',
    voice: 'asha',
    speed: 1.02,
    active: true,
    look: {
      skin: '#d19a70',
      hairColor: '#2b1b16',
      hair: 'LONG',
      beard: 'NONE',
      outfit: 'BLAZER',
      color: '#2f4858',
      accent: '#f4c95d',
      glasses: false,
    },
  },
  {
    key: 'imran',
    name: 'Imran',
    role: 'Young barber who opens his own shop',
    description:
      "Worked eight years in other people's shops and saved every month.",
    voice: 'arjun',
    speed: 1,
    active: true,
    look: {
      skin: '#b9835a',
      hairColor: '#1c1411',
      hair: 'CURLY',
      beard: 'FULL',
      outfit: 'SHIRT',
      color: '#2c8c99',
      accent: '#f4c95d',
      glasses: false,
    },
  },
  {
    key: 'chacha',
    name: 'Sharma Chacha',
    role: 'Regular customer',
    description:
      'Comes every Sunday, knows everything, has always "just two minutes".',
    voice: 'dev',
    speed: 1.1,
    active: true,
    look: {
      skin: '#d2a07a',
      hairColor: '#5b4a42',
      hair: 'BALD',
      beard: 'MOUSTACHE',
      outfit: 'KURTA',
      color: '#e9dcc3',
      accent: '#c96a3f',
      glasses: false,
    },
  },
  {
    key: 'pooja',
    name: 'Pooja',
    role: 'Client and working woman',
    description: 'Plans her week to the minute.',
    voice: 'asha',
    speed: 1.08,
    active: true,
    look: {
      skin: '#cb9168',
      hairColor: '#33201a',
      hair: 'LONG',
      beard: 'NONE',
      outfit: 'KURTA',
      color: '#ff7a3d',
      accent: '#fff4e6',
      glasses: true,
    },
  },
];
export const NARRATOR = { voice: 'meera' as const, speed: 1.06 };

export interface SeriesSeed {
  key: string;
  name: string;
  premise: string;
  pillar: MktPillar;
  language: MktLanguage;
  characters: string[];
}
export const SERIES: SeriesSeed[] = [
  {
    key: 'papa-ka-salon',
    name: 'Papa Ka Salon',
    premise:
      'Ramesh and his son Rohan share one small shop and two opinions. Each episode one habit changes and one stays.',
    pillar: 'OWNER_STORY',
    language: 'hinglish',
    characters: ['ramesh', 'rohan', 'chacha'],
  },
  {
    key: 'salon-ki-kahani',
    name: 'Salon Ki Kahani',
    premise: 'One owner, one turning point, one minute.',
    pillar: 'ASPIRATION',
    language: 'hinglish',
    characters: ['imran', 'kavya', 'meena'],
  },
  {
    key: 'barber-business-school',
    name: 'Barber Business School',
    premise:
      'One lesson in business that an owner can use tomorrow without buying anything.',
    pillar: 'EDUCATION',
    language: 'hi',
    characters: ['imran', 'ramesh'],
  },
  {
    key: 'salon-owner-problems',
    name: 'Salon Owner Problems',
    premise: 'The small daily comedies every owner knows.',
    pillar: 'HUMOUR',
    language: 'hinglish',
    characters: ['ramesh', 'chacha', 'meena', 'pooja'],
  },
  {
    key: 'smart-vs-traditional',
    name: 'Smart Salon vs Traditional Salon',
    premise:
      'The same situation twice. Tradition is respected; only the waste of time loses.',
    pillar: 'PRODUCT',
    language: 'hinglish',
    characters: ['ramesh', 'imran'],
  },
  {
    key: 'thirty-seconds-growth',
    name: '30 Seconds Salon Growth',
    premise: 'One idea for more regular customers in half a minute.',
    pillar: 'EDUCATION',
    language: 'hinglish',
    characters: ['meena', 'imran'],
  },
  {
    key: 'fastque-in-action',
    name: 'FastQue in Action',
    premise:
      'One real feature, shown on the real screen, in one real situation.',
    pillar: 'PRODUCT',
    language: 'en',
    characters: ['kavya', 'imran'],
  },
  {
    key: 'salon-business-myths',
    name: 'Salon Business Myths',
    premise: 'One belief about the trade, taken seriously and then tested.',
    pillar: 'EDUCATION',
    language: 'hinglish',
    characters: ['ramesh', 'rohan', 'kavya'],
  },
  {
    key: 'aaj-ka-salon-tip',
    name: 'Aaj Ka Salon Tip',
    premise: 'One tip a day, as a picture or ten seconds.',
    pillar: 'EDUCATION',
    language: 'hi',
    characters: ['meena'],
  },
];

/** What may be said about FastQue: the sentences the sales agent's playbook already uses. */
export const BRAND_SEED: MktBrand = {
  tagline: 'Good looks. Less waiting.',
  site: 'https://fastque.com',
  whatsapp: null,
  accounts: {},
  voice: [
    'Speak to the owner as an equal: "aap", never from above.',
    'Respect the craft and the old way of working.',
    'Short, spoken sentences. No English business words where a Hindi one is normal.',
    'Never make a caste, religion, gender, body or accent the joke.',
    'FastQue may solve one thing per video. It is never the hero; the owner is.',
  ],
  facts: (Object.keys(PLAYBOOK_SEED.benefits) as LeadNeed[])
    .filter((n) => LEAD_NEEDS[n].available)
    .map((n) => ({ key: n, need: n, ...PLAYBOOK_SEED.benefits[n]! })),
  offers: [],
  competitors: [
    'Fresha',
    'Zylu',
    'Booksy',
    'Zenoti',
    'Salonist',
    'Urban Company',
    'Vagaro',
    'Miosalon',
    'Invoay',
    'Dingg',
    'Treatwell',
  ],
  publicPeople: [
    'Virat Kohli',
    'Shah Rukh Khan',
    'Salman Khan',
    'Narendra Modi',
    'Rahul Gandhi',
    'Jawed Habib',
    'Aalim Hakim',
    'MS Dhoni',
    'Ranveer Singh',
    'Deepika Padukone',
    'Amitabh Bachchan',
    'Akshay Kumar',
  ],
  pronunciations: [
    { word: 'FastQue', say: 'फ़ास्टक्यू' },
    { word: 'WhatsApp', say: 'व्हाट्सऐप' },
    { word: 'QR', say: 'क्यू आर' },
    { word: 'UPI', say: 'यू पी आई' },
    { word: 'SMS', say: 'एस एम एस' },
  ],
};
