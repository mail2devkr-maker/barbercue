import type { MktLook, MktScene } from '@barbercue/shared';

/**
 * Draws the scenes: people, salons, props and camera, all as vector shapes made by this code. A
 * character looks the same in every episode because it is drawn from the same few values, nothing here
 * is a real person, and there is no picture whose licence could be a problem.
 * The stage is 1080 x 1920; sets are painted from x = -660 to 1740, so wide videos have a full picture.
 */
export interface Actor {
  who: string;
  look: MktLook;
  mood: MktScene['cast'][number]['mood'];
  action: MktScene['cast'][number]['action'];
}
export interface Moment {
  /** Seconds since the scene began, and its length. */
  t: number;
  length: number;
  /** Who is speaking now, and how far the mouth is open (0 to 1). */
  speaker: string | null;
  mouth: number;
}
export interface Extras {
  /** Squares of the real QR code: a drawn code that leads nowhere would be a broken promise. */
  qr?: { size: number; dark: (x: number, y: number) => boolean };
  /** data: address of the picture for PHOTO and SCREEN scenes, with its size. */
  picture?: { href: string; width: number; height: number };
}
type P = [number, number];
const r1 = (n: number) => Math.round(n * 10) / 10;
const pt = ([x, y]: P) => `${r1(x)} ${r1(y)}`;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** A lighter (k > 0) or darker (k < 0) version of a colour. */
export function shade(hex: string, k: number): string {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `#${c
    .map((v) =>
      Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}
const limb = (pts: P[], w: number, color: string) =>
  `<path d="M${pts.map(pt).join(' L')}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
/** Shoulder, elbow, hand: the elbow is where two bones of this length meet. */
function arm(from: P, to: P, side: number, len = 158): P[] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const d = Math.min(Math.hypot(dx, dy), len * 2 - 1);
  const bend = Math.sqrt(len * len - (d / 2) ** 2);
  const l = Math.hypot(dx, dy) || 1;
  const n: P = [(-dy / l) * side, (dx / l) * side];
  return [
    from,
    [from[0] + dx / 2 + n[0] * bend, from[1] + dy / 2 + n[1] * bend],
    to,
  ];
}

// ---------- People ----------

const HAIR_BACK: Partial<Record<MktLook['hair'], string>> = {
  LONG: '<path d="M-104 -800 Q-120 -930 0 -930 Q120 -930 104 -800 L118 -590 Q60 -560 0 -590 Q-60 -560 -118 -590Z"/>',
  BUN: '<circle cx="0" cy="-908" r="46"/><path d="M-98 -780 Q-108 -900 0 -900 Q108 -900 98 -780Z"/>',
  CURLY:
    '<g><circle cx="-84" cy="-820" r="40"/><circle cx="84" cy="-820" r="40"/><circle cx="-60" cy="-872" r="46"/><circle cx="0" cy="-892" r="50"/><circle cx="60" cy="-872" r="46"/></g>',
};
const HAIR_FRONT: Partial<Record<MktLook['hair'], string>> = {
  SHORT:
    '<path d="M-94 -776 Q-104 -892 0 -896 Q104 -892 94 -776 Q84 -838 40 -846 Q-30 -852 -66 -830 Q-86 -812 -94 -776Z"/>',
  SIDE: '<path d="M-95 -772 Q-108 -888 -10 -902 Q112 -900 95 -772 Q88 -826 62 -842 Q0 -826 -58 -850 Q-86 -822 -95 -772Z"/>',
  GREY: '<path d="M-95 -760 Q-100 -826 -72 -858 Q-40 -884 0 -884 Q40 -884 72 -858 Q100 -826 95 -760 Q88 -812 62 -834 Q0 -852 -62 -834 Q-88 -812 -95 -760Z"/>',
  LONG: '<path d="M-98 -760 Q-112 -896 0 -900 Q112 -896 98 -760 Q92 -822 10 -858 Q-80 -830 -98 -760Z"/>',
  BUN: '<path d="M-95 -772 Q-104 -888 0 -892 Q104 -888 95 -772 Q80 -836 0 -850 Q-80 -836 -95 -772Z"/>',
  CURLY:
    '<g><circle cx="-62" cy="-852" r="32"/><circle cx="-20" cy="-868" r="34"/><circle cx="24" cy="-868" r="34"/><circle cx="64" cy="-850" r="30"/></g>',
  BALD: '',
};

