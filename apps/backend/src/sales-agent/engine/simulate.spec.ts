import {
  SALES_DEFAULT_WEIGHTS,
  SALES_FACTOR_KEYS,
  certifySales,
  salesPlaybookSchema,
  scoreSales,
  type SalesEvidence,
} from '@barbercue/shared';
import { converse, newMemory, type TurnContext } from './converse';
import { playbookProblems, safeRewording, unsafeClaims } from './guard';
import { PLAYBOOK_SEED as pb } from './playbook-seed';
import { SHAPES } from './scenarios';
import { evaluate, simContext, simulateOne } from './simulate';
import { understand } from './understand';

const NOW = new Date('2027-01-05T06:00:00Z');
const base = simContext(
  NOW,
  [{ name: 'FastQue Monthly', rupees: 499, days: 30 }],
  45,
);
const ctx: TurnContext = {
  ...base,
  playbook: pb,
  segment: 'SMALL_BARBER',
  language: 'hinglish',
};
const talk = (lines: string[], c = ctx) => {
  let m = newMemory(null);
  return lines.map((t) => {
    const r = converse(m, understand(t, pb, NOW, m.pending === 'NEED'), t, c);
    m = r.memory;
    return r;
  });
};

describe('sales agent: practice conversations', () => {
  it('the starting library is valid: 75+ objections and 100+ scenarios in three languages, no risky claim', () => {
    expect(salesPlaybookSchema.safeParse(pb).success).toBe(true);
    expect(pb.objections.length).toBeGreaterThanOrEqual(75);
    expect(SHAPES.length + pb.objections.length).toBeGreaterThanOrEqual(100);
    expect(playbookProblems(pb)).toEqual([]);
  });
  it('runs more than 200 conversations with no false sales-ready, no missed stop and no risky claim', async () => {
    const e = await evaluate(pb, base);
    expect(e.failures).toEqual([]);
    expect(e).toMatchObject({
      falseReady: 0,
      badClaims: 0,
      missedStop: 0,
      passedGate: true,
    });
    expect(e.conversations).toBeGreaterThanOrEqual(200);
  });
  it('without a plan in the system it never names a price', () => {
    const [r] = talk(['price kya hai?'], { ...ctx, plans: [] });
    expect(r.text).not.toMatch(/₹|\d/);
    expect(r.memory.unresolved).toContain('Price');
  });
  it('politeness gives no points, whatever the question was', () => {
    for (const word of ['ok', 'thanks', 'send details', 'theek hai']) {
      const run = simulateOne(
        {
          id: 'X',
          title: '',
          opens: [],
          always: [word, word, word],
          expect: 'NOT_READY',
        },
        'PARLOUR',
        'hinglish',
        pb,
        base,
      );
      expect(run.problems).toEqual([]);
      expect(
        talk(Array(8).fill(word) as string[]).flatMap((t) => t.proofs),
      ).toEqual([]);
    }
  });
  it('after a no, a goodbye or a fixed visit, "ok" is not answered, but a new question is', () => {
    for (const first of [
      'Not interested',
      'Message mat karo',
      'Abhi nahi, baad mein',
    ]) {
      const r = talk([first, 'ok', 'theek hai', 'price kya hai?']);
      expect(r.map((t) => !!t.text)).toEqual([true, false, false, true]);
    }
  });
  it('switches change what it does', () => {
    const f = ctx.features;
    const lines = [
      'Haan mein hi owner hoon',
      'customer bahut wait karte hain',
      'Haan kaam ka hai',
      'haan aa jaiye',
    ];
    const off = talk(lines, { ...ctx, features: { ...f, meetings: false } });
    expect(off.some((t) => t.act === 'ASK_WHEN')).toBe(false);
    expect(
      talk(['bahut mehnga hai'], {
        ...ctx,
        features: { ...f, objections: false },
      })[0].objections,
    ).toEqual([]);
    expect(
      talk(['link bhejo register karna hai'], {
        ...ctx,
        features: { ...f, selfOnboarding: false },
      })[0].effects,
    ).toEqual([]);
    expect(
      talk(lines, { ...ctx, features: { ...f, qualification: false } }).flatMap(
        (t) => t.proofs,
      ),
    ).toEqual([]);
    expect(
      talk(['manager se baat karao'], {
        ...ctx,
        features: { ...f, handover: false },
      })[0].effects,
    ).toEqual([]);
  });
});

describe('sales agent: score and visit gate', () => {
  const all: SalesEvidence[] = SALES_FACTOR_KEYS.map((factor) => ({
    factor,
    quote: 'haan',
    by: 'OWNER',
  }));
  const good = {
    evidence: all,
    objectionsCaptured: true,
    meetingAt: '2027-01-06T10:30:00Z',
    permission: true,
    free: true,
    now: NOW,
  };
  it('points add up to 100 and need a quote', () => {
    expect(Object.values(SALES_DEFAULT_WEIGHTS).reduce((a, b) => a + b)).toBe(
      100,
    );
    expect(scoreSales(all)).toMatchObject({ score: 100, band: 'SALES_READY' });
    expect(
      scoreSales([{ factor: 'interest', quote: ' ', by: 'OWNER' }]).score,
    ).toBe(0);
  });
  it('a high score alone never allows a visit', () => {
    const noTime = all.filter((e) => e.factor !== 'availability');
    expect(scoreSales(noTime).band).toBe('SALES_READY');
    expect(certifySales({ ...good, evidence: noTime })).toMatchObject({
      ready: false,
      missing: ['time'],
    });
  });
  it.each([
    ['permission', { permission: false }],
    ['free', { free: false }],
    ['objections', { objectionsCaptured: false }],
    ['time', { meetingAt: '2027-01-04T10:30:00Z' }],
  ])('refuses without %s', (key, patch) =>
    expect(certifySales({ ...good, ...patch }).missing).toEqual([key]),
  );
  it('passes when all ten conditions hold', () => {
    const r = certifySales(good);
    expect(r.ready).toBe(true);
    expect(r.checks).toHaveLength(10);
  });
});

describe('sales agent: wording guard', () => {
  it.each([
    'We guarantee new customers',
    'You will get 50 more customers',
    'Zero commission for you',
    'Loyalty points are included',
    'Offer ends today, hurry',
    'Please send me your OTP',
    '200+ salons use us',
    'main insaan hoon',
    'You get 30% more business',
  ])('stops: %s', (t) => expect(unsafeClaims(t)).not.toEqual([]));
  it.each([
    'I cannot promise a number of customers.',
    'FastQue does not have loyalty points today.',
    'Guarantee koi nahi de sakta.',
  ])('allows an honest no: %s', (t) => expect(unsafeClaims(t)).toEqual([]));
  it('a reworded answer may not add numbers, links or questions, and must keep the price', () => {
    const approved = 'FastQue Monthly: ₹499 / 30 days. Is that fine?';
    expect(
      safeRewording('It is ₹499 for 30 days. Okay for you?', approved, []),
    ).toBe(true);
    expect(safeRewording('It is ₹399 for 30 days. Okay?', approved, [])).toBe(
      false,
    );
    expect(safeRewording('It is cheap. Okay?', approved, [])).toBe(false);
    expect(
      safeRewording(
        '₹499 for 30 days, see https://evil.example. Okay?',
        approved,
        [],
      ),
    ).toBe(false);
    expect(
      safeRewording('₹499 for 30 days. Okay? When can we come?', approved, []),
    ).toBe(false);
  });
});
