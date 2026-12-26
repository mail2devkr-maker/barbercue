import { join } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';
import QRCode from 'qrcode';
import type { StudioTemplate, TextMove } from './templates';

const FONT_DIR = join(__dirname, '../../../assets/ai-studio/fonts');
const FONTS = {
  SANS: { family: 'Poppins Bold', file: 'Poppins_700Bold.ttf' },
  BODY: { family: 'Poppins Medium', file: 'Poppins_500Medium.ttf' },
  SERIF: {
    family: 'Playfair Display Bold',
    file: 'PlayfairDisplay_700Bold.ttf',
  },
  TALL: { family: 'Bebas Neue', file: 'BebasNeue_400Regular.ttf' },
} as const;
export type FontName = keyof typeof FONTS;

export interface Brand {
  salonName: string;
  phone: string | null;
  address: string;
  bookingUrl: string | null;
  tagline: string;
  logo: Buffer | null;
}
export interface Words {
  title: string;
  subtitle: string;
  offer: string;
  cta: string;
}
export interface Layer {
  png: Buffer;
  x: number;
  y: number;
  width: number;
  height: number;
  move: TextMove;
}
interface Size {
  width: number;
  height: number;
}

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
/** Emoji and control characters have no shape in our fonts and would show as empty boxes. */
export const printable = (s: string) =>
  s
    .replace(
      /\p{Extended_Pictographic}|\p{Cc}|\u200B|\uFE0F|[\u{1F1E6}-\u{1F1FF}]/gu,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
/** Only Poppins has Hindi letters and the rupee sign, so such text always uses it. */
const fontFor = (text: string, wanted: FontName): FontName =>
  wanted === 'BODY' ||
  /^[\u0020-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2026]*$/.test(text)
    ? wanted
    : 'SANS';

interface Picture {
  data: Buffer;
  width: number;
  height: number;
}
export async function drawText(
  raw: string,
  o: {
    font: FontName;
    size: number;
    color: string;
    maxWidth: number;
    maxHeight: number;
    align?: 'left' | 'center' | 'right';
  },
): Promise<Picture | null> {
  const text = printable(raw);
  if (!text) return null;
  const chosen = fontFor(text, o.font);
  const font = FONTS[chosen];
  // Poppins leaves room for Hindi marks above and below; English lines can sit closer together.
  const tight = /[\u0900-\u097F]/.test(text)
    ? 0.92
    : chosen === 'SANS' || chosen === 'BODY'
      ? 0.8
      : 0.9;
  for (let size = Math.round(o.size); ; size = Math.floor(size * 0.9)) {
    const { data, info } = await sharp({
      text: {
        text: `<span foreground="${o.color}" line_height="${tight}">${escape(text)}</span>`,
        font: `${font.family} ${size}`,
        fontfile: join(FONT_DIR, font.file),
        width: Math.round(o.maxWidth),
        align: o.align ?? 'left',
        rgba: true,
        dpi: 72,
        wrap: 'word',
      },
    })
      .png()
      .toBuffer({ resolveWithObject: true });
    // One very long word can still be wider than the space, so the width is checked too.
    if (
      (info.width <= o.maxWidth + 2 && info.height <= o.maxHeight) ||
      size < 16
    ) {
      if (info.width <= o.maxWidth + 2 && info.height <= o.maxHeight)
        return { data, width: info.width, height: info.height };
      const fitted = await sharp(data)
        .resize(Math.round(o.maxWidth), Math.round(o.maxHeight), {
          fit: 'inside',
        })
        .png()
        .toBuffer({ resolveWithObject: true });
      return {
        data: fitted.data,
        width: fitted.info.width,
        height: fitted.info.height,
      };
    }
  }
}

const svg = (w: number, h: number, body: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w)}" height="${Math.round(h)}">${body}</svg>`,
  );
