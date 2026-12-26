import type {
  AiStudioCaptionDto,
  AiStudioCaptionInput,
  AiStudioIdeaDto,
  AiStudioLanguage,
} from '@barbercue/shared';
import { seeded } from './engine/timeline';

/** Only true facts about the shop go in; a caption never invents a price, a discount or a review. */
export interface CaptionFacts {
  salonName: string;
  city: string;
  area: string | null;
  serviceName: string | null;
  /** The owner's own words from the project, or one of the shop's live offers. */
  offer: string | null;
  phone: string | null;
  bookingUrl: string | null;
}
type Lines = Record<
  AiStudioCaptionInput['goal'],
  { hooks: string[]; bodies: string[]; titles: string[] }
>;

const COPY: Record<
  AiStudioLanguage,
  Lines & { cta: string[]; offer: string; call: string; work: string }
> = {
  en: {
    SHOWCASE: {
      hooks: [
        'Fresh from the chair ✂️',
        'A little look at our work ✨',
        'Today at {salon} 💈',
      ],
      bodies: [
        '{service}, done with care at {salon}, {place}.',
        'Our team loves days like this. {service} at {salon}, {place}.',
      ],
      titles: ['Fresh from the chair', '{service}'],
    },
    TRANSFORMATION: {
      hooks: [
        'Before ➡️ After',
        'Watch till the end 👀',
        'Same person, new look ✨',
      ],
      bodies: [
        '{service} by our team at {salon}, {place}.',
        'What a change! {service} at {salon}, {place}.',
      ],
      titles: ['Before and after', 'Wait for the after'],
    },
    OFFER: {
      hooks: ['Good news for you 🎉', 'Something special at {salon} 💥'],
      bodies: [
        '{offer} Visit us at {salon}, {place}.',
        '{offer} See you at {salon}, {place}.',
      ],
      titles: ['Special at {salon}', 'Good news'],
    },
    FESTIVAL: {
      hooks: ['Festival ready? ✨', 'Celebrations are coming 🎊'],
      bodies: [
        'Get ready with {service} at {salon}, {place}. Book early, as festival days fill up fast.',
        'Your festival look starts at {salon}, {place}.',
      ],
      titles: ['Festival ready', 'Celebrate in style'],
    },
    INTRODUCE: {
      hooks: ['Nice to meet you 👋', 'Welcome to {salon} 💈'],
      bodies: [
        'We are {salon} in {place}. Come and say hello.',
        'This is our place, and we would love to see you here. {salon}, {place}.',
      ],
      titles: ['Welcome to {salon}', 'Step inside'],
    },
    cta: ['📲 Book your slot on FastQue', '📲 Skip the wait, book on FastQue'],
    offer: '',
    call: '📞 Call us: {phone}',
    work: 'Our work',
  },
  hi: {
    SHOWCASE: {
      hooks: [
        'अभी-अभी तैयार ✂️',
        'हमारे काम की एक झलक ✨',
        'आज {salon} में 💈',
      ],
      bodies: [
        '{salon}, {place} में {service}, पूरे ध्यान से।',
        '{service}, हमारी टीम की ओर से। {salon}, {place}।',
      ],
      titles: ['हमारा काम देखिए', '{service}'],
    },
    TRANSFORMATION: {
      hooks: ['पहले ➡️ बाद में', 'आखिर तक देखिए 👀', 'वही इंसान, नया लुक ✨'],
      bodies: [
        '{salon}, {place} में हमारी टीम का काम: {service}।',
        'कितना बदल गया लुक! {service}, {salon}, {place}।',
      ],
      titles: ['पहले और बाद में', 'बाद का लुक देखिए'],
    },
    OFFER: {
      hooks: ['आपके लिए खुशखबरी 🎉', '{salon} में कुछ खास 💥'],
      bodies: ['{offer} आइए {salon}, {place}।'],
      titles: ['{salon} में खास', 'खुशखबरी'],
    },
    FESTIVAL: {
      hooks: ['त्योहार की तैयारी हो गई? ✨', 'जश्न का समय आ रहा है 🎊'],
      bodies: [
        '{salon}, {place} में {service} के साथ तैयार हो जाइए। पहले से बुक करें, त्योहार पर भीड़ रहती है।',
      ],
      titles: ['त्योहार की तैयारी', 'जश्न का लुक'],
    },
    INTRODUCE: {
      hooks: ['आपसे मिलकर अच्छा लगा 👋', '{salon} में स्वागत है 💈'],
      bodies: ['हम हैं {salon}, {place}। कभी मिलने आइए।'],
      titles: ['{salon} में स्वागत है', 'अंदर आइए'],
    },
    cta: [
      '📲 FastQue पर अपना समय बुक करें',
      '📲 इंतज़ार छोड़िए, FastQue पर बुक कीजिए',
    ],
    offer: '',
    call: '📞 फ़ोन करें: {phone}',
    work: 'हमारा काम',
  },
  hinglish: {
    SHOWCASE: {
      hooks: [
        'Fresh from the chair ✂️',
        'Hamare kaam ki ek jhalak ✨',
        'Aaj {salon} mein 💈',
      ],
      bodies: [
        '{service}, poore dhyaan se. {salon}, {place}.',
        'Hamari team ka kaam: {service}. {salon}, {place}.',
      ],
      titles: ['Fresh from the chair', '{service}'],
    },
    TRANSFORMATION: {
      hooks: [
        'Before ➡️ After',
        'End tak dekhna 👀',
        'Wahi insaan, naya look ✨',
      ],
      bodies: [
        '{service} by our team. {salon}, {place}.',
        'Kya change hai! {service} at {salon}, {place}.',
      ],
      titles: ['Before aur after', 'After look dekho'],
    },
    OFFER: {
      hooks: ['Aapke liye good news 🎉', '{salon} mein kuch special 💥'],
      bodies: ['{offer} Aaiye {salon}, {place}.'],
      titles: ['{salon} mein special', 'Good news'],
    },
    FESTIVAL: {
      hooks: ['Festival ke liye ready? ✨', 'Celebration ka time 🎊'],
      bodies: [
        '{salon}, {place} mein {service} ke saath ready ho jao. Pehle se book karo, festival par rush rehta hai.',
      ],
      titles: ['Festival ready', 'Celebration look'],
    },
    INTRODUCE: {
      hooks: ['Aapse milkar accha laga 👋', 'Welcome to {salon} 💈'],
      bodies: ['Hum hain {salon}, {place}. Kabhi milne aaiye.'],
      titles: ['Welcome to {salon}', 'Andar aaiye'],
    },
    cta: [
      '📲 FastQue par apna slot book karo',
      '📲 Wait chhodo, FastQue par book karo',
    ],
    offer: '',
    call: '📞 Call karein: {phone}',
    work: 'Hamara kaam',
  },
};
const TAGS: Record<AiStudioCaptionInput['goal'], string[]> = {
  SHOWCASE: ['salonlife', 'hairstyle', 'freshlook', 'salonwork', 'grooming'],
  TRANSFORMATION: [
    'beforeandafter',
    'transformation',
    'makeover',
    'hairtransformation',
    'newlook',
  ],
  OFFER: ['salonoffer', 'salondeals', 'selfcare', 'salonvisit'],
  FESTIVAL: ['festivalready', 'festivelook', 'festiveseason', 'salonready'],
  INTRODUCE: ['salonlove', 'localbusiness', 'visitus', 'supportlocal'],
};
const tag = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');

