import { Injectable } from '@nestjs/common';
import type { MkAsset } from '@prisma/client';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  mktCharacterSchema,
  type MktAssetInput,
  type MktCharacter,
} from '@barbercue/shared';
import type { z } from 'zod';
import type { mktSeriesSchema } from '@barbercue/shared';
import { fileToken } from '../ai-studio/file-token';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { CHARACTERS, SERIES } from './engine/cast';
import { SCRIPTS } from './engine/scripts';
import { IDEA_SEEDS } from './engine/seeds';
import { EMBEDDER, embedText } from './engine/similarity';
import type { VoiceStore } from './engine/narrate';
import { MaConfigService } from './ma-config.service';
import { json, maConflict, maFail, maNotFound, sha256 } from './ma-support';

const BUILT_IN = join(__dirname, '../../assets/marketing-agent/screens');
/** Real FastQue screens with made-up names, shipped with the code (assets/marketing-agent/screens). */
const SCREENS: Array<[key: string, title: string]> = [
  ['screen-customer-queue', 'A customer sees the place in the queue'],
  ['screen-owner-queue', 'The owner sees the whole queue'],
  ['screen-owner-home', 'The owner sees the day at a glance'],
];
export const FILES = 'ai-studio/marketing';
/** A finished script or a story block exists, so this idea can become a video without a language model. */
export const canWrite = (i: { title: string; scoreParts: unknown }) =>
  !!(i.scoreParts as { moment?: string } | null)?.moment ||
  SCRIPTS.some((s) => s.title === i.title);
export const ideaText = (i: { title: string; concept: string; hook: string }) =>
  `${i.title}. ${i.concept} ${i.hook}`;

