import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { homeHindi } from '@barbercue/shared';
import { HomeCoreService } from './home-core.service';

const HINDI = /[\u0900-\u097f]/;

function setup(findUnique: () => Promise<unknown>) {
  const deliverToUser = jest.fn().mockResolvedValue({});
  const core = new HomeCoreService(
    { user: { findUnique: jest.fn(findUnique) } } as never,
    { deliverToUser } as never,
  );
  const send = async (link = '/home-services/tracking/FQH-1') => {
    await core.notify(
      'u1',
      'home.booking.update',
      'b1:confirmed',
      'Home booking confirmed',
      'Ravi will serve you.',
      link,
      { code: 'FQH-1' },
    );
    return deliverToUser.mock.calls[0][0];
  };
  return send;
}

describe('FastQue Home notifications', () => {
  it('are in Hindi for an account that uses Hindi, in the list and on the phone', async () => {
    const sent = await setup(() =>
      Promise.resolve({ preferredLanguage: 'HI' }),
    )();
    const words = {
      title: 'घर की बुकिंग पक्की हुई',
      body: 'Ravi आपको सेवा देंगे।',
    };
    expect(sent.push).toMatchObject(words);
    expect(sent.inAppPayload).toEqual({ ...words, code: 'FQH-1' });
    expect(sent.dedupeKey).toBe('home.booking.update:b1:confirmed:u1');
  });

  it('are in Roman letters for a Hinglish account', async () => {
    const sent = await setup(() =>
      Promise.resolve({ preferredLanguage: 'HINGLISH' }),
    )();
    const words = {
      title: 'Ghar ki booking pakki hui',
      body: 'Ravi aapko service denge.',
    };
    expect(sent.push).toMatchObject(words);
    expect(sent.inAppPayload).toEqual({ ...words, code: 'FQH-1' });
  });

  it.each([
    ['an English account', () => Promise.resolve({ preferredLanguage: 'EN' })],
    ['a failed language lookup', () => Promise.reject(new Error('down'))],
  ])('stay in English for %s', async (_name, find) => {
    const sent = await setup(find)();
    expect(sent.push).toMatchObject({
      title: 'Home booking confirmed',
      body: 'Ravi will serve you.',
    });
  });

  it('stay in English for staff admin pages', async () => {
    const sent = await setup(() =>
      Promise.resolve({ preferredLanguage: 'HI' }),
    )('/dashboard/admin/home?tab=incidents');
    expect(sent.push.title).toBe('Home booking confirmed');
  });

  it('all have a Hindi wording', () => {
    const missing: string[] = [];
    let found = 0;
    for (const file of readdirSync(__dirname).filter((f) =>
      f.endsWith('.service.ts'),
    )) {
      const code = readFileSync(join(__dirname, file), 'utf8');
      const calls =
        /(?:core\.notify|notifyCustomer|notifyProfessional)\(|notice: \[/g;
      while (calls.exec(code)) {
        const start = calls.lastIndex;
        let depth = 1;
        let quote = '';
        let end = start;
        for (; depth && end < code.length; end++) {
          const c = code[end];
          if (quote) {
            if (c === '\\') end++;
            else if (c === quote) quote = '';
          } else if (c === "'" || c === '`') quote = c;
          else if ('([{'.includes(c)) depth++;
          else if (')]}'.includes(c)) depth--;
        }
        const call = code.slice(start, end);
        if (call.includes('/dashboard/admin')) continue;
        for (const m of call.matchAll(
          /'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g,
        )) {
          const text = (m[1] ?? m[2]).replace(
            /\$\{(?:[^{}]|\{[^{}]*\})*\}/g,
            'X1',
          );
          if (!/^[A-Z].* /.test(text)) continue;
          found++;
          const hindi = homeHindi(text);
          // Only the names and numbers may stay as they are.
          if (
            !HINDI.test(hindi) ||
            /[A-Za-z]{2,}/.test(hindi.replace(/FastQue/g, ''))
          )
            missing.push(`${file}: ${text} => ${hindi}`);
        }
      }
    }
    expect(missing).toEqual([]);
    expect(found).toBeGreaterThan(60);
  });
});
