import { aiStudioSettingsSchema, AI_STUDIO_DURATIONS, AI_STUDIO_LANGUAGES, AI_STUDIO_STYLES, type AiStudioSettings } from '@barbercue/shared';
import { contentIdeas, writeCaption } from './captions';
import sharp from 'sharp';
import { focusOf } from './engine/analysis';
import { drawText, inkOn, printable, titleLayers } from './engine/overlays';
import { composeTrack, STUDIO_TRACKS } from './engine/music';
import { STUDIO_TEMPLATES } from './engine/templates';
import { bestWindows, buildTimeline, chooseMedia, pickTemplate, type TimelineMedia } from './engine/timeline';
import { byteRange, fileToken, readFileToken } from './file-token';

const set = (s: Partial<AiStudioSettings> = {}) => aiStudioSettingsSchema.parse(s);
let n = 0;
const media = (o: Partial<TimelineMedia> & { sharpness?: number; hash?: string; luma?: number } = {}): TimelineMedia => {
  const { sharpness = 300, hash = (++n * 0x9e3779b97f4a).toString(16).padStart(16, '0').slice(-16).split('').reverse().join(''), luma = 120, ...rest } = o;
  const m = { id: `m${++n}`, kind: 'PHOTO' as const, role: 'NONE' as const, pinned: false, focus: null, width: 1080, height: 1920, durationMs: null, hasAudio: false, analysis: { sharpness, luma, hash, focus: { x: 0.5, y: 0.4 } }, ...rest };
  if (m.kind === ('VIDEO' as string)) m.analysis = { ...m.analysis, cutsMs: [], samples: Array.from({ length: Math.floor((m.durationMs ?? 0) / 500) }, (_, i) => ({ ms: i * 500, sharpness, luma, motion: 5 })), sourceFps: 30, ...rest.analysis } as TimelineMedia['analysis'];
  return m;
};
const clip = (o: Partial<TimelineMedia> = {}) => media({ kind: 'VIDEO', durationMs: 12_000, width: 1080, height: 1920, hasAudio: true, ...o });
const hash = (c: string) => c.repeat(16);