/** What stories are made of: characters, series, pictures with their licence, and the cache of finished parts. */
@Injectable()
export class MaLibraryService {
  private seeded: Promise<void> | null = null;
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PrivateObjectStorageService,
    private readonly config: MaConfigService,
  ) {}

  storageReady = () => this.storage.isConfigured;
  /** The starting cast, series, screens and ideas. Runs once; what a person changed or removed stays that way. */
  ready(): Promise<void> {
    return (this.seeded ??= this.seed().catch((e: unknown) => {
      this.seeded = null;
      throw e;
    }));
  }
  private async seed() {
    await this.prisma.mkCharacter.createMany({
      data: CHARACTERS.map((c) => ({ ...c, look: json(c.look) })),
      skipDuplicates: true,
    });
    await this.prisma.mkSeries.createMany({
      data: SERIES,
      skipDuplicates: true,
    });
    for (const [key, title] of SCREENS) {
      const path = join(BUILT_IN, `${key}.png`);
      if (
        !existsSync(path) ||
        (await this.prisma.mkAsset.findUnique({
          where: { key },
          select: { id: true },
        }))
      )
        continue;
      const data = readFileSync(path);
      await this.prisma.mkAsset.createMany({
        data: [
          {
            key,
            kind: 'SCREEN',
            title,
            storageKey: `builtin:${key}.png`,
            mime: 'image/png',
            bytes: data.length,
            sha256: sha256(data.toString('base64')),
            licence: 'OWNED',
            source: 'Taken from FastQue with made-up names',
            people: 'NONE',
          },
        ],
        skipDuplicates: true,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mk_ideas_seed'))`;
      if (await tx.mkIdea.count({ where: { origin: 'SEED' } })) return;
      await tx.mkIdea.createMany({
        data: IDEA_SEEDS.map((i) => ({
          title: i.title,
          concept: i.concept,
          hook: i.hook,
          persona: i.persona,
          pillar: i.pillar,
          format: i.format,
          emotion: i.emotion,
          need: i.need,
          language: i.language,
          cta: i.cta,
          seriesKey: i.series,
          origin: 'SEED',
          embedding: embedText(ideaText(i)),
          embedder: EMBEDDER,
        })),
      });
    });
  }

  async characters(): Promise<MktCharacter[]> {
    await this.ready();
    return (
      await this.prisma.mkCharacter.findMany({ orderBy: { createdAt: 'asc' } })
    ).flatMap((c) => {
      const r = mktCharacterSchema.safeParse({
        key: c.key,
        name: c.name,
        role: c.role,
        description: c.description,
        look: c.look,
        voice: c.voice,
        speed: c.speed,
        active: c.active,
      });
      return r.success ? [r.data] : [];
    });
  }
  async saveCharacter(c: MktCharacter, actorUserId: string) {
    const data = { ...c, look: json(c.look) };
    await this.prisma.mkCharacter.upsert({
      where: { key: c.key },
      create: data,
      update: data,
    });
    await this.config.event('CHARACTER', `Character saved: ${c.name}`, {
      actorUserId,
      refId: c.key,
    });
    return this.characters();
  }
  async series() {
    await this.ready();
    const [rows, counts] = await Promise.all([
      this.prisma.mkSeries.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prisma.mkContent.groupBy({
        by: ['seriesKey'],
        _count: true,
        _max: { episode: true },
      }),
    ]);
    return rows.map((s) => {
      const c = counts.find((x) => x.seriesKey === s.key);
      return {
        ...s,
        episodes: c?._count ?? 0,
        lastEpisode: c?._max.episode ?? 0,
      };
    });
  }
  async saveSeries(s: z.infer<typeof mktSeriesSchema>, actorUserId: string) {
    const known = new Set((await this.characters()).map((c) => c.key));
    const missing = s.characters.find((c) => !known.has(c));
    if (missing)
      throw maFail('INVALID', `The character "${missing}" does not exist.`);
    await this.prisma.mkSeries.upsert({
      where: { key: s.key },
      create: s,
      update: s,
    });
    await this.config.event('SERIES', `Series saved: ${s.name}`, {
      actorUserId,
      refId: s.key,
    });
    return this.series();
  }

  // ---------- Pictures ----------

  async assets() {
    await this.ready();
    const rows = await this.prisma.mkAsset.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((a) => ({
      ...a,
      problem: this.assetProblem(a),
      url: a.storageKey.startsWith('builtin:') ? null : fileToken(a.storageKey),
    }));
  }
  assetProblem(
    a: Pick<
      MkAsset,
      | 'active'
      | 'expiresAt'
      | 'licence'
      | 'attribution'
      | 'people'
      | 'consentNote'
      | 'title'
    >,
  ): string | null {
    if (!a.active) return `"${a.title}" is switched off.`;
    if (a.expiresAt && a.expiresAt < new Date())
      return `The licence of "${a.title}" has ended.`;
    if (a.licence === 'CC_BY' && !a.attribution)
      return `"${a.title}" needs a credit line.`;
    return null;
  }
  async addAsset(meta: MktAssetInput, file: Buffer, actorUserId: string) {
    if (!['PHOTO', 'SCREEN'].includes(meta.kind))
      throw maFail(
        'INVALID',
        'Upload pictures here. Clips and music come from the studio itself.',
      );
    if (
      await this.prisma.mkAsset.findUnique({
        where: { key: meta.key },
        select: { id: true },
      })
    )
      throw maConflict('A picture with this short name exists already.');
    let png: Buffer;
    try {
      // Decoded and written again: hidden data such as the place of a photo is gone, and only real pictures pass.
      const img = sharp(file, { limitInputPixels: 50_000_000 });
      const { format, width = 0, height = 0 } = await img.metadata();
      if (
        !['jpeg', 'png', 'webp'].includes(format ?? '') ||
        Math.min(width, height) < 400
      )
        throw new Error();
      png = await img
        .rotate()
        .resize(2400, 4800, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
    } catch {
      throw maFail(
        'INVALID',
        'Use a JPG, PNG or WebP picture of at least 400 pixels.',
      );
    }
    const hash = sha256(png.toString('base64'));
    const storageKey = `${FILES}/assets/${meta.key}-${hash.slice(0, 10)}.png`;
    if (!(await this.storage.get(storageKey)))
      await this.storage.put(storageKey, png, 'image/png');
    const { expiresOn, ...rest } = meta;
    const row = await this.prisma.mkAsset.create({
      data: {
        ...rest,
        storageKey,
        mime: 'image/png',
        bytes: png.length,
        sha256: hash,
        expiresAt: expiresOn ? new Date(`${expiresOn}T18:29:59Z`) : null,
        createdBy: actorUserId,
      },
    });
    await this.config.event(
      'ASSET',
      `Picture added: ${meta.title} (${meta.licence})`,
      { actorUserId, refId: meta.key },
    );
    return row;
  }
  async setAsset(key: string, active: boolean, actorUserId: string) {
    const r = await this.prisma.mkAsset.updateMany({
      where: { key },
      data: { active },
    });
    if (!r.count) throw maNotFound('Picture');
    await this.config.event(
      'ASSET',
      `Picture ${active ? 'switched on' : 'switched off'}: ${key}`,
      { actorUserId, refId: key },
    );
    return { ok: true };
  }
  async bytes(a: Pick<MkAsset, 'storageKey'>): Promise<Buffer | null> {
    if (!a.storageKey.startsWith('builtin:'))
      return this.storage.get(a.storageKey);
    const path = join(BUILT_IN, a.storageKey.slice(8).replace(/[^\w.-]/g, ''));
    return existsSync(path) ? readFileSync(path) : null;
  }
  async save(key: string, data: Buffer, mime: string) {
    await this.storage.put(key, data, mime);
    return key;
  }
  remove = (key: string) => this.storage.delete(key);

  // ---------- Parts that are never made twice ----------

  async cached(
    kind: 'VOICE' | 'IMAGE' | 'CLIP',
    key: string,
  ): Promise<Buffer | null> {
    const row = await this.prisma.mkCache.findUnique({ where: { key } });
    if (!row || row.kind !== kind) return null;
    const b = await this.storage.get(row.storageKey);
    if (b)
      await this.prisma.mkCache.update({
        where: { key },
        data: { usedAt: new Date() },
      });
    return b;
  }
  async keep(
    kind: 'VOICE' | 'IMAGE' | 'CLIP',
    key: string,
    data: Buffer,
    type: { ext: string; mime: string },
  ) {
    const storageKey = `${FILES}/cache/${key.slice(0, 40)}-${Date.now().toString(36)}.${type.ext}`;
    await this.storage.put(storageKey, data, type.mime);
    const row = { kind, storageKey, bytes: data.length };
    await this.prisma.mkCache.upsert({
      where: { key },
      create: { key, ...row },
      update: { ...row, usedAt: new Date() },
    });
  }
  voices(): VoiceStore {
    return {
      get: (h) => this.cached('VOICE', h),
      put: (h, wav) =>
        this.keep('VOICE', h, wav, { ext: 'wav', mime: 'audio/wav' }),
    };
  }
  /** Voices can be made again for nothing, bought pictures cannot: they stay longer. */
  async cleanup(now = new Date()): Promise<number> {
    const before = (days: number) =>
      new Date(now.getTime() - days * 86_400_000);
    const rows = await this.prisma.mkCache.findMany({
      where: {
        OR: [
          { kind: 'VOICE', usedAt: { lt: before(30) } },
          { usedAt: { lt: before(180) } },
        ],
      },
      take: 500,
    });
    for (const r of rows) {
      await this.storage.delete(r.storageKey);
      await this.prisma.mkCache.delete({ where: { key: r.key } });
    }
    return rows.length;
  }
}