export function writeCaption(
  input: AiStudioCaptionInput,
  facts: CaptionFacts,
): AiStudioCaptionDto {
  const copy = COPY[input.language];
  // Without a real offer there is nothing to announce, so the caption shows the work instead.
  const goal = input.goal === 'OFFER' && !facts.offer ? 'SHOWCASE' : input.goal;
  const random = seeded(input.variation * 7 + 3);
  const pick = (list: string[], shift: number) =>
    list[(input.variation + Math.floor(random() * 2) * shift) % list.length];
  const offer = facts.offer?.trim() ?? '';
  const fill = (s: string) =>
    s
      .replaceAll('{salon}', facts.salonName)
      .replaceAll(
        '{place}',
        facts.area && facts.area !== facts.city
          ? `${facts.area}, ${facts.city}`
          : facts.city,
      )
      .replaceAll('{service}', facts.serviceName ?? copy.work)
      .replaceAll(
        '{offer}',
        /[.!?।]$/.test(offer)
          ? offer
          : `${offer}${input.language === 'hi' ? '।' : '.'}`,
      )
      .replaceAll('{phone}', facts.phone ?? '');
  const words = copy[goal];
  const title = fill(pick(words.titles, 1));
  const hashtags = [
    ...new Set([
      ...(facts.serviceName ? [tag(facts.serviceName)] : []),
      ...TAGS[goal],
      `${tag(facts.city)}salon`,
      tag(facts.city),
      ...(facts.area ? [tag(facts.area)] : []),
      tag(facts.salonName),
      'fastque',
    ]),
  ]
    .filter((t) => t.length > 1 && t.length <= 40)
    .slice(0, 12)
    .map((t) => `#${t}`);
  const caption = [
    fill(pick(words.hooks, 1)),
    fill(pick(words.bodies, 1)),
    '',
    `${pick(copy.cta, 1)}${facts.bookingUrl ? `: ${facts.bookingUrl}` : ''}`,
    ...(facts.phone ? [fill(copy.call)] : []),
  ].join('\n');
  return { caption, hashtags, title, coverText: title.slice(0, 40) };
}

