import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { AssistantActionId } from '@barbercue/shared';
import { ASSISTANT_ACTIONS } from './actions/catalog';
import type { Access } from './actions/kit';
import { parseAssistantText } from './assistant-parser';

/**
 * Owner rule (12 Dec 2026): FastQue writes to people in English, or in the language they selected,
 * never in Hinglish. People may still TYPE or SPEAK Hindi/Hinglish; only our own words changed. The
 * examples double as tappable suggestions, so each one must still be understood as its own action.
 */
const SURFACE: Record<Access, 'shop' | 'customer' | 'admin' | 'employee'> = {
  OWNER_OR_ADMIN: 'shop',
  STAFF_OR_ADMIN: 'shop',
  OWNER_ONLY: 'shop',
  SELF: 'customer',
  PLATFORM: 'admin',
  EMPLOYEE: 'employee',
  ANY_SIGNED_IN: 'customer',
};

describe('assistant wording is English', () => {
  const cases = (Object.keys(ASSISTANT_ACTIONS) as AssistantActionId[]).flatMap(
    (id) => ASSISTANT_ACTIONS[id].examples.map((e) => [e, id] as const),
  );

  it.each(cases)('"%s" is understood as %s', (example, id) => {
    // "Go back" belongs to the dashboards; the customer assistant has no back step.
    const surface =
      id === AssistantActionId.NAVIGATE_BACK
        ? 'shop'
        : SURFACE[ASSISTANT_ACTIONS[id].access];
    expect(parseAssistantText(example, surface)?.action).toBe(id);
  });

  it('no Hinglish in the reply text', () => {
    const files = [
      'assistant-write-policy.ts',
      'assistant-help.ts',
      'assistant.service.ts',
      ...readdirSync(join(__dirname, 'actions')).map((f) => `actions/${f}`),
    ].filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));
    const hinglish =
      /\b(karo|kijiye|dikhao|kholo|batao|aapki|aapka|nahi|chahte|chahiye|hoga|jayega|jayegi|mein|badlo|banao|hatao|lagao)\b/i;
    const bad = files.flatMap((f) =>
      readFileSync(join(__dirname, f), 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .filter((line) => !/BARE_YES|\/\^|\\b/.test(line) && hinglish.test(line))
        .map((line) => `${f}: ${line.trim()}`),
    );
    expect(bad).toEqual([]);
  });
});