describe('AI Studio timeline', () => {
  const some = () => [media({ hash: hash('0') }), clip(), media({ hash: hash('f') }), media({ hash: hash('5') }), clip(), media({ hash: hash('a') })];

  it.each(AI_STUDIO_DURATIONS)('is exactly %s seconds long and without gaps, in every style', (durationSec) => {
    for (const style of AI_STUDIO_STYLES) for (const variation of [0, 1, 2, 5]) {
      const t = buildTimeline(set({ style, durationSec, variation }), some());
      if (!t.notes.includes('SHORTENED')) expect(t.totalFrames).toBe(durationSec * 30);
      expect(t.transitions).toHaveLength(t.clips.length);
      const starts = [...t.clips.map((c) => c.startFrame), t.outro.startFrame];
      t.clips.forEach((c, i) => {
        // Each shot overlaps the next by exactly the length of their transition.
        expect(c.startFrame + c.frames).toBe(starts[i + 1] + t.transitions[i].frames);
        expect(c.frames).toBeGreaterThan(t.transitions[i].frames + (i ? t.transitions[i - 1].frames : 0) - 1);
      });
      expect(t.outro.startFrame + t.outro.frames).toBe(t.totalFrames);
      expect(t.titleFrames).toBeGreaterThan(20);
    }
  });

  it('works with a single photo or a single short clip', () => {
    for (const one of [media(), clip({ durationMs: 900 })]) for (const durationSec of [null, 10, 60] as const) {
      const t = buildTimeline(set({ durationSec }), [one]);
      expect(t.clips.length).toBeGreaterThan(0);
      expect(t.totalFrames).toBeGreaterThan(150);
    }
    expect(buildTimeline(set({ durationSec: 60 }), [media()]).notes).toContain('SHORTENED');
    expect(() => buildTimeline(set(), [])).toThrow();
  });

  it('shows every chosen item, in the owner order', () => {
    const all = some();
    const t = buildTimeline(set({ durationSec: 30 }), all);
    expect([...new Set(t.clips.map((c) => c.mediaId))]).toEqual(all.map((m) => m.id));
  });

  it('puts before first and after last, whatever the order, with one slow reveal and labels', () => {
    const after = media({ role: 'AFTER', hash: hash('0') });
    const before = media({ role: 'BEFORE', hash: hash('f') });
    const t = buildTimeline(set({ style: 'TRANSFORMATION' }), [after, before]);
    expect(t.templateId).toBe('makeover');
    const badges = t.clips.map((c) => c.badge);
    expect(badges.lastIndexOf('BEFORE')).toBeLessThan(badges.indexOf('AFTER'));
    expect(t.transitions[badges.indexOf('AFTER') - 1].type).toBe('wiperight');
    expect(t.outro.mediaId).toBe(after.id);
    expect(t.titleFrames).toBeLessThan(t.clips[badges.indexOf('AFTER')].startFrame + 20);
  });

  it('leaves out blurry and repeated photos and says so, but keeps pinned and before photos', () => {
    const good = [media({ hash: hash('0') }), media({ hash: hash('f') })];
    const blurry = media({ sharpness: 5, hash: hash('a') });
    const twin = media({ hash: `${'0'.repeat(15)}1` });
    const r = chooseMedia([...good, blurry, twin]);
    expect(r.used).toEqual(good);
    expect(r.notes.sort()).toEqual(['SKIPPED_BLURRY', 'SKIPPED_DUPLICATE']);
    expect(chooseMedia([...good, { ...blurry, pinned: true }]).used).toHaveLength(3);
    expect(chooseMedia([...good, { ...blurry, role: 'BEFORE' }]).used).toHaveLength(3);
    // Too little would be left: then everything is used.
    expect(chooseMedia([blurry, twin]).used).toHaveLength(2);
  });

  it('takes the sharp part of a clip and does not cross a scene change', () => {
    const m = clip({ durationMs: 10_000 });
    m.analysis.samples = Array.from({ length: 20 }, (_, i) => ({ ms: i * 500, sharpness: i >= 10 && i < 16 ? 400 : 20, luma: 120, motion: 5 }));
    const [at] = bestWindows(m, 2000, 1);
    expect(at).toBeGreaterThanOrEqual(4750);
    expect(at).toBeLessThanOrEqual(5750);
    m.analysis.samples = m.analysis.samples.map((s) => ({ ...s, sharpness: 100 }));
    m.analysis.cutsMs = [1500];
    expect(bestWindows(m, 2000, 1)[0]).toBeGreaterThanOrEqual(1380);
    const many = bestWindows(m, 2000, 4);
    many.slice(1).forEach((v, i) => expect(v - many[i]).toBeGreaterThanOrEqual(2000));
  });

  it('gives the same edit again for the same choices, and another one for another version', () => {
    const all = some();
    const make = (variation: number) => JSON.stringify(buildTimeline(set({ durationSec: 15, variation }), all));
    expect(make(3)).toBe(make(3));
    expect(make(3)).not.toBe(make(4));
  });

  it('never uses a template that is switched off', () => {
    expect(pickTemplate(set({ templateId: 'discount' }), [media()], ['discount']).id).not.toBe('discount');
    expect(pickTemplate(set({ templateId: 'discount' }), [media()]).id).toBe('discount');
  });
  it('mixes in original sound only when asked, and slows only high-speed clips', () => {
    expect(buildTimeline(set(), [clip()]).clips.some((c) => c.audio)).toBe(false);
    expect(buildTimeline(set({ keepAudio: true }), [clip()]).clips.every((c) => c.audio)).toBe(true);
    const fast = clip(); fast.analysis.sourceFps = 60;
    expect(buildTimeline(set({ style: 'LUXURY' }), [fast]).clips[0].speed).toBe(0.5);
    expect(buildTimeline(set({ style: 'LUXURY' }), [clip()]).clips[0].speed).toBe(1);
  });
});

