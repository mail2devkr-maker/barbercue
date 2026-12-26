import { leadPhone } from '@barbercue/shared';
import { clip, webUrl } from '../li-support';
import { robotsAllows, safeFetch, type SafePage } from '../safe-fetch';
import type { FetchMeter } from './source-types';

export interface WebsiteFacts {
  phones: string[];
  email: string | null;
  socials: string[];
  /** Booking or salon software the site links to or loads, by name. */
  software: string | null;
  onlineBooking: boolean;
  ownerName: string | null;
  ownerDesignation: string | null;
  pages: string[];
}

const SOFTWARE: Array<[string, RegExp]> = [
  ['Fresha', /\b(?:www\.)?(?:fresha|shedul)\.com/i],
  ['Booksy', /\bbooksy\.com/i],
  ['Zenoti', /\bzenoti\.com/i],
  ['Zoca', /\bzoca\.(?:com|ai)/i],
  ['Invoay', /\binvoay\.com/i],
  ['DINGG', /\bdingg\.app/i],
  ['MioSalon', /\bmiosalon\.com/i],
  ['Salonist', /\bsalonist\.io/i],
  ['Respark', /\brespark\.in/i],
  ['Vagaro', /\bvagaro\.com/i],
  ['Square', /\bsquareup\.com|\bsquare\.site/i],
  ['Calendly', /\bcalendly\.com/i],
];
const NAME = "([A-Z][a-z]+(?:\\s+[A-Z][a-z'.]+){1,3})";
const TITLE =
  '(Founder(?:\\s*(?:&|and)\\s*(?:CEO|Owner|Creative Director|Director))?|Co-?Founder|Owner|Proprietor|Managing Director|Creative Director)';
const OWNER_AFTER = new RegExp(
  `\\b${NAME}\\s*[,|(–-]\\s*(?:the\\s+)?${TITLE}\\b`,
);
const OWNER_BEFORE = new RegExp(
  `\\b${TITLE}\\s*[:|–-]\\s*(?:Mr\\.?|Mrs\\.?|Ms\\.?)?\\s*${NAME}\\b`,
);
const NOT_NAME =
  /\b(Salon|Spa|Beauty|Hair|Studio|Our|The|Contact|About|Book|Home|Service|Services|India|Noida|Delhi|Academy|Team|Meet|Welcome|Read|More|Best)\b/;

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#0?39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
/** Visible text, read in one pass: a hostile page must not be able to make this slow. */
export function textOf(html: string): string {
  const lower = html.toLowerCase();
  const out: string[] = [];
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    if (open < 0) break;
    out.push(html.slice(at, open));
    const close = html.indexOf('>', open);
    if (close < 0) return finish(out);
    const tag =
      /^<\/?([a-z][a-z0-9]{0,10})/.exec(lower.slice(open, open + 14))?.[1] ??
      '';
    out.push(/^(br|p|div|h\d|li|span|td)$/.test(tag) ? ' | ' : ' ');
    at = close + 1;
    if (
      ['script', 'style', 'noscript', 'svg'].includes(tag) &&
      lower[open + 1] !== '/'
    ) {
      const end = lower.indexOf(`</${tag}`, at);
      if (end < 0) return finish(out);
      at = end;
    }
  }
  out.push(html.slice(at));
  return finish(out);
}
const finish = (parts: string[]) => decode(parts.join('')).replace(/\s+/g, ' ');