/** Days worth a post. Fixed dates come every year; moving festivals are listed by year. */
const FIXED: [string, string, string, string][] = [
  ['01-01', 'New Year', 'नया साल', 'festival'],
  ['01-26', 'Republic Day', 'गणतंत्र दिवस', 'thank-you'],
  ['02-14', "Valentine's Day", 'वैलेंटाइन डे', 'womens-haircut'],
  ['03-08', "Women's Day", 'महिला दिवस', 'thank-you'],
  ['08-15', 'Independence Day', 'स्वतंत्रता दिवस', 'thank-you'],
  ['12-25', 'Christmas', 'क्रिसमस', 'festival'],
];
const MOVING: [string, string, string][] = [
  ['2027-03-22', 'Holi', 'होली'],
  ['2027-08-17', 'Raksha Bandhan', 'रक्षा बंधन'],
  ['2027-10-29', 'Diwali', 'दिवाली'],
];

/** Ideas for the next six weeks: festivals, wedding season and each coming weekend. `today` is YYYY-MM-DD in India. */
export function contentIdeas(
  today: string,
  disabled: readonly string[] = [],
): AiStudioIdeaDto[] {
  const day = (n: number) =>
    new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const ideas: AiStudioIdeaDto[] = [];
  let weekends = 0;
  let weddings = false;
  for (let n = 0; n < 42; n++) {
    const date = day(n);
    const fixed = FIXED.find(([d]) => date.endsWith(d));
    const moving = MOVING.find(([d]) => d === date);
    if (fixed)
      ideas.push({
        id: `day-${date}`,
        date,
        title: fixed[1],
        titleHi: fixed[2],
        templateId: fixed[3],
      });
    if (moving)
      ideas.push({
        id: `day-${date}`,
        date,
        title: moving[1],
        titleHi: moving[2],
        templateId: 'festival',
      });
    if (new Date(`${date}T00:00:00Z`).getUTCDay() === 5 && weekends < 2) {
      weekends++;
      ideas.push({
        id: `weekend-${date}`,
        date,
        title: 'Weekend slots',
        titleHi: 'वीकेंड की बुकिंग',
        templateId: 'weekend',
      });
    }
    if (
      !weddings &&
      ['11', '12', '01', '02', '04', '05'].includes(date.slice(5, 7)) &&
      new Date(`${date}T00:00:00Z`).getUTCDay() === 3
    ) {
      weddings = true;
      ideas.push({
        id: `wedding-${date}`,
        date,
        title: 'Wedding season looks',
        titleHi: 'शादी के सीज़न के लुक',
        templateId: 'wedding-season',
      });
    }
  }
  return ideas.filter((i) => !disabled.includes(i.templateId));
}
