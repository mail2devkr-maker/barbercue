import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import {
  AI_STUDIO_LIMITS,
  aiStudioSettingsSchema,
  type AiStudioCaptionDto,
  type AiStudioCaptionInput,
  type AiStudioMediaDto,
  type AiStudioOverviewDto,
  type AiStudioProjectDto,
  type AiStudioProjectSummaryDto,
  type AiStudioRenderDto,
  type CreateAiStudioMediaInput,
  type CreateAiStudioProjectInput,
  type CreateAiStudioRenderInput,
  type UpdateAiStudioMediaInput,
  type UpdateAiStudioProjectInput,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { istWindowStarts } from '../video-studio/video-studio.service';
import { AiStudioBrandService } from './ai-studio-brand.service';
import {
  mediaDto,
  projectDto,
  readSettings,
  renderDto,
  summaryDto,
  type FullProject,
} from './ai-studio.dto';
import { AiStudioSettingsService, COUNTS } from './ai-studio-settings.service';
import { AiStudioWorkerService, uploadKey } from './ai-studio-worker.service';
import { contentIdeas, writeCaption } from './captions';
import { STUDIO_TRACKS } from './engine/music';
import { STUDIO_TEMPLATES, toTemplateDto } from './engine/templates';

const INCLUDE = {
  media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
  renders: { orderBy: { createdAt: 'desc' }, take: 10 },
} satisfies Prisma.AiStudioProjectInclude;
const fail = (code: string, message: string, status = HttpStatus.CONFLICT) =>
  new AppException(`AI_STUDIO_${code}`, message, status);
const MAX_PROJECTS = 300;

@Injectable()
export class AiStudioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalonAccessService,
    private readonly settings: AiStudioSettingsService,
    private readonly brands: AiStudioBrandService,
    private readonly worker: AiStudioWorkerService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  /** Every route goes through here: this person, this shop, and the studio switched on for it. */
  async open(userId: string, salonId: string) {
    await this.access.assertOwnerOrAdminAccess(userId, salonId);
    return this.settings.requireOpen(salonId);
  }

  private async project(salonId: string, id: string): Promise<FullProject> {
    // Always looked up with the shop's id: a project id alone never opens another shop's work.
    const p = await this.prisma.aiStudioProject.findFirst({
      where: { id, salonId },
      include: INCLUDE,
    });
    if (!p)
      throw fail(
        'PROJECT_NOT_FOUND',
        'This project no longer exists.',
        HttpStatus.NOT_FOUND,
      );
    return p;
  }

  private async liveOffers(
    salonId: string,
  ): Promise<{ id: string; text: string }[]> {
    const now = new Date();
    const offers = await this.prisma.offer.findMany({
      where: {
        salonId,
        status: 'ACTIVE',
        audience: 'ALL',
        validFrom: { lte: now },
        validTo: { gte: now },
      },
      orderBy: { validTo: 'asc' },
      take: 5,
      select: {
        id: true,
        title: true,
        discountType: true,
        discountValue: true,
      },
    });
    return offers.map((o) => ({
      id: o.id,
      text: `${o.discountType === 'PERCENT' ? `${Number(o.discountValue)}%` : `₹${Number(o.discountValue)}`} off: ${o.title}`.slice(
        0,
        60,
      ),
    }));
  }

  async overview(
    userId: string,
    salonId: string,
  ): Promise<AiStudioOverviewDto> {
    await this.access.assertOwnerOrAdminAccess(userId, salonId);
    const s = await this.settings.get();
    const enabled = this.settings.isOpenFor(s, salonId);
    const none = { freeLeft: 0, freeMonthly: 0, bonusLeft: 0, totalLeft: 0 };
    if (!enabled)
      return {
        enabled,
        ready: false,
        credits: none,
        templates: [],
        tracks: [],
        services: [],
        offers: [],
        ideas: [],
        brand: {
          salonName: '',
          phone: null,
          address: '',
          bookingUrl: '',
          accentColor: null,
          tagline: '',
          instagram: '',
          logoUrl: null,
        },
      };
    const [problems, credits, services, offers, brand] = await Promise.all([
      this.settings.problems(),
      this.settings.credits(this.prisma, salonId, s),
      this.prisma.service.findMany({
        where: { salonId, isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
        take: 200,
      }),
      this.liveOffers(salonId),
      this.brands.get(salonId),
    ]);
    const today = new Date(Date.now() + 330 * 60_000)
      .toISOString()
      .slice(0, 10);
    return {
      enabled,
      ready: !problems.length,
      credits,
      services,
      offers,
      brand,
      templates: STUDIO_TEMPLATES.filter(
        (t) => !s.disabledTemplateIds.includes(t.id),
      ).map(toTemplateDto),
      tracks: STUDIO_TRACKS.map(({ id, name, mood }) => ({ id, name, mood })),
      ideas: contentIdeas(today, s.disabledTemplateIds),
    };
  }

  // ---------- Projects ----------

  async list(salonId: string): Promise<AiStudioProjectSummaryDto[]> {
    const rows = await this.prisma.aiStudioProject.findMany({
      where: { salonId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: {
        ...INCLUDE,
        renders: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    return rows.map(summaryDto);
  }

  async create(
    userId: string,
    salonId: string,
    input: CreateAiStudioProjectInput,
  ): Promise<AiStudioProjectDto> {
    if (
      (await this.prisma.aiStudioProject.count({ where: { salonId } })) >=
      MAX_PROJECTS
    )
      throw fail(
        'PROJECT_LIMIT',
        'You have many projects already. Delete a few old ones first.',
      );
    const p = await this.prisma.aiStudioProject.create({
      data: {
        salonId,
        createdById: userId,
        title: input.title,
        settings: aiStudioSettingsSchema.parse(input.settings),
      },
      include: INCLUDE,
    });
    return projectDto(p);
  }

  async get(salonId: string, id: string): Promise<AiStudioProjectDto> {
    return projectDto(await this.project(salonId, id));
  }

  async update(
    salonId: string,
    id: string,
    input: UpdateAiStudioProjectInput,
  ): Promise<AiStudioProjectDto> {
    const p = await this.project(salonId, id);
    const { mediaOrder, ...rest } = input;
    if (mediaOrder) {
      const known = new Set(p.media.map((m) => m.id));
      if (
        mediaOrder.length !== known.size ||
        new Set(mediaOrder).size !== known.size ||
        mediaOrder.some((m) => !known.has(m))
      )
        throw fail(
          'ORDER',
          'The photos and videos have changed. Please try again.',
        );
      await this.prisma.$transaction(
        mediaOrder.map((m, position) =>
          this.prisma.aiStudioMedia.update({
            where: { id: m },
            data: { position },
          }),
        ),
      );
    }
    await this.prisma.aiStudioProject.update({
      where: { id },
      data: { ...rest, updatedAt: new Date() },
    });
    return this.get(salonId, id);
  }

  async remove(salonId: string, id: string): Promise<void> {
    await this.project(salonId, id);
    await this.worker.deleteProject(id);
  }

  /** The same photos, clips and choices as a new project. Files are copied, so either can be deleted. */
  async duplicate(
    userId: string,
    salonId: string,
    id: string,
  ): Promise<AiStudioProjectDto> {
    const p = await this.project(salonId, id);
    const copy = await this.create(userId, salonId, {
      title: `${p.title || 'Project'} (copy)`.slice(0, 80),
      settings: readSettings(p.settings),
    });
    for (const m of p.media.filter(
      (x) => x.status === 'READY' && x.fileKey && x.thumbKey,
    )) {
      const [file, thumb] = await Promise.all([
        this.storage.get(m.fileKey!),
        this.storage.get(m.thumbKey!),
      ]);
      if (!file || !thumb) continue;
      const { analysis, ...data } = m;
      const row = await this.prisma.aiStudioMedia.create({
        data: {
          ...data,
          id: undefined,
          createdAt: undefined,
          analysis: analysis as Prisma.InputJsonValue,
          projectId: copy.id,
          fileKey: null,
          thumbKey: null,
          status: 'FAILED',
        },
      });
      const video = m.kind === 'VIDEO';
      const fileKey = `ai-studio/media/${row.id}/copy.${video ? 'mp4' : 'jpg'}`;
      const thumbKey = `ai-studio/media/${row.id}/copy-thumb.jpg`;
      await this.storage.put(fileKey, file, video ? 'video/mp4' : 'image/jpeg');
      await this.storage.put(thumbKey, thumb, 'image/jpeg');
      await this.prisma.aiStudioMedia.update({
        where: { id: row.id },
        data: { fileKey, thumbKey, status: 'READY' },
      });
    }
    return this.get(salonId, copy.id);
  }

  async markShared(salonId: string, id: string): Promise<void> {
    await this.project(salonId, id);
    await this.prisma.aiStudioProject.update({
      where: { id },
      data: { sharedAt: new Date() },
    });
  }

  // ---------- Photos and videos ----------

  async addMedia(
    salonId: string,
    projectId: string,
    input: CreateAiStudioMediaInput,
  ): Promise<AiStudioMediaDto> {
    await this.project(salonId, projectId);
    if (!this.storage.isConfigured)
      throw fail(
        'NOT_READY',
        'AI Marketing Studio is not ready on the server yet. Please try again later.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const max =
      input.kind === 'PHOTO'
        ? AI_STUDIO_LIMITS.maxPhotoBytes
        : AI_STUDIO_LIMITS.maxVideoBytes;
    if (input.sizeBytes > max)
      throw fail(
        'FILE_TOO_LARGE',
        `This ${input.kind === 'PHOTO' ? 'photo' : 'video'} is too large. The limit is ${max / 1024 / 1024} MB.`,
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`ai-studio-media:${projectId}`}))`,
      );
      const now = await tx.aiStudioMedia.aggregate({
        where: { projectId },
        _count: true,
        _sum: { sizeBytes: true },
        _max: { position: true },
      });
      if (now._count >= AI_STUDIO_LIMITS.maxMediaPerProject)
        throw fail(
          'MEDIA_LIMIT',
          `You can use up to ${AI_STUDIO_LIMITS.maxMediaPerProject} photos and videos in one project.`,
        );
      if (
        (now._sum.sizeBytes ?? 0) + input.sizeBytes >
        AI_STUDIO_LIMITS.maxProjectBytes
      )
        throw fail(
          'PROJECT_TOO_LARGE',
          `The files of one project can be up to ${AI_STUDIO_LIMITS.maxProjectBytes / 1024 / 1024} MB together.`,
          HttpStatus.PAYLOAD_TOO_LARGE,
        );
      return tx.aiStudioMedia.create({
        data: {
          projectId,
          kind: input.kind,
          name: input.name,
          sizeBytes: input.sizeBytes,
          role: input.role,
          position: (now._max.position ?? -1) + 1,
        },
      });
    });
    await this.touch(projectId);
    return mediaDto(row);
  }

  private async media(salonId: string, projectId: string, id: string) {
    const m = await this.prisma.aiStudioMedia.findFirst({
      where: { id, projectId, project: { salonId } },
    });
    if (!m)
      throw fail(
        'MEDIA_NOT_FOUND',
        'This photo or video is no longer in the project.',
        HttpStatus.NOT_FOUND,
      );
    return m;
  }

  /**
   * One piece of a file. The app sends pieces in order and may repeat one after a lost connection;
   * the answer always says how much has arrived, so an upload continues instead of starting again.
   */
  async addChunk(
    salonId: string,
    projectId: string,
    id: string,
    offset: number,
    req: Request,
  ): Promise<{ receivedBytes: number }> {
    // Read to the end first: answering early would cut the connection, which a phone takes for a network fault.
    const parts: Buffer[] = [];
    let got = 0;
    for await (const part of req as AsyncIterable<Buffer>) {
      got += part.length;
      if (got <= AI_STUDIO_LIMITS.chunkBytes) parts.push(part);
      else if (got > 4 * AI_STUDIO_LIMITS.chunkBytes) break; // Not our app; no need to be polite.
    }
    const m = await this.media(salonId, projectId, id);
    if (m.status !== 'UPLOADING' || offset !== m.receivedBytes)
      return { receivedBytes: m.receivedBytes };
    if (got !== Math.min(AI_STUDIO_LIMITS.chunkBytes, m.sizeBytes - offset))
      throw fail(
        'CHUNK',
        'A part of the file was lost on the way. Please try again.',
        HttpStatus.BAD_REQUEST,
      );
    const key = uploadKey(id, offset / AI_STUDIO_LIMITS.chunkBytes);
    await this.storage.delete(key);
    await this.storage.put(
      key,
      Buffer.concat(parts),
      'application/octet-stream',
    );
    const receivedBytes = offset + got;
    await this.prisma.aiStudioMedia.updateMany({
      where: { id, status: 'UPLOADING', receivedBytes: offset },
      data: { receivedBytes },
    });
    return { receivedBytes };
  }

  async completeUpload(
    salonId: string,
    projectId: string,
    id: string,
  ): Promise<AiStudioMediaDto> {
    const m = await this.media(salonId, projectId, id);
    if (m.status === 'UPLOADING') {
      if (m.receivedBytes !== m.sizeBytes)
        throw fail('UPLOAD_INCOMPLETE', 'The upload is not finished yet.');
      await this.prisma.aiStudioMedia.updateMany({
        where: { id, status: 'UPLOADING' },
        data: { status: 'QUEUED' },
      });
      this.worker.kick();
    }
    return mediaDto(await this.media(salonId, projectId, id));
  }

  async updateMedia(
    salonId: string,
    projectId: string,
    id: string,
    input: UpdateAiStudioMediaInput,
  ): Promise<AiStudioProjectDto> {
    await this.media(salonId, projectId, id);
    const { focus, ...rest } = input;
    await this.prisma.aiStudioMedia.update({
      where: { id },
      data: {
        ...rest,
        ...(focus === undefined
          ? {}
          : { focusX: focus?.x ?? null, focusY: focus?.y ?? null }),
      },
    });
    await this.touch(projectId);
    return this.get(salonId, projectId);
  }

  async removeMedia(
    salonId: string,
    projectId: string,
    id: string,
  ): Promise<void> {
    const m = await this.media(salonId, projectId, id);
    await this.prisma.aiStudioMedia.deleteMany({ where: { id } });
    this.worker.abort(id);
    await this.worker.deleteMediaFiles(m);
    await this.touch(projectId);
  }

  private touch(id: string) {
    return this.prisma.aiStudioProject.updateMany({
      where: { id },
      data: { updatedAt: new Date() },
    });
  }

  // ---------- Making the video ----------

  async render(
    userId: string,
    salonId: string,
    projectId: string,
    input: CreateAiStudioRenderInput,
  ): Promise<AiStudioRenderDto> {
    const s = await this.settings.requireOpen(salonId);
    if ((await this.settings.problems()).length)
      throw fail(
        'NOT_READY',
        'AI Marketing Studio is not ready on the server yet. Please try again later.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const row = await this.prisma.$transaction(async (tx) => {
      // One shop's requests take turns, so two quick taps cannot spend the same last credit.
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`ai-studio-render:${salonId}`}))`,
      );
      const again = await tx.aiStudioRender.findUnique({
        where: {
          salonId_requestKey: { salonId, requestKey: input.requestKey },
        },
      });
      if (again) return again;
      const p = await tx.aiStudioProject.findFirst({
        where: { id: projectId, salonId },
        include: {
          media: true,
          renders: { where: { status: { in: ['QUEUED', 'RUNNING'] } } },
        },
      });
      if (!p)
        throw fail(
          'PROJECT_NOT_FOUND',
          'This project no longer exists.',
          HttpStatus.NOT_FOUND,
        );
      if (p.renders.length) return p.renders[0];
      if (
        p.media.some((m) =>
          ['UPLOADING', 'QUEUED', 'PROCESSING'].includes(m.status),
        )
      )
        throw fail(
          'MEDIA_BUSY',
          'Your photos and videos are still getting ready. Please wait a moment.',
        );
      if (!p.media.some((m) => m.status === 'READY'))
        throw fail('NO_MEDIA', 'Add at least one photo or video first.');
      const credits = await this.settings.credits(tx, salonId, s);
      if (credits.totalLeft < 1)
        throw fail(
          'NO_CREDITS',
          'You have used all your credits for this month. New free credits come on the 1st.',
          HttpStatus.PAYMENT_REQUIRED,
        );
      const { dayStart } = istWindowStarts(new Date());
      if (
        (await tx.aiStudioRender.count({
          where: { salonId, createdAt: { gte: dayStart }, status: COUNTS },
        })) >= s.maxDailyRendersPerSalon
      )
        throw fail(
          'DAILY_LIMIT',
          'You have reached the limit for today. Please continue tomorrow.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      const settings = readSettings(p.settings);
      return tx.aiStudioRender.create({
        data: {
          projectId,
          salonId,
          requestedBy: userId,
          requestKey: input.requestKey,
          kind: settings.kind,
          creditSource: credits.freeLeft ? 'FREE' : 'BONUS',
          consentAt: new Date(),
          settings,
        },
      });
    });
    this.worker.kick();
    return renderDto(row);
  }

  async cancel(
    salonId: string,
    projectId: string,
    id: string,
  ): Promise<AiStudioRenderDto> {
    const where = { id, projectId, salonId };
    await this.prisma.aiStudioRender.updateMany({
      where: { ...where, status: { in: ['QUEUED', 'RUNNING'] } },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    });
    const row = await this.prisma.aiStudioRender.findFirst({ where });
    if (!row)
      throw fail(
        'RENDER_NOT_FOUND',
        'This video no longer exists.',
        HttpStatus.NOT_FOUND,
      );
    if (row.status === 'CANCELLED') this.worker.abort(id);
    return renderDto(row);
  }

  async captions(
    salonId: string,
    projectId: string,
    input: AiStudioCaptionInput,
  ): Promise<AiStudioCaptionDto> {
    const settings = readSettings(
      (await this.project(salonId, projectId)).settings,
    );
    const [facts, service, offers] = await Promise.all([
      this.brands.facts(salonId),
      settings.serviceId
        ? this.prisma.service.findFirst({
            where: { id: settings.serviceId, salonId },
            select: { name: true },
          })
        : null,
      this.liveOffers(salonId),
    ]);
    return writeCaption(input, {
      ...facts,
      serviceName: service?.name ?? null,
      offer: settings.offerText || offers[0]?.text || null,
    });
  }
}