/** Black or white, whichever reads better on `hex`. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#141414' : '#FFFFFF';
}

/** Collects pieces on a full-size sheet, then cuts it down to the part that is used. */
class Sheet {
  private readonly items: OverlayOptions[] = [];
  constructor(private readonly size: Size) {}
  add(p: Picture | null, x: number, y: number) {
    if (p)
      this.items.push({
        input: p.data,
        left: Math.round(x),
        top: Math.round(y),
      });
    return p?.height ?? 0;
  }
  shape(body: string) {
    this.items.push({
      input: svg(this.size.width, this.size.height, body),
      left: 0,
      top: 0,
    });
  }
  async layer(move: TextMove): Promise<Layer | null> {
    if (!this.items.length) return null;
    const full = await sharp({
      create: {
        width: this.size.width,
        height: this.size.height,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(this.items)
      .png()
      .toBuffer();
    const { data, info } = await sharp(full)
      .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 })
      .png({ compressionLevel: 3 })
      .toBuffer({ resolveWithObject: true });
    return {
      png: data,
      x: -(info.trimOffsetLeft ?? 0),
      y: -(info.trimOffsetTop ?? 0),
      width: info.width,
      height: info.height,
      move,
    };
  }
}

/** Room that Instagram and WhatsApp cover with their own buttons and captions on a tall video. */
export function safeArea({ width, height }: Size) {
  const tall = height / width > 1.5;
  return {
    left: width * 0.07,
    right: width * (tall ? 0.88 : 0.93),
    top: height * (tall ? 0.135 : 0.07),
    bottom: height * (tall ? 0.79 : 0.93),
  };
}

/** The opening words, in the template's own design. */
export async function titleLayers(
  size: Size,
  t: StudioTemplate,
  accent: string,
  words: Words,
  salonName: string,
): Promise<Layer[]> {
  const { width: W, height: H } = size;
  const u = W / 1080;
  const safe = safeArea(size);
  const room = safe.right - safe.left;
  const back = new Sheet(size);
  const front = new Sheet(size);
  const head = words.offer || words.title;
  const sub = words.offer ? words.title : words.subtitle;
  const onAccent = inkOn(accent);
  const scrim = (from: number, to: number, strong: number) =>
    back.shape(
      `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.45" stop-color="#000" stop-opacity="${strong}"/><stop offset="1" stop-color="#000" stop-opacity="${to >= H ? strong : 0}"/></linearGradient></defs><rect x="0" y="${from}" width="${W}" height="${to - from}" fill="url(#g)"/>`,
    );
  const title = (o: {
    size: number;
    color: string;
    maxWidth: number;
    maxHeight: number;
    align?: 'left' | 'center';
  }) =>
    drawText(t.font === 'TALL' ? head.toUpperCase() : head, {
      font: t.font,
      ...o,
    });
  const body = (
    text: string,
    s: number,
    color: string,
    maxWidth: number,
    align: 'left' | 'center' = 'left',
  ) =>
    drawText(text, {
      font: 'BODY',
      size: s * u,
      color,
      maxWidth,
      maxHeight: s * u * 3.2,
      align,
    });
  const tall = t.font === 'TALL' ? 1.35 : 1;

  if (t.layout === 'CENTER') {
    const main = await title({
      size: 104 * u * tall,
      color: '#FFFFFF',
      maxWidth: room,
      maxHeight: H * 0.3,
      align: 'center',
    });
    const small = await body(sub, 44, '#FFFFFF', room * 0.9, 'center');
    const total = (main?.height ?? 0) + 60 * u + (small?.height ?? 0);
    const mid = (safe.left + safe.right) / 2;
    // Faces are usually in the upper half, so the words go below the middle.
    let y = Math.min(safe.bottom - total, H * 0.66 - total / 2);
    scrim(y - 260 * u, y + total + 260 * u, 0.55);
    y += front.add(main, mid - (main?.width ?? 0) / 2, y) + 26 * u;
    front.shape(
      `<rect x="${mid - 60 * u}" y="${y}" width="${120 * u}" height="${7 * u}" rx="${3.5 * u}" fill="${accent}"/>`,
    );
    front.add(small, mid - (small?.width ?? 0) / 2, y + 34 * u);
  } else if (t.layout === 'STACK') {
    const main = await title({
      size: 150 * u * tall,
      color: '#FFFFFF',
      maxWidth: room,
      maxHeight: H * 0.34,
    });
    const small = await body(sub, 44, onAccent, room - 60 * u);
    const pill = small ? small.height + 34 * u : 0;
    const y = safe.bottom - (main?.height ?? 0) - pill - 40 * u;
    scrim(y - 340 * u, H, 0.68);
    front.add(main, safe.left, y);
    if (small) {
      const at = y + (main?.height ?? 0) + 34 * u;
      front.shape(
        `<rect x="${safe.left}" y="${at}" width="${small.width + 56 * u}" height="${pill}" fill="${accent}"/>`,
      );
      front.add(small, safe.left + 28 * u, at + 17 * u);
    }
  } else if (t.layout === 'BAND') {
    const main = await title({
      size: 92 * u * tall,
      color: t.ink,
      maxWidth: room - 60 * u,
      maxHeight: H * 0.2,
    });
    const small = await body(sub, 40, t.ink, room - 60 * u);
    const high = (main?.height ?? 0) + (small?.height ?? 0) + 110 * u;
    const y = safe.bottom - high;
    back.shape(
      `<rect x="0" y="${y}" width="${W}" height="${high}" fill="${t.background}" fill-opacity="0.94"/><rect x="0" y="${y}" width="${22 * u}" height="${high}" fill="${accent}"/>`,
    );
    const next = y + 38 * u + front.add(main, safe.left, y + 38 * u);
    front.add(small, safe.left, next + 36 * u);
  } else if (t.layout === 'FRAME') {
    const main = await title({
      size: 100 * u,
      color: t.ink,
      maxWidth: room * 0.84,
      maxHeight: H * 0.26,
      align: 'center',
    });
    const small = await body(sub, 40, t.ink, room * 0.8, 'center');
    const mid = W / 2;
    const total = (main?.height ?? 0) + (small?.height ?? 0) + 170 * u;
    const y = Math.min(safe.bottom - total, H * 0.66 - total / 2);
    const m = 44 * u;
    back.shape(
      `<rect x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" fill="none" stroke="${accent}" stroke-width="${5 * u}"/><rect x="${m * 1.45}" y="${m * 1.45}" width="${W - 2.9 * m}" height="${H - 2.9 * m}" fill="none" stroke="${accent}" stroke-width="${1.5 * u}"/>` +
        `<rect x="${mid - room * 0.46}" y="${y}" width="${room * 0.92}" height="${total}" fill="${t.background}" fill-opacity="0.86"/><rect x="${mid - room * 0.46 + 14 * u}" y="${y + 14 * u}" width="${room * 0.92 - 28 * u}" height="${total - 28 * u}" fill="none" stroke="${accent}" stroke-width="${2 * u}"/>`,
    );
    const next =
      y + 62 * u + front.add(main, mid - (main?.width ?? 0) / 2, y + 62 * u);
    front.add(small, mid - (small?.width ?? 0) / 2, next + 36 * u);
  } else if (t.layout === 'CARD') {
    const inner = room - 110 * u;
    const main = await title({
      size: 84 * u,
      color: t.ink,
      maxWidth: inner,
      maxHeight: H * 0.2,
    });
    const small = await body(sub, 40, t.ink, inner);
    const high = (main?.height ?? 0) + (small?.height ?? 0) + 150 * u;
    const y = safe.bottom - high;
    front.shape(
      `<rect x="${safe.left}" y="${y + 10 * u}" width="${room}" height="${high}" rx="${38 * u}" fill="#000" fill-opacity="0.18"/><rect x="${safe.left}" y="${y}" width="${room}" height="${high}" rx="${38 * u}" fill="${t.background}"/><rect x="${safe.left + 55 * u}" y="${y + 50 * u}" width="${76 * u}" height="${9 * u}" rx="${4.5 * u}" fill="${accent}"/>`,
    );
    const next = y + 84 * u + front.add(main, safe.left + 55 * u, y + 84 * u);
    front.add(small, safe.left + 55 * u, next + 34 * u);
  } else if (t.layout === 'BADGE') {
    const inner = room - 120 * u;
    const main = await title({
      size: 128 * u * tall,
      color: onAccent,
      maxWidth: inner,
      maxHeight: H * 0.3,
      align: 'center',
    });
    const small = await body(sub, 44, t.ink, inner, 'center');
    const mid = (safe.left + safe.right) / 2;
    const block = (main?.height ?? 0) + 100 * u;
    const foot = small ? small.height + 52 * u : 0;
    const y = Math.min(
      safe.bottom - block - foot,
      H * 0.66 - (block + foot) / 2,
    );
    const wide = Math.max(
      (main?.width ?? 0) + 120 * u,
      (small?.width ?? 0) + 100 * u,
    );
    front.shape(
      `<g transform="rotate(-3 ${mid} ${y + block / 2})"><rect x="${mid - wide / 2}" y="${y}" width="${wide}" height="${block}" rx="${20 * u}" fill="${accent}"/></g>${small ? `<rect x="${mid - small.width / 2 - 40 * u}" y="${y + block + 6 * u}" width="${small.width + 80 * u}" height="${foot}" rx="${foot / 2}" fill="${t.background}"/>` : ''}`,
    );
    front.add(main, mid - (main?.width ?? 0) / 2, y + 50 * u);
    front.add(small, mid - (small?.width ?? 0) / 2, y + block + 6 * u + 26 * u);
  } else {
    // SPLIT: a slanted colour block across the lower part, title on it.
    const main = await title({
      size: 112 * u * tall,
      color: '#FFFFFF',
      maxWidth: room,
      maxHeight: H * 0.24,
    });
    const small = await body(sub, 42, '#FFFFFF', room);
    const high = (main?.height ?? 0) + (small?.height ?? 0) + 40 * u;
    const y = safe.bottom - high;
    back.shape(
      `<polygon points="0,${y - 60 * u} ${W},${y - 190 * u} ${W},${H} 0,${H}" fill="${t.background}" fill-opacity="0.88"/><polygon points="0,${y - 82 * u} ${W},${y - 212 * u} ${W},${y - 190 * u} 0,${y - 60 * u}" fill="${accent}"/>`,
    );
    const next = y + front.add(main, safe.left, y);
    front.add(small, safe.left, next + 36 * u);
  }
  const name = await drawText(salonName, {
    font: 'BODY',
    size: 34 * u,
    color: '#FFFFFF',
    maxWidth: room * 0.7,
    maxHeight: 48 * u,
  });
  const tag = new Sheet(size);
  if (name) {
    tag.shape(
      `<rect x="${safe.left}" y="${safe.top}" width="${name.width + 44 * u}" height="${name.height + 28 * u}" rx="${(name.height + 28 * u) / 2}" fill="#000" fill-opacity="0.42"/>`,
    );
    tag.add(name, safe.left + 22 * u, safe.top + 14 * u);
  }
  return (
    await Promise.all([
      back.layer('FADE'),
      front.layer(t.move),
      tag.layer('FADE'),
    ])
  ).filter((l): l is Layer => !!l);
}

export async function badgeLayer(
  size: Size,
  text: string,
  accent: string,
  strong: boolean,
): Promise<Layer | null> {
  const u = size.width / 1080;
  const safe = safeArea(size);
  const fill = strong ? accent : '#141414';
  const label = await drawText(text, {
    font: 'SANS',
    size: 46 * u,
    color: inkOn(fill),
    maxWidth: size.width * 0.5,
    maxHeight: 80 * u,
  });
  if (!label) return null;
  const sheet = new Sheet(size);
  const y = safe.top + 90 * u;
  sheet.shape(
    `<rect x="${safe.left}" y="${y}" width="${label.width + 64 * u}" height="${label.height + 40 * u}" rx="${12 * u}" fill="${fill}"/>`,
  );
  sheet.add(label, safe.left + 32 * u, y + 20 * u);
  return sheet.layer('SLIDE');
}

/** The small logo that stays in the corner after the opening words. */
export async function logoLayer(
  size: Size,
  logo: Buffer,
): Promise<Layer | null> {
  const u = size.width / 1080;
  const safe = safeArea(size);
  const sheet = new Sheet(size);
  sheet.add(await fitLogo(logo, 150 * u, 100 * u), safe.left, safe.top);
  return sheet.layer('FADE');
}
async function fitLogo(logo: Buffer, w: number, h: number): Promise<Picture> {
  const { data, info } = await sharp(logo)
    .resize(Math.round(w), Math.round(h), { fit: 'inside' })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export interface OutroOptions {
  brand: Brand;
  words: Words;
  showLogo: boolean;
  showContact: boolean;
  showQr: boolean;
  showFastQue: boolean;
}
/** The closing card: who the shop is and how to book. */
export async function outroLayers(
  size: Size,
  t: StudioTemplate,
  accent: string,
  o: OutroOptions,
): Promise<Layer[]> {
  const { width: W, height: H } = size;
  const u = W / 1080;
  const mid = W / 2;
  const roomy = H / W > 1.5;
  const white = '#FFFFFF';
  const center = (
    text: string,
    font: FontName,
    s: number,
    color: string,
    maxHeight: number,
  ) =>
    drawText(text, {
      font,
      size: s * u,
      color,
      maxWidth: W * 0.8,
      maxHeight: maxHeight * u,
      align: 'center',
    });
  const parts: { p: Picture; gap: number; box?: string }[] = [];
  const push = (p: Picture | null, gap: number, box?: string) => {
    if (p) parts.push({ p, gap, box });
  };
  if (o.showLogo && o.brand.logo)
    push(await fitLogo(o.brand.logo, 320 * u, 200 * u), 40);
  push(
    await center(
      o.brand.salonName,
      t.font === 'TALL' ? 'TALL' : t.font,
      t.font === 'TALL' ? 120 : 84,
      white,
      230,
    ),
    22,
  );
  if (o.brand.tagline)
    push(await center(o.brand.tagline, 'BODY', 40, white, 110), 30);
  push(await center(o.words.cta, 'SANS', 46, inkOn(accent), 130), 40, accent);
  if (o.showContact) {
    push(await center(o.brand.phone ?? '', 'SANS', 46, white, 64), 14);
    push(await center(o.brand.address, 'BODY', 34, white, 100), 34);
  }
  if (o.showQr && o.brand.bookingUrl) {
    const side = Math.round((roomy ? 300 : 210) * u);
    const data = await QRCode.toBuffer(o.brand.bookingUrl, {
      width: side,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    push({ data, width: side, height: side }, 24);
  }
  if (o.showFastQue)
    push(await center('Book on FastQue', 'BODY', 30, white, 44), 0);
  const pad = 30 * u;
  const total = parts.reduce(
    (n, x) => n + x.p.height + x.gap * u + (x.box ? pad * 2 : 0),
    0,
  );
  let y = (H - total) / 2;
  const sheet = new Sheet(size);
  for (const { p, gap, box } of parts) {
    if (box) {
      sheet.shape(
        `<rect x="${mid - p.width / 2 - 52 * u}" y="${y}" width="${p.width + 104 * u}" height="${p.height + pad * 2}" rx="${(p.height + pad * 2) / 2}" fill="${box}"/>`,
      );
      y += pad;
    }
    sheet.add(p, mid - p.width / 2, y);
    y += p.height + gap * u + (box ? pad : 0);
  }
  const layer = await sheet.layer('RISE');
  return layer ? [layer] : [];
}
