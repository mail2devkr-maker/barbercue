import type { ConciergeAction, ConciergeCard } from '@barbercue/shared';
import { siteUrl } from '../concierge-support';
import type { WaPayload } from './wa-provider';

/** Meta's documented limits (reply buttons and list messages). */
const cut = (s: string, n: number) =>
  s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
const link = (href: string) => (href.startsWith('/') ? siteUrl() + href : href);

/** One answer as one WhatsApp message: up to 3 choices as buttons, up to 10 as a list, more as text. */
export function renderWa(
  m: { text: string; cards: ConciergeCard[]; actions: ConciergeAction[] },
  chooseLabel = 'Choose',
): WaPayload {
  const rows = [
    ...m.cards
      .filter((c) => c.action)
      .map((c) => ({
        id: c.action!.id,
        title: cut(c.title, 24),
        description: cut(
          [c.subtitle, ...(c.lines ?? []), c.badge].filter(Boolean).join(' · '),
          72,
        ),
      })),
    ...m.actions
      .filter((a) => !a.href && a.id !== 'location')
      .map((a) => ({
        id: a.id,
        title: cut(a.label, 24),
        description: a.hint ? cut(a.hint, 72) : '',
      })),
  ].filter((r) => r.id.length <= 200);
  const seen = new Set<string>();
  const choices = rows
    .filter((r) => !seen.has(r.id) && !!seen.add(r.id))
    .slice(0, 10);
  const shown = new Set(choices.map((r) => r.id));
  const details = m.cards
    .filter((c) => !c.action || !shown.has(c.action.id))
    .map((c) =>
      [`*${c.title}*`, c.subtitle, ...(c.lines ?? []), c.badge]
        .filter(Boolean)
        .join('\n'),
    );
  const links = m.actions
    .filter((a) => a.href)
    // WhatsApp makes the number in the label tappable by itself.
    .map((a) =>
      a.href!.startsWith('tel:') ? a.label : `${a.label}: ${link(a.href!)}`,
    );
  const body = [m.text, ...details, ...links].filter(Boolean).join('\n\n');

  if (!choices.length)
    return {
      type: 'text',
      text: { body: cut(body, 4096), preview_url: false },
    };
  const plain = choices.every((r) => !r.description) && choices.length <= 3;
  if (plain && body.length <= 1024)
    return {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: body },
        action: {
          buttons: choices.map((r) => ({
            type: 'reply',
            reply: { id: r.id, title: cut(r.title, 20) },
          })),
        },
      },
    };
  return {
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: cut(body, 4096) },
      action: {
        button: cut(chooseLabel, 20),
        sections: [
          {
            title: cut(chooseLabel, 24),
            rows: choices.map((r) =>
              r.description ? r : { id: r.id, title: r.title },
            ),
          },
        ],
      },
    },
  };
}

export const templatePayload = (t: {
  name: string;
  language: string;
  params: string[];
}): WaPayload => ({
  type: 'template',
  template: {
    name: t.name,
    language: { code: t.language },
    components: t.params.length
      ? [
          {
            type: 'body',
            parameters: t.params.map((text) => ({
              type: 'text',
              text: cut(text.replace(/\s+/g, ' '), 200),
            })),
          },
        ]
      : [],
  },
});
