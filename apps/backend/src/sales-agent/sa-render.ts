import type { SalesLanguage, SalesPlaybook } from '@barbercue/shared';
import type { WaPayload } from '../concierge/whatsapp/wa-provider';
import type { Turn } from './engine/converse';

/** Meta has no language code for Hinglish: such a template is registered as English. */
export const META_LANGUAGE: Record<SalesLanguage, string> = {
  en: 'en',
  hinglish: 'en',
  hi: 'hi',
};

export const fillTemplate = (
  body: string,
  v: { salon: string; city: string | null },
) =>
  body.replace(/\{\{1\}\}/g, v.salon).replace(/\{\{2\}\}/g, v.city ?? 'India');
export function templatePayload(
  name: string,
  language: SalesLanguage,
  body: string,
  v: { salon: string; city: string | null },
): WaPayload {
  const parameters = [
    /\{\{1\}\}/.test(body) && { type: 'text', text: v.salon.slice(0, 60) },
    /\{\{2\}\}/.test(body) && {
      type: 'text',
      text: (v.city ?? 'India').slice(0, 60),
    },
  ].filter(Boolean);
  return {
    type: 'template',
    template: {
      name,
      language: { code: META_LANGUAGE[language] },
      ...(parameters.length
        ? { components: [{ type: 'body', parameters }] }
        : {}),
    },
  };
}
/** A reply with up to three buttons, or plain text. */
export function replyPayload(
  text: string,
  buttons: Turn['buttons'],
): { kind: string; payload: WaPayload } {
  if (!buttons.length || text.length > 1024)
    return {
      kind: 'text',
      payload: {
        type: 'text',
        text: {
          body: text.slice(0, 4000),
          preview_url: /https:\/\//.test(text),
        },
      },
    };
  return {
    kind: 'buttons',
    payload: {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text },
        action: {
          buttons: buttons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: { id: b.id, title: b.title.slice(0, 20) },
          })),
        },
      },
    },
  };
}
export function assetPayload(a: SalesPlaybook['assets'][number]): {
  kind: string;
  payload: WaPayload;
} {
  switch (a.kind) {
    case 'VIDEO':
      return {
        kind: 'video',
        payload: { type: 'video', video: { link: a.url, caption: a.title } },
      };
    case 'IMAGE':
      return {
        kind: 'image',
        payload: { type: 'image', image: { link: a.url, caption: a.title } },
      };
    case 'PDF':
      return {
        kind: 'document',
        payload: {
          type: 'document',
          document: {
            link: a.url,
            filename: `${a.title.replace(/[^\w -]+/g, '').slice(0, 60) || 'FastQue'}.pdf`,
            caption: a.title,
          },
        },
      };
    case 'AUDIO':
      return {
        kind: 'audio',
        payload: { type: 'audio', audio: { link: a.url } },
      };
    default:
      return {
        kind: 'text',
        payload: {
          type: 'text',
          text: { body: `${a.title}\n${a.url}`, preview_url: true },
        },
      };
  }
}