function face(a: Actor, m: Moment, seed: number): string {
  const { look } = a;
  const talking = m.speaker === a.who;
  const blink = (m.t + seed * 1.37) % 3.1 < 0.12;
  const skinDark = shade(look.skin, -0.22);
  const happy = a.mood === 'HAPPY' || a.mood === 'PROUD';
  const wide = a.mood === 'SURPRISED';
  const low = a.mood === 'TIRED';
  const brow: Record<Actor['mood'], [number, number]> = {
    NEUTRAL: [0, 0],
    HAPPY: [-6, 2],
    PROUD: [-4, 0],
    WORRIED: [-2, -13],
    TIRED: [4, -7],
    SURPRISED: [-17, 0],
    ANNOYED: [6, 13],
  };
  const [lift, tilt] = brow[a.mood];
  const eye = (x: number) =>
    blink
      ? `<path d="M${x - 17} -768 Q${x} -758 ${x + 17} -768" stroke="#2a1a14" stroke-width="6" fill="none" stroke-linecap="round"/>`
      : `<ellipse cx="${x}" cy="-770" rx="18" ry="${wide ? 20 : low ? 11 : 15}" fill="#fff"/><circle cx="${x + 1.5}" cy="${low ? -767 : -769}" r="${low ? 9 : 10}" fill="#2a1a14"/><circle cx="${x + 5}" cy="-774" r="3.2" fill="#fff"/>` +
        (low
          ? `<path d="M${x - 19} -778 Q${x} -786 ${x + 19} -778" stroke="${skinDark}" stroke-width="7" fill="none"/>`
          : '');
  const browLine = (x: number, s: number) =>
    `<path d="M${x - 21} ${-802 + lift - tilt * s * 0.5} Q${x} ${-811 + lift} ${x + 21} ${-802 + lift + tilt * s * 0.5}" stroke="${look.hair === 'GREY' ? '#8d8782' : shade(look.hairColor, -0.1)}" stroke-width="9" fill="none" stroke-linecap="round"/>`;
  const open = talking ? m.mouth : 0;
  const mouth =
    open > 0.12
      ? `<path d="M${-24 - (happy ? 5 : 0)} -704 Q0 ${-710 + (happy ? 5 : 0)} ${24 + (happy ? 5 : 0)} -704 Q${20} ${-700 + open * 38} 0 ${-698 + open * 42} Q${-20} ${-700 + open * 38} ${-24 - (happy ? 5 : 0)} -704Z" fill="#6e1f27"/><path d="M-17 -704 Q0 -708 17 -704 L15 -698 Q0 -701 -15 -698Z" fill="#fff"/>`
      : happy
        ? '<path d="M-31 -712 Q0 -676 31 -712 Q0 -698 -31 -712Z" fill="#fff" stroke="#7a2a2c" stroke-width="5" stroke-linejoin="round"/>'
        : wide
          ? '<ellipse cx="0" cy="-698" rx="13" ry="17" fill="#6e1f27"/>'
          : a.mood === 'NEUTRAL'
            ? '<path d="M-22 -704 Q0 -696 22 -704" stroke="#7a2a2c" stroke-width="6" fill="none" stroke-linecap="round"/>'
            : '<path d="M-22 -696 Q0 -710 22 -696" stroke="#7a2a2c" stroke-width="6" fill="none" stroke-linecap="round"/>';
  const hairColor = look.hair === 'GREY' ? '#b9b3ad' : look.hairColor;
  const beard =
    look.beard === 'FULL'
      ? `<path d="M-90 -764 Q-94 -676 -48 -648 Q0 -626 48 -648 Q94 -676 90 -764 Q80 -716 44 -726 Q0 -738 -44 -726 Q-80 -716 -90 -764Z" fill="${hairColor}"/>`
      : look.beard === 'STUBBLE'
        ? `<path d="M-90 -756 Q-92 -680 -46 -652 Q0 -634 46 -652 Q92 -680 90 -756 Q76 -706 0 -722 Q-76 -706 -90 -756Z" fill="${hairColor}" opacity="0.24"/>`
        : '';
  const moustache =
    look.beard === 'MOUSTACHE' || look.beard === 'FULL'
      ? `<path d="M-36 -714 Q-20 -734 0 -724 Q20 -734 36 -714 Q18 -718 0 -714 Q-18 -718 -36 -714Z" fill="${hairColor}"/>`
      : '';
  const glasses = look.glasses
    ? '<g fill="none" stroke="#33302e" stroke-width="5"><rect x="-64" y="-792" width="52" height="42" rx="14"/><rect x="12" y="-792" width="52" height="42" rx="14"/><path d="M-12 -774 Q0 -782 12 -774"/></g>'
    : '';
  const woman = look.hair === 'BUN' || look.hair === 'LONG';
  return (
    `<ellipse cx="-93" cy="-762" rx="15" ry="22" fill="${skinDark}"/><ellipse cx="93" cy="-762" rx="15" ry="22" fill="${skinDark}"/>` +
    `<path d="M-91 -790 Q-92 -880 0 -882 Q92 -880 91 -790 Q92 -690 48 -658 Q0 -632 -48 -658 Q-92 -690 -91 -790Z" fill="${look.skin}"/>` +
    `<path d="M40 -876 Q92 -870 91 -790 Q92 -690 48 -658 Q24 -646 6 -643 Q70 -690 66 -790 Q64 -850 40 -876Z" fill="${skinDark}" opacity="0.28"/>` +
    beard +
    `<circle cx="-54" cy="-728" r="17" fill="#e8636b" opacity="${happy ? 0.28 : 0.12}"/><circle cx="54" cy="-728" r="17" fill="#e8636b" opacity="${happy ? 0.28 : 0.12}"/>` +
    eye(-38) +
    eye(38) +
    browLine(-38, 1) +
    browLine(38, -1) +
    `<path d="M-3 -764 Q-12 -738 -8 -732 Q0 -727 9 -732" stroke="${skinDark}" stroke-width="6" fill="none" stroke-linecap="round"/>` +
    mouth +
    moustache +
    glasses +
    (woman
      ? `<circle cx="-94" cy="-734" r="8" fill="${look.accent}"/><circle cx="94" cy="-734" r="8" fill="${look.accent}"/>${look.outfit === 'SAREE' ? '<circle cx="0" cy="-816" r="6.5" fill="#c2182f"/>' : ''}`
      : '')
  );
}

function clothes(look: MktLook): string {
  const c = look.color;
  const d = shade(c, -0.18);
  const body = `<path d="M-128 -600 Q-120 -642 -52 -652 L52 -652 Q120 -642 128 -600 L112 -300 Q0 -280 -112 -300Z" fill="${c}"/><path d="M52 -652 Q120 -642 128 -600 L112 -300 Q84 -292 60 -290 Q92 -470 52 -652Z" fill="${d}" opacity="0.6"/>`;
  const by: Record<MktLook['outfit'], string> = {
    SHIRT: `<path d="M-50 -654 L0 -592 L50 -654 L34 -668 L0 -628 L-34 -668Z" fill="${shade(c, 0.3)}"/><path d="M0 -590 L0 -296" stroke="${d}" stroke-width="5"/>${[-560, -500, -440, -380].map((y) => `<circle cx="0" cy="${y}" r="5" fill="${shade(c, 0.55)}"/>`).join('')}<rect x="40" y="-560" width="48" height="52" rx="6" fill="${d}" opacity="0.6"/>`,
    TSHIRT: `<path d="M-46 -654 Q0 -606 46 -654 L38 -664 Q0 -626 -38 -664Z" fill="${look.accent}"/><rect x="-108" y="-470" width="216" height="34" fill="${look.accent}" opacity="0.85"/>`,
    APRON: `<path d="M-50 -654 L0 -600 L50 -654 L34 -668 L0 -632 L-34 -668Z" fill="${shade(c, 0.35)}"/><path d="M-74 -560 L74 -560 L104 -296 Q0 -276 -104 -296Z" fill="${look.accent}"/><path d="M-70 -558 L-50 -650 M70 -558 L50 -650" stroke="${look.accent}" stroke-width="13"/><rect x="-46" y="-430" width="92" height="70" rx="8" fill="${shade(look.accent, -0.2)}"/><path d="M-14 -466 L-14 -412 M8 -470 L8 -412" stroke="#d9dde2" stroke-width="7" stroke-linecap="round"/>`,
    KURTA: `<path d="M-112 -300 Q0 -280 112 -300 L122 -170 Q0 -150 -122 -170Z" fill="${c}"/><path d="M-34 -662 Q0 -640 34 -662 L28 -646 Q0 -624 -28 -646Z" fill="${look.accent}"/><path d="M0 -632 L0 -480" stroke="${look.accent}" stroke-width="12"/>${[-610, -570, -530].map((y) => `<circle cx="0" cy="${y}" r="5" fill="#fff"/>`).join('')}`,
    SAREE: `<path d="M-112 -300 Q0 -280 112 -300 L132 -20 Q0 0 -132 -20Z" fill="${c}"/><path d="M-120 -330 L30 -656 L104 -640 Q30 -470 -10 -290 Q-60 -286 -112 -300Z" fill="${look.accent}"/><path d="M-120 -330 L30 -656 L46 -652 L-104 -316Z" fill="#f4c95d"/>`,
    BLAZER: `<path d="M-40 -656 L0 -470 L40 -656Z" fill="#fbf7f1"/><path d="M-54 -656 L0 -470 L-20 -440 L-84 -600Z" fill="${d}"/><path d="M54 -656 L0 -470 L20 -440 L84 -600Z" fill="${d}"/><circle cx="4" cy="-408" r="7" fill="${look.accent}"/><circle cx="4" cy="-360" r="7" fill="${look.accent}"/>`,
  };
  return body + by[look.outfit];
}

