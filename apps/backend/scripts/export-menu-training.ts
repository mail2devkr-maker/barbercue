/**
 * Exports IRISH menu-reading training data (owner decision, 10 Dec 2026).
 *
 *   DATABASE_URL=... OBJECT_STORAGE_*=... \
 *   npx ts-node --transpile-only --project apps/backend/tsconfig.json \
 *     apps/backend/scripts/export-menu-training.ts <outDir>
 *
 * Writes <outDir>/images/<mediaId>.jpg and <outDir>/menu-training.jsonl, one line per
 * application (APPROVED snapshot preferred over SUBMITTED):
 *   {"id","stage","images":["images/<id>.jpg",...],"target":{"s":[{n,p,t,g,m}]},"ai":[...]}
 * "target" uses the exact IRISH output format (common/local-vision.ts MENU_ROWS_SCHEMA), so it
 * can be used directly as the answer when fine-tuning the vision model.
 *
 * Read-only on the database. Output contains business menus (no personal data); keep it local.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrivateObjectStorageService } from '../src/storage/private-object-storage.service';

type Row = {
  name: string;
  gender: 'MEN' | 'WOMEN' | 'UNISEX' | null;
  price: number | null;
  priceType: 'FIXED' | 'STARTS_FROM';
  durationMinutes: number | null;
};

const toIrish = (r: Row) => ({
  n: r.name,
  p: r.price,
  t: r.priceType === 'STARTS_FROM' ? 'S' : 'F',
  g: r.gender === 'MEN' ? 'M' : r.gender === 'WOMEN' ? 'W' : null,
  m: r.durationMinutes,
});

async function main() {
  const outDir = process.argv[2];
  if (!outDir) throw new Error('usage: export-menu-training.ts <outDir>');
  mkdirSync(join(outDir, 'images'), { recursive: true });
  const prisma = new PrismaClient();
  const storage = new PrivateObjectStorageService();
  try {
    const all = await prisma.menuTrainingExample.findMany({ orderBy: { createdAt: 'asc' } });
    const best = new Map<string, (typeof all)[number]>();
    for (const e of all) {
      const prev = best.get(e.applicationId);
      if (!prev || e.stage === 'APPROVED') best.set(e.applicationId, e);
    }
    const lines: string[] = [];
    let images = 0;
    for (const e of best.values()) {
      const rows = (e.finalRows as Row[]) ?? [];
      if (!rows.length) continue;
      const files: string[] = [];
      for (const m of (e.menuImages as Array<{ id: string; storageKey: string }>) ?? []) {
        const bytes = await storage.get(m.storageKey);
        if (!bytes) continue;
        const rel = `images/${m.id}.jpg`;
        writeFileSync(join(outDir, rel), bytes);
        files.push(rel);
        images += 1;
      }
      if (!files.length) continue;
      lines.push(
        JSON.stringify({
          id: e.applicationId,
          stage: e.stage,
          images: files,
          target: { s: rows.map(toIrish) },
          ai: e.aiReads,
        }),
      );
    }
    writeFileSync(join(outDir, 'menu-training.jsonl'), lines.join('\n') + (lines.length ? '\n' : ''));
    console.log(`examples=${lines.length} images=${images} -> ${outDir}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
