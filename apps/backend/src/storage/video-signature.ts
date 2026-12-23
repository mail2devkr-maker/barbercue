export type SalonVideoMime = 'video/mp4' | 'video/quicktime' | 'video/webm';

interface Box {
  type: string;
  /** First byte of the box header, first byte of its content, and first byte after the box. */
  start: number;
  content: number;
  end: number;
}

/** The ISO-BMFF (MP4/MOV) boxes between two offsets; stops at the first one that does not fit. */
function readBoxes(b: Buffer, from: number, to: number): Box[] {
  const boxes: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = b.readUInt32BE(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      size = Number(b.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) break;
    boxes.push({
      type: b.toString('latin1', at + 4, at + 8),
      start: at,
      content: at + header,
      end: at + size,
    });
    at += size;
  }
  return boxes;
}

const child = (b: Buffer, parent: Box, type: string) =>
  readBoxes(b, parent.content, parent.end).filter((box) => box.type === type);

/** Has at least one track whose handler is "vide", so an audio-only or still-image file is refused. */
function hasVideoTrack(b: Buffer, moov: Box): boolean {
  return child(b, moov, 'trak').some((trak) =>
    child(b, trak, 'mdia').some((mdia) =>
      child(b, mdia, 'hdlr').some(
        (hdlr) =>
          hdlr.end - hdlr.content >= 12 &&
          b.toString('latin1', hdlr.content + 8, hdlr.content + 12) === 'vide',
      ),
    ),
  );
}

/**
 * Identifies an uploaded video by its bytes. As with photos (image-signature.ts), the filename and
 * the browser-declared type are never trusted. HEIC/AVIF photos and M4A audio use the same container
 * as MP4, so the "ftyp" marker alone is not enough: a complete index (moov) with a video track must
 * be present, which also refuses a file whose upload was cut short.
 */
export function detectVideoMimeType(b: Buffer): SalonVideoMime | null {
  if (b.length < 16) return null;
  // EBML is shared by WebM and Matroska; only the "webm" document type is playable everywhere.
  if (b.readUInt32BE(0) === 0x1a45dfa3) {
    const head = b.subarray(0, 64);
    const docType = head.indexOf(Buffer.from([0x42, 0x82]));
    return docType >= 0 &&
      head.toString('latin1', docType + 3, docType + 7) === 'webm'
      ? 'video/webm'
      : null;
  }
  const boxes = readBoxes(b, 0, b.length);
  if (boxes[0]?.type !== 'ftyp') return null;
  // Web-ready files keep the index first, so a cut-off one still has it: its frame data (mdat) is
  // then the box that no longer fits in the file.
  const next = boxes[boxes.length - 1].end;
  if (b.toString('latin1', next + 4, next + 8) === 'mdat') return null;
  const moov = boxes.find((box) => box.type === 'moov');
  if (!moov || !hasVideoTrack(b, moov)) return null;
  return b.toString('latin1', 8, 12) === 'qt  '
    ? 'video/quicktime'
    : 'video/mp4';
}

/** The stored extension comes from the detected type, never from the uploaded name. */
export function extensionForVideo(mime: SalonVideoMime): string {
  return mime === 'video/webm'
    ? 'webm'
    : mime === 'video/quicktime'
      ? 'mov'
      : 'mp4';
}

/** Whether an uploaded filename's extension is one that belongs to the detected type. */
export function videoExtensionMatches(
  name: string,
  mime: SalonVideoMime,
): boolean {
  const ext = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  if (!ext) return false;
  // Phones and editors commonly swap the MP4 and MOV names; both are the same container.
  return mime === 'video/webm'
    ? ext === 'webm'
    : ['mp4', 'm4v', 'mov'].includes(ext);
}

/**
 * Phones write the GPS position into a video's metadata boxes. Photos lose theirs when re-encoded;
 * videos are not re-encoded, so those boxes are blanked in place (same size, so nothing else moves).
 */
export function blankVideoMetadata(b: Buffer): void {
  const blank = (boxes: Box[]) => {
    for (const box of boxes) {
      if (box.type !== 'udta' && box.type !== 'meta') continue;
      b.write('free', box.start + 4, 'latin1');
      b.fill(0, box.content, box.end);
    }
  };
  const top = readBoxes(b, 0, b.length);
  blank(top);
  for (const moov of top.filter((box) => box.type === 'moov')) {
    const inside = readBoxes(b, moov.content, moov.end);
    blank(inside);
    for (const trak of inside.filter((box) => box.type === 'trak')) {
      blank(readBoxes(b, trak.content, trak.end));
    }
  }
}