/** A barber cannot cut thin air: without somebody in the chair he talks instead. */
const staged = (cast: readonly Actor[]): Actor[] =>
  cast.some((c) => c.action === 'SIT')
    ? [...cast]
    : cast.map((c) =>
        c.action === 'CUT' ? { ...c, action: 'TALK' as const } : c,
      );

export function person(
  a: Actor,
  at: { x: number; y: number; s: number },
  m: Moment,
  index = 0,
): string {
  const { look, action } = a;
  const t = m.t + index * 0.7;
  const talking = m.speaker === a.who;
  const p = m.length ? m.t / m.length : 0;
  let x = at.x;
  const walking = action === 'LEAVE' || (action === 'ENTER' && p < 0.45);
  if (action === 'LEAVE') x += ease((p - 0.15) / 0.85) * 900;
  if (action === 'ENTER') x -= (1 - ease(p / 0.45)) * 800;
  const sit = action === 'SIT';
  const breath = Math.sin(t * 1.9) * 3;
  const bob = walking ? -Math.abs(Math.sin(t * 7)) * 14 : 0;
  const skin = look.skin;
  const sleeve =
    look.outfit === 'TSHIRT' || look.outfit === 'SAREE'
      ? skin
      : shade(look.color, -0.09);
  const L: P = [-112, -598];
  const R: P = [112, -598];
  let lh: P = [-150, -318 + breath];
  let rh: P = [150, -318 + breath];
  let front = '';
  const g = talking ? 1 : 0.25;
  if (action === 'TALK' || (talking && action === 'IDLE'))
    rh = [236 + Math.sin(t * 3.1) * 22 * g, -560 + Math.cos(t * 2.4) * 44 * g];
  else if (action === 'PHONE') {
    rh = [58, -500 + Math.sin(t * 1.7) * 3];
    lh = [-34, -470 + breath];
    front = `<g transform="translate(24 -556) rotate(-8)"><rect x="-34" y="-62" width="68" height="124" rx="12" fill="#22252b"/><rect x="-28" y="-54" width="56" height="104" rx="6" fill="#ffe9d6"/><rect x="-21" y="-44" width="42" height="11" rx="5" fill="#f2295c"/><rect x="-21" y="-26" width="42" height="9" rx="4" fill="#f0b48e"/><rect x="-21" y="-11" width="30" height="9" rx="4" fill="#f0b48e"/><circle cx="0" cy="28" r="11" fill="#2fa66a"/></g>`;
  } else if (action === 'CUT') {
    const snip = Math.abs(Math.sin(t * 9)) * 11;
    rh = [-150 + Math.sin(t * 2) * 12, -640 + Math.cos(t * 2.6) * 12];
    lh = [-210 + Math.sin(t * 1.6) * 8, -560];
    front = `<g transform="translate(${r1(rh[0] - 16)} ${r1(rh[1])})" stroke="#dfe4ea" stroke-width="8" stroke-linecap="round" fill="none"><path d="M0 0 L-74 ${r1(-10 - snip)} M0 0 L-74 ${r1(-10 + snip)}"/><circle cx="16" cy="-12" r="12"/><circle cx="16" cy="14" r="12"/></g><rect x="${r1(lh[0] - 62)}" y="${r1(lh[1] - 12)}" width="70" height="14" rx="4" fill="#2c2f36"/>`;
  } else if (action === 'WAIT') {
    lh = [66, -462 + breath];
    rh = [-66, -430 + breath];
  } else if (action === 'WAVE') rh = [206 + Math.sin(t * 8) * 26, -806];
  else if (action === 'THINK') {
    rh = [44, -640];
    lh = [40, -430];
  } else if (action === 'POINT') rh = [330, -640 + Math.sin(t * 2.4) * 8];
  else if (action === 'CHEER') {
    const up = Math.abs(Math.sin(t * 5)) * 22;
    rh = [196, -838 - up];
    lh = [-196, -838 - up];
  } else if (action === 'BOOK') {
    rh = [92, -432 + breath];
    lh = [-92, -432 + breath];
    front = `<g transform="translate(0 ${r1(-452 + breath)})"><path d="M-104 -48 Q-52 -66 0 -46 Q52 -66 104 -48 L104 48 Q52 32 0 50 Q-52 32 -104 48Z" fill="#7a3b2a"/><path d="M-94 -46 Q-48 -60 0 -40 Q48 -60 94 -46 L94 38 Q48 24 0 42 Q-48 24 -94 38Z" fill="#fdf6e8"/><path d="M-80 -30 L-14 -26 M-80 -12 L-14 -8 M-80 6 L-14 10 M14 -26 L80 -30 M14 -8 L80 -12 M14 10 L62 7" stroke="#b9a78d" stroke-width="4"/></g>`;
  }
  if (walking) {
    lh = [-120 + Math.sin(t * 7) * 60, -350];
    rh = [120 - Math.sin(t * 7) * 60, -350];
  }
  const legs = (() => {
    const pants =
      look.outfit === 'BLAZER' ? shade(look.color, -0.1) : '#39414f';
    if (sit)
      return (
        limb(
          [
            [-58, -300],
            [-96, -186],
            [-88, -48],
          ],
          74,
          pants,
        ) +
        limb(
          [
            [58, -300],
            [96, -186],
            [88, -48],
          ],
          74,
          pants,
        ) +
        '<path d="M-126 -8 q0 -30 34 -30 q48 2 54 30Z M126 -8 q0 -30 -34 -30 q-48 2 -54 30Z" fill="#26201d"/>'
      );
    if (look.outfit === 'SAREE')
      return `<ellipse cx="-44" cy="-8" rx="36" ry="15" fill="${shade(skin, -0.2)}"/><ellipse cx="44" cy="-8" rx="36" ry="15" fill="${shade(skin, -0.2)}"/>`;
    const w = walking ? Math.sin(t * 7) * 66 : 0;
    const one = (sx: number, dx: number) =>
      limb(
        [
          [sx, -310],
          [sx + dx * 0.5, -160],
          [sx + dx, -50],
        ],
        78,
        pants,
      ) +
      `<path d="M${r1(sx + dx - 34)} -6 q0 -30 34 -30 q48 2 54 30Z" fill="#26201d"/>`;
    return one(-52, w) + one(52, -w);
  })();
  const drawArm = (s: P, h: P, side: number) => {
    const q = arm(s, h, side);
    const short = sleeve === skin;
    return (
      limb(q, 50, short ? skin : sleeve) +
      (short
        ? limb(
            [q[0], [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]],
            60,
            look.color,
          )
        : '') +
      `<circle cx="${r1(h[0])}" cy="${r1(h[1])}" r="29" fill="${skin}"/>`
    );
  };
  const tilt =
    action === 'PHONE'
      ? 5
      : talking
        ? Math.sin(t * 2.6) * 2.4
        : Math.sin(t * 0.9) * 1.2;
  const nod = talking ? Math.sin(t * 5.2) * 3 : 0;
  const hair = look.hair === 'GREY' ? '#b9b3ad' : look.hairColor;
  const head = `<g transform="translate(0 ${r1(breath * 0.6 + nod)}) rotate(${r1(tilt)} 0 -660)"><g fill="${shade(hair, -0.12)}">${HAIR_BACK[look.hair] ?? ''}</g>${face(a, m, index)}<g fill="${hair}">${HAIR_FRONT[look.hair] ?? ''}</g></g>`;
  const neck = `<path d="M-38 -690 L38 -690 L46 -636 Q0 -600 -46 -636Z" fill="${shade(skin, -0.16)}"/>`;
  const cape = `<path d="M-60 -652 Q0 -626 60 -652 Q150 -620 176 -330 Q184 -230 150 -196 Q0 -166 -150 -196 Q-184 -230 -176 -330 Q-150 -620 -60 -652Z" fill="#f7f4ef"/><path d="M60 -652 Q150 -620 176 -330 Q184 -230 150 -196 Q120 -190 92 -186 Q138 -420 60 -652Z" fill="#dcd6cd"/><path d="M-52 -654 Q0 -628 52 -654 L48 -638 Q0 -612 -48 -638Z" fill="#f2295c"/>`;
  const upper = sit
    ? neck + cape
    : action === 'WAIT'
      ? neck + clothes(look) + drawArm(R, rh, -1) + drawArm(L, lh, 1)
      : drawArm(L, lh, lh[1] < -700 ? -1 : 1) +
        neck +
        clothes(look) +
        drawArm(R, rh, rh[1] < -700 || (rh[0] > 190 && rh[1] < -480) ? 1 : -1) +
        (['PHONE', 'BOOK', 'THINK', 'CUT'].includes(action)
          ? drawArm(L, lh, 1)
          : '');
  const isHandFront = action === 'THINK';
  return `<g transform="translate(${r1(x)} ${r1(at.y + bob)}) scale(${at.s})">${sit ? '' : '<ellipse cx="0" cy="0" rx="150" ry="20" fill="#000" opacity="0.16"/>'}${legs}${isHandFront ? upper.replace(drawArm(R, rh, -1), '') : upper}${head}${isHandFront ? drawArm(R, rh, -1) : ''}${front}</g>`;
}

