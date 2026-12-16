import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// Every website page with an "Ask on WhatsApp" button, and the app screen that has its twin.
// Adding a button on the website fails this test until the app gets one too.
const APP_TWIN: Record<string, string | null> = {
  'app/(customer)/book/[salonSlug]/page.tsx': 'screens/SalonProfileScreen.tsx',
  'app/(public)/[countryCode]/[citySlug]/[salonSlug]/page.tsx': 'screens/SalonProfileScreen.tsx',
  'app/(public)/contact-us/page.tsx': 'screens/AccountScreen.tsx',
  'app/(public)/faq/page.tsx': 'screens/AccountScreen.tsx',
  'app/(public)/list-your-salon/page.tsx': 'screens/RegisterShopScreen.tsx',
  // FastQue Work has no app screens.
  'app/(work)/work/page.tsx': null,
  'app/(work)/work/jobs/[jobId]/page.tsx': null,
};

const web = join(__dirname, '../../../web');
const mobile = join(__dirname, '../..');

function pages(dir: string, prefix: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : pages(full, `${prefix}${name}/`);
    return name.endsWith('.tsx') && /<Ask(FastQue)?OnWhatsApp/.test(readFileSync(full, 'utf8')) ? [`${prefix}${name}`] : [];
  });
}

describe('Ask on WhatsApp: website and app parity', () => {
  it('lists every website page that has the button', () => {
    expect(pages(join(web, 'app'), 'app/').sort()).toEqual(Object.keys(APP_TWIN).sort());
  });

  it.each(Object.entries(APP_TWIN).filter(([, screen]) => screen !== null))('%s has its app twin', (_page, screen) => {
    expect(readFileSync(join(mobile, screen as string), 'utf8')).toMatch(/<Ask(FastQue)?OnWhatsApp/);
  });
});
