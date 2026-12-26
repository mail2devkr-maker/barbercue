import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import {
  Prisma,
  type AiStudioMedia,
  type AiStudioRender,
} from '@prisma/client';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  AI_STUDIO_LIMITS,
  NotificationCategory,
  aiStudioSettingsSchema,
} from '@barbercue/shared';
import { IdleGate } from '../common/idle-gate/idle-gate';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { detectVideoMimeType } from '../storage/video-signature';
import { preparePhoto, prepareVideo } from './engine/analysis';
import { FfmpegError, RenderCancelled } from './engine/ffmpeg';
import { renderPost, renderReel } from './engine/renderer';
import { findTemplate } from './engine/templates';
import {
  buildTimeline,
  type MediaAnalysis,
  type TimelineMedia,
} from './engine/timeline';
import { AiStudioBrandService } from './ai-studio-brand.service';
import { AiStudioSettingsService } from './ai-studio-settings.service';

/** A job without a sign of life for this long belonged to a server that stopped. */
const LOST_AFTER_MS = 90_000;
const HEARTBEAT_MS = 5_000;
const MAX_ATTEMPTS = 3;
const HOUSEKEEPING_MS = 6 * 3_600_000;
const KEEP_RENDERS = 5;
const CTA = {
  en: 'Book your visit',
  hi: 'अपना समय बुक करें',
  hinglish: 'Apna slot book karein',
} as const;

/** How many jobs this server does at once. 0 leaves all of them to other servers. */
export const workerSlots = () => {
  const raw = process.env.AI_STUDIO_CONCURRENCY?.trim();
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 0 && n <= 16 ? n : 1;
};

class BadMedia extends Error {}

/**
 * The queue: rows in our own database, so nothing is lost in a restart. Several servers can work on
 * it together, because a job is taken with FOR UPDATE SKIP LOCKED and kept with a heartbeat.
 */
@Injectable()
export class AiStudioWorkerService implements OnModuleDestroy {
  private readonly logger = new Logger(AiStudioWorkerService.name);
  private readonly gate = new IdleGate();
  private readonly active = new Map<string, AbortController>();
  private stopping = false;
  private lastHousekeeping = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PrivateObjectStorageService,
    private readonly brands: AiStudioBrandService,
    private readonly settings: AiStudioSettingsService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  async onModuleDestroy() {
    this.stopping = true;
    for (const c of this.active.values()) c.abort();
    // Unfinished jobs go back in the queue in finish(); give them a moment to write that.
    for (let i = 0; i < 20 && this.active.size; i++)
      await new Promise((r) => setTimeout(r, 100));
  }

  /** There is new work: start right away instead of at the next tick. */
  kick(): void {
    this.gate.arm();
    setImmediate(
      () =>
        void this.drain().catch((e: Error) =>
          this.logger.error(`Could not start AI Studio work: ${e.message}`),
        ),
    );
  }

  /** Stops a job this server is working on. Another server sees it at its next heartbeat. */
  abort(id: string): void {
    this.active.get(id)?.abort();
  }

  @Interval(15_000)
  async tick(): Promise<void> {
    if (this.stopping) return;
    await this.gate
      .run(() => this.sweep())
      .catch((e: Error) =>
        this.logger.error(`AI Studio check failed: ${e.message}`),
      );
  }

  /** Picks up lost jobs. Returns null when nothing is waiting, so an idle database can sleep. */
  async sweep(now = new Date()): Promise<Date | null> {
    const lost = {
      heartbeatAt: { lt: new Date(now.getTime() - LOST_AFTER_MS) },
    };
    const gone = {
      status: 'FAILED',
      errorMessage: 'This took too long. Please try again.',
    };
    await this.prisma.aiStudioRender.updateMany({
      where: { status: 'RUNNING', attempts: { gte: MAX_ATTEMPTS }, ...lost },
      data: { ...gone, finishedAt: now },
    });
    await this.prisma.aiStudioRender.updateMany({
      where: { status: 'RUNNING', ...lost },
      data: { status: 'QUEUED', progress: 0 },
    });
    await this.prisma.aiStudioMedia.updateMany({
      where: { status: 'PROCESSING', attempts: { gte: MAX_ATTEMPTS }, ...lost },
      data: gone,
    });
    await this.prisma.aiStudioMedia.updateMany({
      where: { status: 'PROCESSING', ...lost },
      data: { status: 'QUEUED' },
    });
    if (now.getTime() - this.lastHousekeeping > HOUSEKEEPING_MS) {
      this.lastHousekeeping = now.getTime();
      await this.housekeeping(now);
    }
    await this.drain();
    const open =
      (await this.prisma.aiStudioRender.count({
        where: { status: { in: ['QUEUED', 'RUNNING'] } },
      })) +
      (await this.prisma.aiStudioMedia.count({
        where: { status: { in: ['QUEUED', 'PROCESSING'] } },
      }));
    return open ? now : null;
  }

