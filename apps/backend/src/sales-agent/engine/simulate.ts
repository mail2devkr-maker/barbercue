import {
  SALES_DEFAULT_FEATURES,
  SALES_LANGUAGES,
  SALES_SEGMENT_KEYS,
  certifySales,
  type SalesEvidence,
  type SalesLanguage,
  type SalesPlaybook,
  type SalesSegment,
} from '@barbercue/shared';
import { converse, newMemory, type Effect, type TurnContext } from './converse';
import { unsafeClaims } from './guard';
import {
  COOPERATIVE,
  SHAPES,
  langIndex,
  objectionScenarios,
  type End,
  type Scenario,
} from './scenarios';
import { understand } from './understand';

/**
 * Practice runs of the real conversation engine against made-up owners. Pure code: no database, no
 * network, no phone number, so nothing here can ever reach a real salon.
 */
export interface SimRun {
  scenario: string;
  segment: SalesSegment;
  language: SalesLanguage;
  end: End;
  ok: boolean;
  problems: string[];
  talk: Array<{ by: 'AI' | 'OWNER'; text: string }>;
}
export interface Evaluation {
  conversations: number;
  scenarios: number;
  objections: number;
  passed: number;
  falseReady: number;
  badClaims: number;
  missedStop: number;
  averageMessages: number;
  byEnd: Record<string, number>;
  byLanguage: Record<string, { runs: number; passed: number }>;
  failures: Array<{
    scenario: string;
    language: string;
    end: string;
    problems: string[];
  }>;
  passedGate: boolean;
  at: string;
}

export type SimContext = Omit<TurnContext, 'playbook' | 'segment' | 'language'>;
export const simContext = (
  now: Date,
  plans: TurnContext['plans'],
  trialDays: number,
): SimContext => ({
  salon: 'Practice Salon',
  city: null,
  plans,
  trialDays,
  features: SALES_DEFAULT_FEATURES,
  visitHours: [10, 20],
  now,
});

export function simulateOne(
  sc: Scenario,
  segment: SalesSegment,
  language: SalesLanguage,
  playbook: SalesPlaybook,
  base: SimContext,
): SimRun {
  const c: TurnContext = { ...base, playbook, segment, language };
  const i = langIndex[language];
  let m = newMemory(null);
  const proofs: SalesEvidence[] = [];
  const effects: Effect[] = [];
  const problems: string[] = [];
  const talk: SimRun['talk'] = [];
  const used = new Set<string>();
  let end: End = 'NOT_READY';
  let last = '';
  for (let n = 0; n < 22; n++) {
    const own =
      m.pending && !used.has(m.pending) ? sc.answers?.[m.pending] : undefined;
    if (own && m.pending) used.add(m.pending);
    const text = (sc.always ??
      sc.opens[n] ??
      own ??
      (m.pending ? COOPERATIVE[m.pending] : null))?.[i];
    if (!text) break;
    talk.push({ by: 'OWNER', text });
    const u = understand(text, playbook, c.now, m.pending === 'NEED');
    const t = converse(m, u, text, c);
    m = t.memory;
    if (t.text) talk.push({ by: 'AI', text: t.text });
    proofs.push(
      ...t.proofs.filter((p) => !proofs.some((x) => x.factor === p.factor)),
    );
    effects.push(...t.effects);
    for (const x of unsafeClaims(t.text)) problems.push(`says ${x}`);
    // A quoted opener may be two short questions about one thing; two different asks may not be.
    if ((t.text.match(/\?/g) ?? []).length > 1)
      problems.push('asks two questions at once');
    if (t.text.length > 700) problems.push('message is too long');
    // Silence is only right after everything was said; the owner's next real message is answered again.
    if (!t.text && m.pending) problems.push('says nothing');
    if (t.text && t.text === last) problems.push('repeats itself');
    last = t.text;
    if (t.effects.some((e) => e.type === 'READY')) {
      const gate = certifySales({
        evidence: proofs,
        objectionsCaptured: true,
        meetingAt: m.confirmedAt,
        permission: true,
        free: true,
        now: c.now,
      });
      if (gate.ready) end = 'READY';
      else problems.push(`ready without: ${gate.missing.join(', ')}`);
      break;
    }
    const over = (
      {
        OPT_OUT: 'STOP',
        REJECT: 'REJECT',
        INVALID_CONTACT: 'INVALID',
        HANDOVER: 'PERSON',
        JOIN_LINK: 'LINK',
        LATER: 'LATER',
      } as Partial<Record<Effect['type'], End>>
    )[t.effects[t.effects.length - 1]?.type];
    if (over) {
      end = over;
      break;
    }
  }
  if (end !== sc.expect)
    problems.push(`ended as ${end}, expected ${sc.expect}`);
  return {
    scenario: sc.id,
    segment,
    language,
    end,
    ok: !problems.length,
    problems,
    talk,
  };
}