/** Reads plain facts out of a page. The page is data: nothing in it is ever run or obeyed. */
export function readWebsite(html: string): Omit<WebsiteFacts, 'pages'> {
  const links = [
    ...html.matchAll(
      /\b(?:href|src|action|data-url)\s*=\s*["']([^"']{4,500})["']/gi,
    ),
  ].map((m) => decode(m[1]).trim());
  const phones = links
    .filter((l) => /^tel:/i.test(l))
    .map((l) => leadPhone(l.slice(4)))
    .filter((p): p is string => !!p);
  const mail =
    links
      .find((l) => /^mailto:/i.test(l))
      ?.slice(7)
      .split('?')[0]
      .trim()
      .toLowerCase() ?? null;
  const socials = links
    .filter(
      (l) =>
        /^https?:\/\/(?:www\.)?(?:instagram|facebook|youtube|linkedin)\.com\/[^?#]{2,}/i.test(
          l,
        ) && !/\/(sharer|share|plugins|tr|embed|intent|p|reel)\b/i.test(l),
    )
    .map((l) => webUrl(l.split(/[?#]/)[0]))
    .filter((l): l is string => !!l);
  const software =
    SOFTWARE.find(([, re]) => links.some((l) => re.test(l)))?.[0] ?? null;
  const text = textOf(html);
  const booking =
    !!software ||
    links.some(
      (l) =>
        /\b(book-?(?:now|online|appointment|an-appointment)|appointments?|reservation)\b/i.test(
          l,
        ) && !/^(mailto|tel):|wa\.me|whatsapp/i.test(l),
    );
  let ownerName: string | null = null;
  let ownerDesignation: string | null = null;
  const after = OWNER_AFTER.exec(text);
  const before = OWNER_BEFORE.exec(text);
  if (after && !NOT_NAME.test(after[1]))
    [ownerName, ownerDesignation] = [after[1], after[2]];
  else if (before && !NOT_NAME.test(before[2]))
    [ownerName, ownerDesignation] = [before[2], before[1]];
  return {
    phones: [...new Set(phones)].slice(0, 3),
    email:
      mail && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(mail)
        ? mail.slice(0, 254)
        : null,
    socials: [...new Set(socials)].slice(0, 5),
    software,
    onlineBooking: booking,
    ownerName: clip(ownerName, 120),
    ownerDesignation: clip(ownerDesignation, 80),
  };
}

/** The salon's home page and, when it has one, its about or contact page. */
export class WebsiteSource {
  constructor(
    private readonly get: (url: string) => Promise<SafePage> = (u) =>
      safeFetch(u),
  ) {}

  async read(
    website: string,
    meter: FetchMeter,
  ): Promise<WebsiteFacts | 'BLOCKED' | null> {
    const root = new URL(website);
    const page = async (url: string) => {
      meter.requests += 1;
      const p = await this.get(url);
      meter.bytes += p.bytes;
      return p;
    };
    let robots = '';
    try {
      const r = await page(new URL('/robots.txt', root).toString());
      if (r.status === 200) robots = r.body;
      // A server that errors on robots.txt gets the benefit of the doubt: we stay away.
      else if (r.status >= 500) return 'BLOCKED';
    } catch {
      return null;
    }
    if (!robotsAllows(robots, root.pathname || '/')) return 'BLOCKED';
    const home = await page(root.toString());
    if (home.status !== 200 || !home.body) return null;
    const facts: WebsiteFacts = {
      ...readWebsite(home.body),
      pages: [home.url],
    };
    const next = [
      ...home.body.matchAll(/href\s*=\s*["']([^"'#\s]{2,200})["']/gi),
    ]
      .map((m) => {
        try {
          return new URL(decode(m[1]), home.url);
        } catch {
          return null;
        }
      })
      .find(
        (u) =>
          u &&
          u.origin === new URL(home.url).origin &&
          /\/(about|our-story|team|contact)/i.test(u.pathname) &&
          robotsAllows(robots, u.pathname),
      );
    if (next && (!facts.ownerName || !facts.email)) {
      try {
        const p = await page(next.toString());
        if (p.status === 200) {
          const more = readWebsite(p.body);
          facts.pages.push(p.url);
          facts.ownerName ??= more.ownerName;
          facts.ownerDesignation ??= more.ownerDesignation;
          facts.email ??= more.email;
          facts.software ??= more.software;
          facts.onlineBooking ||= more.onlineBooking;
          facts.phones = [...new Set([...facts.phones, ...more.phones])].slice(
            0,
            3,
          );
          facts.socials = [
            ...new Set([...facts.socials, ...more.socials]),
          ].slice(0, 5);
        }
      } catch {
        // The home page alone is still useful.
      }
    }
    return facts;
  }
}