  private async drain(): Promise<void> {
    while (
      !this.stopping &&
      this.storage.isConfigured &&
      this.active.size < workerSlots()
    ) {
      // The slot is taken before the first wait, so two calls cannot both use the last one.
      const slot = `claiming-${Math.random()}`;
      this.active.set(slot, new AbortController());
      let job: (() => Promise<void>) | null = null;
      try {
        job = await this.claim();
      } finally {
        this.active.delete(slot);
      }
      if (!job) return;
      void job().finally(() => this.drain().catch(() => undefined));
    }
  }

  /** Media first: a finished upload is what an owner is looking at. */
  private async claim(): Promise<(() => Promise<void>) | null> {
    const [media] = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE ai_studio_media SET status = 'PROCESSING', attempts = attempts + 1, "heartbeatAt" = now()
      WHERE id = (SELECT id FROM ai_studio_media WHERE status = 'QUEUED' ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id`;
    if (media) return this.start(media.id, 'MEDIA');
    const [render] = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE ai_studio_renders SET status = 'RUNNING', attempts = attempts + 1, "heartbeatAt" = now()
      WHERE id = (SELECT id FROM ai_studio_renders WHERE status = 'QUEUED' ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id`;
    return render ? this.start(render.id, 'RENDER') : null;
  }

  private start(id: string, what: 'MEDIA' | 'RENDER'): () => Promise<void> {
    const control = new AbortController();
    this.active.set(id, control);
    let progress = 0;
    const beat = setInterval(
      () =>
        void (async () => {
          const data = { heartbeatAt: new Date() };
          const kept =
            what === 'MEDIA'
              ? await this.prisma.aiStudioMedia.updateMany({
                  where: { id, status: 'PROCESSING' },
                  data,
                })
              : await this.prisma.aiStudioRender.updateMany({
                  where: { id, status: 'RUNNING' },
                  data: { ...data, progress },
                });
          if (!kept.count) control.abort(); // Cancelled, or deleted.
        })().catch(() => undefined),
      HEARTBEAT_MS,
    );
    return async () => {
      const dir = await mkdtemp(join(tmpdir(), 'fastque-studio-'));
      try {
        if (what === 'MEDIA') await this.prepare(id, dir, control.signal);
        else
          await this.render(id, dir, control.signal, (p) => {
            progress = p;
          });
      } catch (e) {
        await this.failed(id, what, e as Error).catch((x: Error) =>
          this.logger.error(
            `AI Studio job ${id} could not be closed: ${x.message}`,
          ),
        );
      } finally {
        clearInterval(beat);
        this.active.delete(id);
        await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(
          () => undefined,
        );
      }
    };
  }

  private async failed(
    id: string,
    what: 'MEDIA' | 'RENDER',
    error: Error,
  ): Promise<void> {
    const stopped = error instanceof RenderCancelled;
    if (stopped && !this.stopping) return; // The owner cancelled or deleted it; the row already says so.
    if (!stopped)
      this.logger.error(
        `AI Studio ${what === 'MEDIA' ? 'media' : 'render'} ${id} failed: ${error.message}`,
      );
    if (what === 'MEDIA') {
      if (stopped)
        await this.prisma.aiStudioMedia.updateMany({
          where: { id, status: 'PROCESSING' },
          data: { status: 'QUEUED', attempts: { decrement: 1 } },
        });
      else
        await this.prisma.aiStudioMedia.updateMany({
          where: { id, status: 'PROCESSING' },
          data: {
            status: 'FAILED',
            errorMessage:
              error instanceof BadMedia
                ? error.message
                : 'This file could not be opened. Please try another one.',
          },
        });
      return;
    }
    const row = await this.prisma.aiStudioRender.findUnique({
      where: { id },
      select: { attempts: true },
    });
    // One automatic retry; asking the owner to pay attention to a hiccup is not worth it.
    if (stopped || (!(error instanceof BadMedia) && (row?.attempts ?? 9) < 2)) {
      await this.prisma.aiStudioRender.updateMany({
        where: { id, status: 'RUNNING' },
        data: {
          status: 'QUEUED',
          progress: 0,
          ...(stopped ? { attempts: { decrement: 1 } } : {}),
        },
      });
      return;
    }
    await this.prisma.aiStudioRender.updateMany({
      where: { id, status: 'RUNNING' },
      data: {
        status: 'FAILED',
        finishedAt: new Date(),
        errorMessage:
          error instanceof BadMedia
            ? error.message
            : 'This could not be made. No credit was used. Please try again.',
      },
    });
  }

  // ---------- One uploaded file ----------

  private async prepare(
    id: string,
    dir: string,
    signal: AbortSignal,
  ): Promise<void> {
    const m = await this.prisma.aiStudioMedia.findUnique({ where: { id } });
    if (!m) return;
    const parts: Buffer[] = [];
    const count = Math.ceil(m.sizeBytes / AI_STUDIO_LIMITS.chunkBytes);
    for (let i = 0; i < count; i++) {
      const part = await this.storage.get(uploadKey(id, i));
      if (!part)
        throw new BadMedia(
          'The upload was not complete. Please add this file again.',
        );
      parts.push(part);
    }
    const bytes = Buffer.concat(parts);
    const base = `ai-studio/media/${id}/${m.attempts}`;
    let done:
      | Awaited<ReturnType<typeof preparePhoto>>
      | Awaited<ReturnType<typeof prepareVideo>>;
    let file: Buffer;
    if (m.kind === 'PHOTO') {
      const { format } = await sharp(bytes)
        .metadata()
        .catch(() => ({ format: undefined }));
      if (!format || !['jpeg', 'png', 'webp'].includes(format))
        throw new BadMedia(
          'This photo type is not supported. Please use a JPG, PNG or WebP photo.',
        );
      const photo = await preparePhoto(bytes);
      done = photo;
      file = photo.image;
    } else {
      const type = detectVideoMimeType(bytes);
      if (!type)
        throw new BadMedia('This is not a complete MP4, MOV or WebM video.');
      const source = join(dir, 'source');
      await writeFile(source, bytes);
      const target = join(dir, 'work.mp4');
      try {
        done = await prepareVideo(
          source,
          type === 'video/webm' ? 'matroska' : 'mov',
          target,
          dir,
          signal,
        );
      } catch (e) {
        if (e instanceof FfmpegError) {
          this.logger.warn(`Clip ${id}: ${e.message}`);
          throw new BadMedia(
            'This video could not be opened. Please try another one.',
          );
        }
        throw e;
      }
      file = await readFile(target);
    }
    if (signal.aborted) throw new RenderCancelled();
    const fileKey = `${base}.${m.kind === 'PHOTO' ? 'jpg' : 'mp4'}`;
    const thumbKey = `${base}-thumb.jpg`;
    await this.replace(
      fileKey,
      file,
      m.kind === 'PHOTO' ? 'image/jpeg' : 'video/mp4',
    );
    await this.replace(thumbKey, done.thumb, 'image/jpeg');
    const saved = await this.prisma.aiStudioMedia.updateMany({
      where: { id, status: 'PROCESSING' },
      data: {
        status: 'READY',
        fileKey,
        thumbKey,
        storedBytes: file.length + done.thumb.length,
        width: done.width,
        height: done.height,
        durationMs: done.durationMs,
        hasAudio: done.hasAudio,
        analysis: done.analysis as unknown as Prisma.InputJsonValue,
        errorMessage: null,
      },
    });
    if (!saved.count) {
      await this.storage.delete(fileKey);
      await this.storage.delete(thumbKey);
    }
    await this.deleteUpload(m);
  }

  // ---------- One video or post ----------

  private async render(
    id: string,
    dir: string,
    signal: AbortSignal,
    onProgress: (p: number) => void,
  ): Promise<void> {
    const job = await this.prisma.aiStudioRender.findUnique({
      where: { id },
      include: {
        project: {
          include: {
            media: {
              where: { status: 'READY' },
              orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
            },
          },
        },
      },
    });
    if (!job?.project) throw new RenderCancelled();
    const startedAt = Date.now();
    const settings = aiStudioSettingsSchema.parse(job.settings);
    const media = job.project.media.map(toTimelineMedia);
    if (!media.length)
      throw new BadMedia('Add at least one photo or video first.');
    const { disabledTemplateIds } = await this.settings.get();
    const timeline = buildTimeline(settings, media, disabledTemplateIds);
    const needed = new Set([
      ...timeline.clips.map((c) => c.mediaId),
      timeline.outro.mediaId,
      ...(settings.kind === 'POST'
        ? media.filter((m) => m.role !== 'NONE').map((m) => m.id)
        : []),
    ]);
    const files: (TimelineMedia & { path: string })[] = [];
    for (const m of job.project.media) {
      if (!needed.has(m.id)) continue;
      const bytes = m.fileKey ? await this.storage.get(m.fileKey) : null;
      if (!bytes)
        throw new BadMedia(
          'One of the files is no longer available. Please remove it and add it again.',
        );
      const path = join(dir, `${m.id}.${m.kind === 'PHOTO' ? 'jpg' : 'mp4'}`);
      await writeFile(path, bytes);
      files.push({ ...toTimelineMedia(m), path });
    }
    const [brand, service] = await Promise.all([
      this.brands.forRender(job.salonId),
      settings.serviceId
        ? this.prisma.service.findFirst({
            where: { id: settings.serviceId, salonId: job.salonId },
            select: { name: true },
          })
        : null,
    ]);
    const words = findTemplate(timeline.templateId)!.words[settings.language];
    const input = {
      timeline,
      media: files,
      brand,
      workDir: dir,
      signal,
      onProgress,
      settings: {
        ...settings,
        accentColor: settings.accentColor ?? brand.accentColor,
      },
      words: {
        title: settings.title || words.title,
        subtitle: settings.subtitle || service?.name || words.subtitle,
        offer: settings.offerText,
        cta: settings.cta || CTA[settings.language],
      },
    };
    const result =
      settings.kind === 'POST'
        ? await renderPost(input)
        : await renderReel(input);
    if (signal.aborted) throw new RenderCancelled();
    const bytes = await readFile(result.path);
    const base = `ai-studio/renders/${id}/${job.attempts}`;
    const fileKey = `${base}.${settings.kind === 'POST' ? 'jpg' : 'mp4'}`;
    const coverKey = `${base}-cover.jpg`;
    await this.replace(
      fileKey,
      bytes,
      settings.kind === 'POST' ? 'image/jpeg' : 'video/mp4',
    );
    await this.replace(coverKey, result.cover, 'image/jpeg');
    const saved = await this.prisma.aiStudioRender.updateMany({
      where: { id, status: 'RUNNING' },
      data: {
        status: 'SUCCEEDED',
        progress: 100,
        finishedAt: new Date(),
        fileKey,
        coverKey,
        storedBytes: bytes.length + result.cover.length,
        width: result.width,
        height: result.height,
        durationMs: result.durationMs,
        renderMs: Date.now() - startedAt,
        templateId: timeline.templateId,
        timeline: timeline as unknown as Prisma.InputJsonValue,
        errorMessage: null,
      },
    });
    if (!saved.count) {
      await this.storage.delete(fileKey);
      await this.storage.delete(coverKey);
      return;
    }
    await this.prisma.aiStudioProject.updateMany({
      where: { id: job.project.id },
      data: { updatedAt: new Date() },
    });
    await this.tidyOldRenders(job.project.id);
    // The video is made; a problem with the notice must not turn it into a failure.
    await this.tell(job).catch((e: Error) =>
      this.logger.warn(
        `Render ${id} is ready but its notice failed: ${e.message}`,
      ),
    );
  }

  private async tell(job: AiStudioRender): Promise<void> {
    await this.delivery.deliverToUser({
      dedupeKey: `owner.studio.ready:${job.id}`,
      userId: job.requestedBy,
      type: 'owner.studio.ready',
      inAppPayload: { salonId: job.salonId, projectId: job.projectId },
      deepLink: `dashboard/salons/${job.salonId}`,
      push: {
        title:
          job.kind === 'POST' ? 'Your post is ready' : 'Your video is ready',
        body: 'Open AI Marketing Studio to watch and share it.',
        data: {
          type: 'owner.studio.ready',
          salonId: job.salonId,
          projectId: job.projectId,
        },
        category: NotificationCategory.REMINDERS,
      },
    });
  }

  // ---------- Files ----------

  /** Storage refuses to overwrite, and a repeated job may meet its own earlier file. */
  private async replace(
    key: string,
    body: Buffer,
    type: string,
  ): Promise<void> {
    await this.storage.delete(key);
    await this.storage.put(key, body, type);
  }

  async deleteUpload(
    m: Pick<AiStudioMedia, 'id' | 'sizeBytes'>,
  ): Promise<void> {
    for (
      let i = 0;
      i < Math.ceil(m.sizeBytes / AI_STUDIO_LIMITS.chunkBytes);
      i++
    )
      await this.storage.delete(uploadKey(m.id, i));
  }
  async deleteMediaFiles(
    m: Pick<
      AiStudioMedia,
      'id' | 'sizeBytes' | 'status' | 'fileKey' | 'thumbKey'
    >,
  ): Promise<void> {
    if (m.status !== 'READY') await this.deleteUpload(m);
    for (const key of [m.fileKey, m.thumbKey])
      if (key) await this.storage.delete(key);
  }

  /** Removes a project with all its files. Its renders stay as rows, for credits and statistics. */
  async deleteProject(id: string): Promise<void> {
    const media = await this.prisma.aiStudioMedia.findMany({
      where: { projectId: id },
    });
    const renders = await this.prisma.aiStudioRender.findMany({
      where: { projectId: id },
    });
    await this.prisma.$transaction([
      this.prisma.aiStudioRender.updateMany({
        where: { projectId: id, status: { in: ['QUEUED', 'RUNNING'] } },
        data: { status: 'CANCELLED', finishedAt: new Date() },
      }),
      this.prisma.aiStudioRender.updateMany({
        where: { projectId: id },
        data: { fileKey: null, coverKey: null, storedBytes: 0 },
      }),
      this.prisma.aiStudioProject.deleteMany({ where: { id } }),
    ]);
    for (const r of renders) {
      this.abort(r.id);
      await this.deleteRenderFiles(r);
    }
    for (const m of media) {
      this.abort(m.id);
      await this.deleteMediaFiles(m);
    }
  }
  private async deleteRenderFiles(
    r: Pick<AiStudioRender, 'fileKey' | 'coverKey'>,
  ): Promise<void> {
    for (const key of [r.fileKey, r.coverKey])
      if (key) await this.storage.delete(key);
  }

  /** Each project keeps its newest few versions. */
  private async tidyOldRenders(projectId: string): Promise<void> {
    const old = await this.prisma.aiStudioRender.findMany({
      where: { projectId, fileKey: { not: null } },
      orderBy: { createdAt: 'desc' },
      skip: KEEP_RENDERS,
    });
    for (const r of old) {
      await this.prisma.aiStudioRender.update({
        where: { id: r.id },
        data: { fileKey: null, coverKey: null, storedBytes: 0 },
      });
      await this.deleteRenderFiles(r);
    }
  }

  async housekeeping(now = new Date()): Promise<void> {
    const stale = await this.prisma.aiStudioMedia.findMany({
      where: {
        status: { in: ['UPLOADING', 'FAILED'] },
        createdAt: {
          lt: new Date(
            now.getTime() - AI_STUDIO_LIMITS.staleUploadHours * 3_600_000,
          ),
        },
      },
      take: 200,
    });
    for (const m of stale) {
      await this.prisma.aiStudioMedia.deleteMany({ where: { id: m.id } });
      await this.deleteMediaFiles(m);
    }
    const { retentionDays } = await this.settings.get();
    const unused = await this.prisma.aiStudioProject.findMany({
      where: {
        isFavorite: false,
        updatedAt: { lt: new Date(now.getTime() - retentionDays * 86_400_000) },
      },
      select: { id: true },
      take: 100,
    });
    for (const p of unused) await this.deleteProject(p.id);
  }
}

export const uploadKey = (mediaId: string, index: number) =>
  `ai-studio/uploads/${mediaId}/${index}`;

export function toTimelineMedia(m: AiStudioMedia): TimelineMedia {
  return {
    id: m.id,
    kind: m.kind as TimelineMedia['kind'],
    role: m.role as TimelineMedia['role'],
    pinned: m.pinned,
    focus:
      m.focusX !== null && m.focusY !== null
        ? { x: m.focusX, y: m.focusY }
        : null,
    width: m.width ?? 1,
    height: m.height ?? 1,
    durationMs: m.durationMs,
    hasAudio: m.hasAudio,
    analysis: m.analysis as unknown as MediaAnalysis,
  };
}