// ---------- Sets ----------

const X0 = -660;
const W = 2400;
const FLOOR = 1430;
const rect = (
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  more = '',
) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
const bottles = (x: number, y: number, seed: number, n = 5) =>
  Array.from({ length: n }, (_, i) => {
    const h = 52 + ((seed * 31 + i * 47) % 44);
    const c = [
      '#f2295c',
      '#ff7a3d',
      '#2c8c99',
      '#f4c95d',
      '#7b5ea7',
      '#e9ecef',
    ][(seed + i * 2) % 6];
    return (
      rect(x + i * 46, y - h, 32, h, c, 'rx="7"') +
      rect(x + i * 46 + 9, y - h - 15, 14, 17, '#3a3f49', 'rx="3"') +
      rect(x + i * 46 + 5, y - h + 18, 22, 16, '#fff', 'opacity="0.7" rx="3"')
    );
  }).join('');
const mirror = (x: number, y: number, w: number, h: number, frame: string) =>
  rect(x - 16, y - 16, w + 32, h + 32, frame, 'rx="34"') +
  rect(x, y, w, h, 'url(#glass)', 'rx="22"') +
  `<path d="M${x + w * 0.16} ${y + h * 0.9} L${x + w * 0.52} ${y + h * 0.08} L${x + w * 0.7} ${y + h * 0.08} L${x + w * 0.34} ${y + h * 0.9}Z" fill="#fff" opacity="0.26"/>`;
const chair = (x: number, y: number, c: string) =>
  `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="0" rx="130" ry="20" fill="#000" opacity="0.18"/><rect x="-22" y="-150" width="44" height="140" fill="#b9c0c9"/><ellipse cx="0" cy="-10" rx="96" ry="18" fill="#8f98a3"/><rect x="-130" y="-560" width="260" height="330" rx="46" fill="${c}"/><rect x="-104" y="-530" width="208" height="270" rx="34" fill="${shade(c, 0.14)}"/><rect x="-150" y="-262" width="300" height="104" rx="34" fill="${shade(c, -0.14)}"/><rect x="-172" y="-382" width="42" height="150" rx="20" fill="#3a3f49"/><rect x="130" y="-382" width="42" height="150" rx="20" fill="#3a3f49"/></g>`;
const plant = (x: number, y: number) =>
  `<g transform="translate(${x} ${y})"><path d="M0 -120 Q-90 -250 -70 -330 Q-10 -270 0 -120 Q10 -300 80 -350 Q92 -240 0 -120 Q-6 -330 6 -400 Q42 -300 0 -120" fill="#3f8f63"/><path d="M-62 -130 L62 -130 L46 0 L-46 0Z" fill="#c96a3f"/><rect x="-70" y="-146" width="140" height="30" rx="8" fill="#d97b4d"/></g>`;
const lamp = (x: number, y: number, on: boolean) =>
  `<path d="M${x} ${-20} L${x} ${y - 60}" stroke="#4a4038" stroke-width="7"/><path d="M${x - 70} ${y} Q${x - 60} ${y - 70} ${x} ${y - 74} Q${x + 60} ${y - 70} ${x + 70} ${y}Z" fill="#ff9d5c"/>${on ? `<path d="M${x - 70} ${y} L${x - 260} ${y + 760} L${x + 260} ${y + 760} L${x + 70} ${y}Z" fill="#ffe1a8" opacity="0.13"/>` : ''}<circle cx="${x}" cy="${y + 4}" r="18" fill="#fff4d2"/>`;
const tiles = (a: string, b: string) => {
  let s = rect(X0, FLOOR, W, 520, a);
  for (let row = 0; row < 4; row++) {
    const y = FLOOR + [0, 60, 150, 290][row];
    const h = [60, 90, 140, 220][row];
    const w = [150, 180, 220, 280][row];
    for (let i = 0; i * w * 2 < W + w * 2; i++)
      s += rect(
        r1(X0 + i * w * 2 + (row % 2) * w),
        y,
        w,
        h,
        b,
        'opacity="0.5"',
      );
  }
  return s;
};