describe('AI Studio templates and words', () => {
  it('has at least 20 complete templates that differ from each other', () => {
    expect(STUDIO_TEMPLATES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(STUDIO_TEMPLATES.map((t) => t.id)).size).toBe(STUDIO_TEMPLATES.length);
    expect(new Set(STUDIO_TEMPLATES.map((t) => [t.layout, t.accent, t.background, t.font].join())).size).toBe(STUDIO_TEMPLATES.length);
    for (const t of STUDIO_TEMPLATES) {
      expect(STUDIO_TRACKS.some((x) => x.id === t.trackId)).toBe(true);
      for (const l of AI_STUDIO_LANGUAGES) { expect(t.words[l].title).toBeTruthy(); expect(t.words[l].title.length).toBeLessThanOrEqual(60); }
    }
  });

  it('keeps every text inside the picture, also with very long words, Hindi and markup', async () => {
    const size = { width: 720, height: 1280 };
    for (const t of STUDIO_TEMPLATES) for (const title of ['<b>&"Superextraordinaryhaircut'.repeat(2), 'शादी के सीज़न का सबसे खास और शानदार ऑफ़र सभी के लिए']) {
      for (const l of await titleLayers(size, t, t.accent, { title, subtitle: title, offer: '', cta: '' }, 'A very long salon name that goes on and on and on')) {
        expect(l.x).toBeGreaterThanOrEqual(0); expect(l.y).toBeGreaterThanOrEqual(0);
        expect(l.x + l.width).toBeLessThanOrEqual(size.width); expect(l.y + l.height).toBeLessThanOrEqual(size.height);
      }
    }
  }, 60_000);
  it('drops what the fonts cannot draw', async () => {
    expect(printable('Hi ✂️ there 🎉')).toBe('Hi there');
    expect(await drawText('🎉', { font: 'SANS', size: 40, color: '#FFFFFF', maxWidth: 300, maxHeight: 100 })).toBeNull();
    expect(inkOn('#FFD400')).toBe('#141414'); expect(inkOn('#2A0F2E')).toBe('#FFFFFF');
  });

  const facts = { salonName: 'Royal Cuts', city: 'Noida', area: 'Sector 18', serviceName: 'Hair Spa', offer: null, phone: null, bookingUrl: 'https://fastque.com/q/x' };
  it('writes captions from facts only, in each language', () => {
    for (const language of AI_STUDIO_LANGUAGES) for (let variation = 0; variation < 8; variation++) for (const goal of ['SHOWCASE', 'OFFER', 'FESTIVAL', 'TRANSFORMATION', 'INTRODUCE'] as const) {
      const c = writeCaption({ goal, language, variation }, facts);
      expect(c.caption).not.toMatch(/[{}]|undefined|null/);
      expect(c.caption).not.toMatch(/%|₹|discount/i); // No offer was given, so none is claimed.
      expect(c.hashtags).toEqual(expect.arrayContaining(['#noida', '#sector18', '#hairspa']));
    }
    expect(writeCaption({ goal: 'OFFER', language: 'en', variation: 0 }, { ...facts, offer: '20% off this week' }).caption).toContain('20% off this week.');
    expect(writeCaption({ goal: 'SHOWCASE', language: 'en', variation: 0 }, facts).caption).not.toBe(writeCaption({ goal: 'SHOWCASE', language: 'en', variation: 1 }, facts).caption);
  });
  it('suggests days that are still to come', () => {
    const ideas = contentIdeas('2027-02-20');
    expect(ideas.map((i) => i.title)).toEqual(expect.arrayContaining(["Women's Day", 'Holi', 'Weekend slots']));
    expect(ideas.every((i) => i.date >= '2027-02-20')).toBe(true);
    expect(contentIdeas('2027-02-20', ['festival']).some((i) => i.templateId === 'festival')).toBe(false);
  });
});

describe('AI Studio music', () => {
  it('composes real sound of the asked length for every track, without clipping', async () => {
    for (const t of STUDIO_TRACKS) {
      const wav = await composeTrack(t, t.bpm, 3);
      expect(wav.length).toBe(44 + 3 * 44_100 * 4);
      let peak = 0; let sum = 0;
      for (let i = 44; i < wav.length; i += 2) { const v = Math.abs(wav.readInt16LE(i)); peak = Math.max(peak, v); sum += v; }
      expect(peak).toBeLessThan(30_001);
      expect(sum / ((wav.length - 44) / 2)).toBeGreaterThan(500);
    }
  }, 60_000);
});

describe('AI Studio file links', () => {
  beforeAll(() => { process.env.JWT_ACCESS_SECRET ??= 'unit-test-secret'; });
  it('opens only what was signed, and only for a while', () => {
    const now = Date.now();
    const token = fileToken('ai-studio/renders/a.mp4', 'reel.mp4', now);
    expect(readFileToken(token, now)).toEqual({ key: 'ai-studio/renders/a.mp4', downloadName: 'reel.mp4' });
    expect(readFileToken(token, now + 3 * 3_600_000)).toBeNull();
    const [body, mark] = token.split('.');
    const other = Buffer.from(JSON.stringify({ k: 'ai-studio/renders/b.mp4', e: now + 1e9 })).toString('base64url');
    for (const bad of [`${other}.${mark}`, body, `${body}.`, `${body}.${mark}x`, '', 'a.b.c']) expect(readFileToken(bad, now)).toBeNull();
    expect(readFileToken(fileToken('onboarding/secret.jpg', undefined, now), now)).toBeNull();
  });
  it('answers byte ranges like a video player needs', () => {
    expect(byteRange('bytes=0-1', 100)).toEqual({ start: 0, end: 1 });
    expect(byteRange('bytes=50-', 100)).toEqual({ start: 50, end: 99 });
    expect(byteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(byteRange('bytes=0-999', 100)).toEqual({ start: 0, end: 99 });
    expect(byteRange('bytes=100-', 100)).toBe('INVALID');
    expect(byteRange(undefined, 100)).toBeNull();
  });
});

describe('where a wide photo is cropped', () => {
  const block = async (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
  it('aims at the person, not at a bright cream chair', async () => {
    const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#4a4f58' } }).composite([
      { input: await block(150, 200, '#b07a5c'), left: 250, top: 150 }, { input: await block(200, 300, '#f3dcc4'), left: 640, top: 250 },
    ]).jpeg().toBuffer();
    const at = await focusOf(photo);
    expect(at.x).toBeGreaterThan(0.28); expect(at.x).toBeLessThan(0.45);
  });
  it('stays in the middle of a plain picture of any shape', async () => {
    for (const [w, h] of [[900, 300], [300, 900], [500, 500]]) {
      const at = await focusOf(await block(w, h, '#777777'));
      expect(at).toEqual({ x: 0.5, y: 0.5 });
    }
  });
});
