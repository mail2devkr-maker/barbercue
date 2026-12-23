/** Minimal, structurally valid video containers for upload tests (no playable frames). */
export function box(type: string, ...content: Buffer[]): Buffer {
  const body = Buffer.concat(content);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
}

export function mp4({
  brand = 'isom',
  handler = 'vide',
  location = '',
}: { brand?: string; handler?: string; location?: string } = {}): Buffer {
  const hdlr = box(
    'hdlr',
    Buffer.alloc(8),
    Buffer.from(handler),
    Buffer.alloc(12),
  );
  const trak = box('trak', box('mdia', hdlr));
  const udta = location
    ? [box('udta', box('\u00a9xyz', Buffer.from(location)))]
    : [];
  return Buffer.concat([
    box('ftyp', Buffer.from(brand), Buffer.alloc(4)),
    box('mdat', Buffer.from('frames')),
    box('moov', box('mvhd', Buffer.alloc(100)), trak, ...udta),
  ]);
}

export function webm(docType = 'webm'): Buffer {
  return Buffer.concat([
    Buffer.from([
      0x1a,
      0x45,
      0xdf,
      0xa3,
      0x9f,
      0x42,
      0x82,
      0x80 | docType.length,
    ]),
    Buffer.from(docType),
    Buffer.alloc(40),
  ]);
}
