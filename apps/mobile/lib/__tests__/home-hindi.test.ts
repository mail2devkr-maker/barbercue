import fs from 'fs';
import path from 'path';
import { homeHindi } from '@barbercue/shared';

// Written the same way in both languages.
const SAME = /^(WhatsApp|UPI ID: .*|.* \(IST\))$/;
const root = path.join(__dirname, '../..');
const files = ['components/home-services', 'screens/home-services'].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.tsx')).map((f) => `${d}/${f}`));

/** Every fixed sentence and simple template that a screen passes to tr(). */
const sentences = (src: string) => [
  ...[...src.matchAll(/\btr\((['"])((?:(?!\1)[^\\]|\\.)+)\1\)/g)].map((m) => m[2].replace(/\\(.)/g, '$1')),
  ...[...src.matchAll(/\btr\(`((?:[^`$]|\$\{[^`{}]*\})+)`\)/g)].map((m) => m[1].replace(/\$\{[^}]*\}/g, (x) => /\? ['"]([^'"]*)['"]/.exec(x)?.[1] ?? '7')),
];

describe('FastQue Home in Hindi', () => {
  it.each(files)('%s has Hindi for all of its wording', (file) => {
    const missing = sentences(fs.readFileSync(path.join(root, file), 'utf8')).filter((s) => !SAME.test(s) && !/[\u0900-\u097f]/.test(homeHindi(s)));
    expect(missing).toEqual([]);
  });
});