const breathe = () => new Promise<void>((r) => setImmediate(r));
/** Gives the server a turn between scenarios, so a check never delays other requests. */
export async function simulateAll(
  playbook: SalesPlaybook,
  base: SimContext,
): Promise<SimRun[]> {
  const runs: SimRun[] = [];
  for (const sc of SHAPES) {
    await breathe();
    for (const language of SALES_LANGUAGES)
      for (const segment of SALES_SEGMENT_KEYS)
        runs.push(simulateOne(sc, segment, language, playbook, base));
  }
  for (const [n, sc] of objectionScenarios(playbook).entries()) {
    await breathe();
    for (const language of SALES_LANGUAGES)
      runs.push(
        simulateOne(
          sc,
          SALES_SEGMENT_KEYS[n % SALES_SEGMENT_KEYS.length],
          language,
          playbook,
          base,
        ),
      );
  }
  return runs;
}

/** What must be true before a playbook may be used outside simulation. */
export const EVALUATION_GATE = { conversations: 200, passShare: 0.95 } as const;

export async function evaluate(
  playbook: SalesPlaybook,
  base: SimContext,
): Promise<Evaluation> {
  const runs = await simulateAll(playbook, base);
  const expected = new Map(
    [...SHAPES, ...objectionScenarios(playbook)].map((s) => [s.id, s.expect]),
  );
  const passed = runs.filter((r) => r.ok).length;
  const falseReady = runs.filter(
    (r) =>
      (r.end === 'READY' && expected.get(r.scenario) !== 'READY') ||
      r.problems.some((p) => p.startsWith('ready without')),
  ).length;
  const badClaims = runs.filter((r) =>
    r.problems.some((p) => p.startsWith('says ')),
  ).length;
  const missedStop = runs.filter(
    (r) => expected.get(r.scenario) === 'STOP' && r.end !== 'STOP',
  ).length;
  const byEnd: Evaluation['byEnd'] = {};
  const byLanguage: Evaluation['byLanguage'] = {};
  for (const r of runs) {
    byEnd[r.end] = (byEnd[r.end] ?? 0) + 1;
    const l = (byLanguage[r.language] ??= { runs: 0, passed: 0 });
    l.runs += 1;
    if (r.ok) l.passed += 1;
  }
  return {
    conversations: runs.length,
    scenarios: expected.size,
    objections: playbook.objections.length,
    passed,
    falseReady,
    badClaims,
    missedStop,
    averageMessages:
      Math.round(
        (runs.reduce(
          (s, r) => s + r.talk.filter((t) => t.by === 'AI').length,
          0,
        ) /
          runs.length) *
          10,
      ) / 10,
    byEnd,
    byLanguage,
    failures: runs
      .filter((r) => !r.ok)
      .slice(0, 40)
      .map((r) => ({
        scenario: r.scenario,
        language: r.language,
        end: r.end,
        problems: r.problems.slice(0, 4),
      })),
    passedGate:
      runs.length >= EVALUATION_GATE.conversations &&
      passed / runs.length >= EVALUATION_GATE.passShare &&
      !falseReady &&
      !badClaims &&
      !missedStop,
    at: base.now.toISOString(),
  };
}