const SETS: Record<MktScene['set'], (night: boolean) => string> = {
  SHOP: (n) =>
    rect(X0, 0, W, FLOOR, '#f6dfc3') +
    rect(X0, 980, W, FLOOR - 980, '#2c7f86') +
    rect(X0, 964, W, 22, '#f4c95d') +
    tiles('#d9c3a5', '#b99a78') +
    mirror(-420, 330, 330, 520, '#8a4b32') +
    mirror(110, 330, 360, 520, '#8a4b32') +
    mirror(610, 330, 360, 520, '#8a4b32') +
    mirror(1110, 330, 330, 520, '#8a4b32') +
    rect(X0, 900, W, 30, '#8a4b32') +
    bottles(-390, 900, 2, 6) +
    bottles(120, 900, 1, 7) +
    bottles(640, 900, 4, 6) +
    bottles(1140, 900, 3, 5) +
    `<g transform="translate(-20 520)"><rect x="-26" y="-140" width="52" height="280" rx="18" fill="#fff"/><path d="M-26 -90 L26 -130 L26 -88 L-26 -48Z M-26 10 L26 -30 L26 12 L-26 52Z" fill="#e23b4e"/><path d="M-26 -40 L26 -80 L26 -38 L-26 2Z M-26 60 L26 20 L26 62 L-26 102Z" fill="#2f6fb2"/><rect x="-34" y="-160" width="68" height="28" rx="10" fill="#c7ccd3"/><rect x="-34" y="132" width="68" height="28" rx="10" fill="#c7ccd3"/></g>` +
    lamp(300, 190, n) +
    lamp(800, 190, n) +
    chair(-330, 1510, '#9d2f3f') +
    chair(1330, 1510, '#9d2f3f') +
    plant(1560, 1470),
  STREET: (n) =>
    rect(X0, 0, W, FLOOR, n ? '#1e2a4a' : 'url(#sky)') +
    (n
      ? '<circle cx="860" cy="190" r="54" fill="#fdf1cf"/>'
      : '<circle cx="860" cy="200" r="70" fill="#fff3c9"/>') +
    [-620, -260, 1120, 1450]
      .map(
        (x, i) =>
          rect(
            x,
            420 + (i % 2) * 120,
            320,
            1010,
            ['#d99a6c', '#c9826b', '#cfa77a', '#b9786a'][i],
          ) +
          [0, 1, 2]
            .map((k) =>
              rect(
                x + 50 + (k % 2) * 130,
                520 + k * 190 + (i % 2) * 120,
                84,
                110,
                n ? '#ffd98a' : '#7f9bb0',
                'rx="6"',
              ),
            )
            .join(''),
      )
      .join('') +
    rect(60, 380, 960, 1050, '#f2d3ae') +
    rect(60, 380, 960, 170, '#a83246') +
    rect(90, 404, 900, 122, '#f2295c', 'rx="14"') +
    '<g transform="translate(540 465)" stroke="#fff" stroke-width="11" stroke-linecap="round" fill="none"><path d="M-20 -8 L-130 -38 M-20 8 L-130 38"/><circle cx="4" cy="-20" r="17"/><circle cx="4" cy="20" r="17"/><path d="M70 -26 L190 -26 M78 -20 L78 26 M100 -20 L100 26 M122 -20 L122 26 M144 -20 L144 26 M166 -20 L166 26"/></g>' +
    `<path d="${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `M${60 + i * 120} 550 h120 l0 90 q-60 50 -120 0Z`).join(' ')}" fill="#ff7a3d"/><path d="${[1, 3, 5, 7].map((i) => `M${60 + i * 120} 550 h120 l0 90 q-60 50 -120 0Z`).join(' ')}" fill="#fff4e6"/>` +
    rect(130, 720, 480, 600, n ? '#ffe2a6' : '#a9cbd2', 'rx="10"') +
    rect(150, 740, 440, 560, n ? '#ffedc4' : '#c4dfe3') +
    `<path d="M190 1290 L330 750 L400 750 L260 1290Z" fill="#fff" opacity="0.35"/>` +
    rect(680, 720, 270, 710, '#8a4b32', 'rx="8"') +
    rect(706, 748, 218, 420, n ? '#ffe2a6' : '#a9cbd2') +
    '<circle cx="900" cy="1240" r="15" fill="#f4c95d"/>' +
    rect(X0, FLOOR, W, 60, '#b7aa9b') +
    rect(X0, FLOOR + 60, W, 460, '#5b5f69') +
    [-500, -100, 300, 700, 1100, 1500]
      .map((x) => rect(x, 1720, 210, 20, '#f0e6d2', 'opacity="0.7"'))
      .join('') +
    plant(1070, 1460) +
    plant(10, 1460),
  COUNTER: (n) =>
    rect(X0, 0, W, FLOOR, '#f3e3d3') +
    rect(X0, 0, W, 260, '#e6cdb5') +
    tiles('#cfb79c', '#b0927a') +
    rect(-560, 380, 520, 560, '#8a5a41', 'rx="16"') +
    [470, 640, 810]
      .map(
        (y, i) =>
          rect(-530, y, 460, 18, '#6f4531') + bottles(-510, y, i + 2, 9),
      )
      .join('') +
    `<g transform="translate(540 470)"><circle r="150" fill="#fff" opacity="0.9"/><circle r="150" fill="none" stroke="#ff7a3d" stroke-width="16"/><path d="M-60 40 Q-20 -90 70 -60 Q20 -40 30 60 Q-10 20 -60 40Z" fill="#f2295c"/></g>` +
    rect(1080, 340, 460, 620, '#c9e0e3', 'rx="18"') +
    rect(1300, 340, 14, 620, '#fff') +
    lamp(180, 210, n) +
    lamp(900, 210, n) +
    plant(1640, 1470),
  PARLOUR: (n) =>
    rect(X0, 0, W, FLOOR, '#f8d9d8') +
    rect(X0, 1040, W, FLOOR - 1040, '#e9b3b8') +
    rect(X0, 1030, W, 14, '#fff') +
    tiles('#eee0da', '#d9bfbb') +
    [-330, 270, 810, 1390]
      .map(
        (x) =>
          `<circle cx="${x}" cy="600" r="222" fill="#d08a6b"/><circle cx="${x}" cy="600" r="200" fill="url(#glass)"/>${Array.from({ length: 10 }, (_, i) => `<circle cx="${r1(x + Math.cos((i * Math.PI) / 5) * 211)}" cy="${r1(600 + Math.sin((i * Math.PI) / 5) * 211)}" r="13" fill="#fff6da"/>`).join('')}`,
      )
      .join('') +
    rect(X0, 900, W, 34, '#b96f5a') +
    bottles(-460, 900, 3, 6) +
    bottles(150, 900, 5, 6) +
    bottles(700, 900, 2, 6) +
    lamp(540, 170, n) +
    chair(-380, 1510, '#c65b7c') +
    chair(1440, 1510, '#c65b7c') +
    plant(1680, 1470),
  SPA: (n) =>
    rect(X0, 0, W, FLOOR, '#dfe8dc') +
    rect(X0, 0, W, FLOOR, '#8fae92', 'opacity="0.25"') +
    [-560, -300, 1180, 1440]
      .map(
        (x) =>
          rect(x, 240, 180, 1190, '#c7a27c') +
          rect(x + 14, 260, 152, 1150, '#d9b993'),
      )
      .join('') +
    tiles('#cbb594', '#b39a78') +
    `<rect x="170" y="1080" width="740" height="150" rx="40" fill="#fbf7ef"/><rect x="200" y="1220" width="40" height="230" fill="#9c7552"/><rect x="840" y="1220" width="40" height="230" fill="#9c7552"/><rect x="190" y="1010" width="210" height="90" rx="40" fill="#fff"/>` +
    [330, 450, 760]
      .map(
        (x, i) =>
          `<g transform="translate(${x} ${820 + (i % 2) * 20})"><rect x="-26" y="0" width="52" height="${90 - (i % 2) * 20}" rx="8" fill="#fff8ec"/><path d="M0 -34 Q16 -10 0 2 Q-16 -10 0 -34" fill="#ffb347"/></g>`,
      )
      .join('') +
    rect(250, 910, 600, 24, '#9c7552') +
    lamp(540, 200, n) +
    plant(60, 1470) +
    plant(1030, 1470),
  HOME: (n) =>
    rect(X0, 0, W, FLOOR, n ? '#c98f63' : '#f1d2a9') +
    rect(X0, FLOOR, W, 500, '#8f5a3f') +
    rect(-120, 330, 330, 440, '#6f4531', 'rx="10"') +
    rect(-96, 354, 282, 392, n ? '#22315a' : '#bfe0ea') +
    rect(38, 354, 14, 392, '#6f4531') +
    rect(420, 380, 260, 200, '#7a4a35', 'rx="8"') +
    rect(440, 400, 220, 160, '#f7ead2') +
    `<circle cx="520" cy="470" r="30" fill="#c98f63"/><circle cx="590" cy="476" r="26" fill="#a86f4d"/><path d="M480 560 Q520 500 560 560 M556 560 Q590 506 626 560" fill="#5c7f9c"/>` +
    rect(760, 300, 220, 640, '#7a4a35', 'rx="8"') +
    [380, 520, 660, 800]
      .map(
        (y, i) =>
          rect(780, y, 180, 12, '#5d3726') +
          rect(792 + i * 12, y - 70, 26, 70, '#f2295c') +
          rect(826 + i * 12, y - 84, 24, 84, '#2c8c99') +
          rect(858 + i * 12, y - 62, 28, 62, '#f4c95d'),
      )
      .join('') +
    `<rect x="60" y="1010" width="960" height="330" rx="70" fill="#4c7a78"/><rect x="0" y="1130" width="150" height="300" rx="56" fill="#3f6866"/><rect x="930" y="1130" width="150" height="300" rx="56" fill="#3f6866"/><rect x="120" y="1220" width="840" height="150" rx="40" fill="#5b8f8c"/>` +
    lamp(1220, 300, n) +
    plant(-260, 1470),
  OFFICE: (n) =>
    rect(X0, 0, W, FLOOR, '#e9eef0') +
    rect(X0, 1060, W, FLOOR - 1060, '#cfd9dc') +
    tiles('#d3cabd', '#bbb0a0') +
    rect(80, 320, 920, 520, '#fff', 'rx="24"') +
    `<path d="M170 720 L330 640 L480 670 L640 540 L800 580 L910 430" fill="none" stroke="#f2295c" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>${[
      [170, 720],
      [330, 640],
      [480, 670],
      [640, 540],
      [800, 580],
      [910, 430],
    ]
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="15" fill="#ff7a3d"/>`)
      .join('')}` +
    rect(-520, 320, 420, 700, '#b9d3dc', 'rx="16"') +
    rect(1180, 320, 420, 700, '#b9d3dc', 'rx="16"') +
    lamp(300, 180, n) +
    lamp(800, 180, n) +
    plant(1080, 1470) +
    plant(-40, 1470),
};

function props(
  s: MktScene,
  m: Moment,
  ex: Extras,
  /** The right edge of what the camera sees at its tightest. */
  edge: number,
): { back: string; front: string } {
  let back = '';
  let front = '';
  const { t } = m;
  for (const p of s.props) {
    if (p === 'CLOCK') {
      const a = t * 150;
      back += `<g transform="translate(540 250)"><circle r="104" fill="#fff"/><circle r="104" fill="none" stroke="#3a3f49" stroke-width="14"/>${Array.from({ length: 12 }, (_, i) => `<path d="M0 -84 L0 -72" stroke="#3a3f49" stroke-width="6" transform="rotate(${i * 30})"/>`).join('')}<path d="M0 0 L0 -48" stroke="#3a3f49" stroke-width="11" stroke-linecap="round" transform="rotate(${r1(200 + a / 12)})"/><path d="M0 0 L0 -74" stroke="#f2295c" stroke-width="8" stroke-linecap="round" transform="rotate(${r1(a)})"/><circle r="9" fill="#3a3f49"/></g>`;
    } else if (p === 'QUEUE') {
      const looks: MktLook[] = [
        {
          skin: '#c58c63',
          hairColor: '#2a1d18',
          hair: 'SHORT',
          beard: 'STUBBLE',
          outfit: 'TSHIRT',
          color: '#6c8bb0',
          accent: '#e9ecef',
          glasses: false,
        },
        {
          skin: '#a9714a',
          hairColor: '#1f1714',
          hair: 'CURLY',
          beard: 'NONE',
          outfit: 'SHIRT',
          color: '#b8925c',
          accent: '#ffffff',
          glasses: true,
        },
        {
          skin: '#d6a27a',
          hairColor: '#2f211a',
          hair: 'SIDE',
          beard: 'MOUSTACHE',
          outfit: 'KURTA',
          color: '#8aa07a',
          accent: '#f4c95d',
          glasses: false,
        },
      ];
      const mood: Actor['mood'][] = ['ANNOYED', 'TIRED', 'ANNOYED'];
      const spots = s.cast.length > 1 ? [-80, 540, 1160] : [130, 900, 1170];
      back += `<g opacity="0.96">${looks.map((look, i) => person({ who: `extra-${i}`, look, mood: mood[i], action: i === 1 ? 'PHONE' : 'WAIT' }, { x: spots[i], y: 1410, s: 0.78 }, { ...m, speaker: null }, i + 5)).join('')}</g>`;
    } else if (p === 'CALLS') {
      const k = Math.sin(t * 42) * (t % 1.4 < 0.8 ? 7 : 0);
      front += `<g transform="translate(770 1290) rotate(${r1(k + 10)})"><rect x="-64" y="-120" width="128" height="236" rx="24" fill="#22252b"/><rect x="-54" y="-104" width="108" height="200" rx="14" fill="#2f3b5c"/><circle cx="0" cy="-40" r="28" fill="#9fb4d8"/><circle cx="-24" cy="56" r="18" fill="#e23b4e"/><circle cx="24" cy="56" r="18" fill="#2fa66a"/></g>${[1, 2, 3].map((i) => `<path d="M${800 + i * 34} ${1130 - i * 20} q34 34 24 84" fill="none" stroke="#f2295c" stroke-width="10" stroke-linecap="round" opacity="${r1(Math.max(0, Math.sin(t * 9 - i)))}"/>`).join('')}`;
    } else if (p === 'REGISTER')
      front += `<g transform="translate(300 1370) rotate(-5)"><rect x="-190" y="-30" width="380" height="190" rx="12" fill="#7a2f2a"/><path d="M-176 -20 Q-90 -44 0 -14 Q90 -44 176 -20 L176 136 Q90 112 0 142 Q-90 112 -176 136Z" fill="#fdf6e8"/>${[0, 1, 2, 3, 4].map((i) => `<path d="M-156 ${8 + i * 24} q70 -16 136 6 M20 ${14 + i * 24} q70 -22 136 -6" stroke="${i % 2 ? '#7f93b8' : '#c77'}" stroke-width="5" fill="none"/>`).join('')}</g>`;
    else if (p === 'QR' && ex.qr) {
      const n = ex.qr.size;
      const c = 210 / n;
      let d = '';
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++)
          if (ex.qr.dark(x, y))
            d += `M${r1(x * c)} ${r1(y * c)}h${r1(c + 0.3)}v${r1(c + 0.3)}h-${r1(c + 0.3)}z`;
      // Whole and readable in a close picture too: smaller, and never cut by the edge.
      const near = edge < 980;
      const k = near ? 0.72 : 1;
      front += `<g transform="translate(${r1(Math.min(810, edge - 165 * k))} ${near ? 1150 : 1130}) scale(${k})"><path d="M-150 330 L150 330 L120 280 L-120 280Z" fill="#6f4531"/><rect x="-145" y="-40" width="290" height="330" rx="22" fill="#fff"/><rect x="-145" y="-40" width="290" height="62" rx="22" fill="#f2295c"/><rect x="-145" y="0" width="290" height="24" fill="#f2295c"/><g transform="translate(-105 50)" fill="#141414"><path d="${d}"/></g></g>`;
    } else if (p === 'DIYAS')
      front += [60, 240, 420, 600, 780, 960]
        .map(
          (x, i) =>
            `<g transform="translate(${x} 1500)"><circle cy="-44" r="${r1(52 + Math.sin(t * 7 + i) * 6)}" fill="#ffd27a" opacity="0.35"/><path d="M0 ${r1(-78 - Math.sin(t * 9 + i * 2) * 6)} Q18 -42 0 -26 Q-18 -42 0 -78" fill="#ffb02e"/><path d="M-50 -28 Q0 -8 50 -28 Q40 20 0 22 Q-40 20 -50 -28Z" fill="#b4532f"/></g>`,
        )
        .join('');
    else if (p === 'COINS')
      front += [0, 1, 2, 3]
        .map(
          (i) =>
            `<g transform="translate(${800 + (i % 2) * 90} ${1400 - Math.floor(i / 2) * 30})"><ellipse rx="52" ry="20" fill="#d99a2b"/><ellipse cy="-9" rx="52" ry="20" fill="#f4c95d"/></g>`,
        )
        .join('');
    else if (p === 'CALENDAR')
      back += `<g transform="translate(540 330)"><rect x="-150" y="-130" width="300" height="290" rx="20" fill="#fff"/><rect x="-150" y="-130" width="300" height="72" rx="20" fill="#f2295c"/>${Array.from({ length: 20 }, (_, i) => rect(-126 + (i % 5) * 54, -36 + Math.floor(i / 5) * 46, 36, 30, i <= Math.floor(t * 5) ? '#ff7a3d' : '#ece6de', 'rx="6"')).join('')}</g>`;
    else if (p === 'BUBBLES')
      front += [
        [200, 560],
        [850, 500],
        [170, 760],
        [880, 720],
      ]
        .map(([x, y], i) => {
          const k = ease((t - i * 0.35) * 4);
          return k
            ? `<g transform="translate(${x} ${y}) scale(${r1(k * 10) / 10})"><rect x="-96" y="-54" width="192" height="100" rx="34" fill="#fff"/><path d="M-30 40 L-54 78 L6 44Z" fill="#fff"/>${[-46, 0, 46].map((d) => `<circle cx="${d}" cy="-4" r="13" fill="#f2295c"/>`).join('')}</g>`
            : '';
        })
        .join('');
  }
  return { back, front };
}

const DEFS =
  '<defs><linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dff0f2"/><stop offset="1" stop-color="#a9cdd3"/></linearGradient><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd0ea"/><stop offset="1" stop-color="#fde9c9"/></linearGradient><linearGradient id="brand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f2295c"/><stop offset="1" stop-color="#ff7a3d"/></linearGradient><linearGradient id="deep" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a1420"/><stop offset="1" stop-color="#12101a"/></linearGradient><linearGradient id="fall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.34"/><stop offset="0.3" stop-color="#000" stop-opacity="0"/><stop offset="0.62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/></linearGradient></defs>';

/** Where each person stands, for one to four people. A customer in the chair is in front of the barber. */
export function places(
  cast: readonly Actor[],
): Array<{ x: number; y: number; s: number }> {
  const chairAt = cast.findIndex((c) => c.action === 'SIT');
  if (chairAt >= 0 && cast.some((c) => c.action === 'CUT'))
    return cast.map((c, i) =>
      i === chairAt
        ? { x: 400, y: 1530, s: 0.96 }
        : c.action === 'CUT'
          ? { x: 700, y: 1500, s: 1.06 }
          : { x: 130 + i * 60, y: 1470, s: 0.9 },
    );
  const x = [[540], [320, 770], [215, 540, 870], [150, 410, 670, 930]][
    Math.max(0, cast.length - 1)
  ] ?? [540];
  return cast.map((_, i) => ({
    x: x[i],
    y: 1500,
    s: cast.length > 2 ? 0.92 : 1.06,
  }));
}

const HEADS = 540;
/** The part of the stage the camera sees. */
export function camera(
  s: MktScene,
  cast: readonly Actor[],
  m: Moment,
  size: { width: number; height: number },
): { x: number; y: number; w: number; h: number } {
  const ratio = size.width / size.height;
  const p = ease(m.length ? m.t / m.length : 0);
  let zoom = s.shot === 'WIDE' ? 1 : s.shot === 'MEDIUM' ? 1.24 : 1.72;
  if (cast.length > 2) zoom = Math.min(zoom, 1.06);
  else if (cast.length === 2) zoom = Math.min(zoom, 1.22);
  if (s.move === 'PUSH') zoom *= 1 + 0.09 * p;
  if (s.move === 'PULL') zoom *= 1.1 - 0.1 * p;
  // A wide video sees less height, a tall one the whole stage.
  const h =
    (ratio > 1.4 ? 1420 : ratio > 0.95 ? 1240 : ratio > 0.7 ? 1450 : 1920) /
    zoom;
  const w = h * ratio;
  const spots = places(cast);
  const target =
    s.shot === 'CLOSE' && cast.length
      ? spots[
          Math.max(
            0,
            cast.findIndex((c) => c.who === m.speaker),
          )
        ].x
      : cast.length === 1
        ? spots[0].x
        : 540;
  let cx = s.shot === 'CLOSE' ? target : 540 + (target - 540) * 0.5;
  // Faces sit in the upper middle, above the subtitles.
  let cy =
    (s.shot === 'CLOSE' ? 860 : s.shot === 'MEDIUM' ? 960 : 960) +
    (ratio > 0.7 ? 20 : 0);
  if (s.move === 'PAN_LEFT') cx += 50 - 100 * p;
  if (s.move === 'PAN_RIGHT') cx += -50 + 100 * p;
  if (s.move === 'HANDHELD') {
    cx += Math.sin(m.t * 1.7) * 9;
    cy += Math.cos(m.t * 2.3) * 7;
  }
  // Big words take the top third: heads (they start at about 540) stay below them.
  const top = s.words ? Math.min(cy - h / 2, HEADS - 0.33 * h) : cy - h / 2;
  const y = Math.max(0, Math.min(1920 - h, top));
  return { x: cx - w / 2, y, w, h };
}

/** One frame of a scene as SVG, without any words. */
export function drawScene(
  s: MktScene,
  people0: readonly Actor[],
  m: Moment,
  size: { width: number; height: number },
  ex: Extras = {},
): string {
  const open = (v: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="${v}" preserveAspectRatio="xMidYMid slice">${DEFS}`;
  const cast = staged(people0);
  const { width: SW, height: SH } = size;
  const p = ease(m.length ? m.t / m.length : 0);
  if (s.kind === 'CARD') {
    const a = m.t * 14;
    return `${open(`0 0 ${SW} ${SH}`)}${rect(0, 0, SW, SH, 'url(#deep)')}<circle cx="${r1(SW * 0.9)}" cy="${r1(SH * 0.12 + Math.sin(m.t) * 14)}" r="${r1(SW * 0.42)}" fill="#f2295c" opacity="0.28"/><circle cx="${r1(SW * 0.05)}" cy="${r1(SH * 0.88)}" r="${r1(SW * 0.5)}" fill="#ff7a3d" opacity="0.2"/><g transform="translate(${r1(SW * 0.9)} ${r1(SH * 0.12)}) rotate(${r1(a)})" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="4"><circle r="${r1(SW * 0.3)}" stroke-dasharray="26 22"/></g></svg>`;
  }
  if ((s.kind === 'PHOTO' || s.kind === 'CLIP') && ex.picture) {
    const { href, width: w, height: h } = ex.picture;
    const z =
      (s.move === 'PULL' ? 1.12 - 0.1 * p : 1.02 + 0.1 * p) *
      Math.max(SW / w, SH / h);
    const dx =
      s.move === 'PAN_LEFT' ? 0.5 - p : s.move === 'PAN_RIGHT' ? p - 0.5 : 0;
    const [iw, ih] = [w * z, h * z];
    return `${open(`0 0 ${SW} ${SH}`)}<image href="${href}" x="${r1((SW - iw) / 2 + dx * Math.min(80, Math.max(0, iw - SW)))}" y="${r1((SH - ih) / 2)}" width="${r1(iw)}" height="${r1(ih)}" preserveAspectRatio="none"/>${rect(0, 0, SW, SH, 'url(#fall)')}</svg>`;
  }
  if (s.kind === 'SCREEN' && ex.picture) {
    // The real app screen, untouched, inside a drawn phone. It scrolls when it is longer than the phone.
    const ph = SH * (SH > SW ? 0.6 : 0.8);
    const pw = ph * 0.485;
    const ih = pw * (ex.picture.height / ex.picture.width);
    const top =
      SH * (SH > SW || s.words ? 0.2 : 0.1) + (1 - ease(m.t * 2.2)) * SH * 0.5;
    const x = (SW - pw) / 2;
    const scroll = Math.max(0, ih - ph) * ease((p - 0.25) / 0.6);
    return `${open(`0 0 ${SW} ${SH}`)}${rect(0, 0, SW, SH, 'url(#brand)')}<circle cx="${r1(SW / 2)}" cy="${r1(SH * 0.46)}" r="${r1(SW * 0.55 + Math.sin(m.t * 2) * 8)}" fill="#fff" opacity="0.13"/><clipPath id="glassy"><rect x="${r1(x)}" y="${r1(top)}" width="${r1(pw)}" height="${r1(ph)}" rx="42"/></clipPath><rect x="${r1(x - 20)}" y="${r1(top - 6)}" width="${r1(pw + 40)}" height="${r1(ph + 40)}" rx="62" fill="#000" opacity="0.2"/><rect x="${r1(x - 16)}" y="${r1(top - 16)}" width="${r1(pw + 32)}" height="${r1(ph + 32)}" rx="56" fill="#1b1d22"/><g clip-path="url(#glassy)">${rect(r1(x), r1(top), r1(pw), r1(ph), '#fff')}<image href="${ex.picture.href}" x="${r1(x)}" y="${r1(top - scroll)}" width="${r1(pw)}" height="${r1(ih)}" preserveAspectRatio="none"/></g></svg>`;
  }
  const v = camera(s, cast, m, size);
  const night = s.time !== 'DAY';
  const spots = places(cast);
  const edge = Math.min(
    ...[0, m.length].map((t) => {
      const c = camera(s, cast, { ...m, t }, size);
      return c.x + c.w;
    }),
  );
  const things = props(s, m, ex, edge);
  const order = cast.map((c, i) => i).sort((a, b) => spots[a].y - spots[b].y);
  const seat = cast.findIndex((c) => c.action === 'SIT');
  const people = order
    .map(
      (i) =>
        (i === seat ? chair(spots[i].x, 1540, '#9d2f3f') : '') +
        person(cast[i], spots[i], m, i),
    )
    .join('');
  const table =
    s.set === 'COUNTER'
      ? `<rect x="${X0}" y="1215" width="${W}" height="34" fill="#a5663f"/><rect x="${X0}" y="1249" width="${W}" height="420" fill="#8a4f30"/>${[-500, -140, 220, 580, 940, 1300].map((x) => rect(x, 1290, 320, 300, '#9b5c39', 'rx="14"')).join('')}`
      : '';
  const tint =
    s.time === 'NIGHT'
      ? rect(X0, 0, W, 1920, '#101a3d', 'opacity="0.34"')
      : s.time === 'EVENING'
        ? rect(X0, 0, W, 1920, '#ff7a3d', 'opacity="0.12"')
        : '';
  const f = (y: number) => r1(y);
  return `${open(`${f(v.x)} ${f(v.y)} ${f(v.w)} ${f(v.h)}`)}${SETS[s.set](night)}${things.back}${tint}${people}${table}${things.front}<rect x="${f(v.x)}" y="${f(v.y)}" width="${f(v.w)}" height="${f(v.h)}" fill="url(#fall)" opacity="0.75"/></svg>`;
}
