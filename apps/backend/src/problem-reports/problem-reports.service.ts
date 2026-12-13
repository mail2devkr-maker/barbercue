import { randomUUID } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, ProblemReportPriority, ProblemReportStatus } from '@prisma/client';
import {
  PROBLEM_REPORT_AUTO_REPLY,
  PROBLEM_REPORT_DAILY_LIMIT,
  PROBLEM_REPORT_IMAGE_MAX_BYTES,
  PROBLEM_REPORT_MAX_IMAGES,
  PROBLEM_REPORT_PRIORITY_ROLES,
  type ProblemReportAdminDto,
  type ProblemReportAdminUpdateInput,
  type ProblemReportCreateInput,
  type ProblemReportDto,
  type ProblemReportListDto,
  type ProblemReportListQuery,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { detectImageMimeType } from '../storage/image-signature';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';

const PAGE_SIZE = 30;
const DONE: ProblemReportStatus[] = ['FIXED', 'NOT_VALID', 'CLOSED'];

const include = {
  images: { orderBy: { createdAt: 'asc' } },
  messages: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ProblemReportInclude;
type Row = Prisma.ProblemReportGetPayload<{ include: typeof include }>;

const notFound = () =>
  new AppException('PROBLEM_REPORT_NOT_FOUND', 'Report not found.', HttpStatus.NOT_FOUND);

@Injectable()
export class ProblemReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  /** Reporter view: never shows the team's private note or who on the team replied. */
  toDto(r: Row): ProblemReportDto {
    return {
      id: r.id,
      number: r.number,
      priority: r.priority,
      status: r.status,
      category: r.category,
      description: r.description,
      pageUrl: r.pageUrl,
      platform: r.platform,
      appVersion: r.appVersion,
      images: r.images.map((i) => ({ id: i.id, mimeType: i.mimeType, sizeBytes: i.sizeBytes })),
      messages: r.messages.map((m) => ({
        id: m.id,
        from: m.fromFastQue ? 'FASTQUE' : 'REPORTER',
        body: m.body,
        createdAt: m.createdAt.toISOString(),
      })),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
    };
  }

  private async priorityFor(userId: string): Promise<ProblemReportPriority> {
    // Read the stored roles, not the session's scoped roles: a co-founder reporting from a customer
    // login is still a co-founder.
    const hit = await this.prisma.userRole.findFirst({
      where: { userId, role: { in: [...PROBLEM_REPORT_PRIORITY_ROLES] } },
      select: { userId: true },
    });
    return hit ? 'CO_FOUNDER' : 'GENERAL';
  }

  async create(
    userId: string,
    input: ProblemReportCreateInput,
    files: Express.Multer.File[] | undefined,
    userAgent: string | undefined,
  ): Promise<ProblemReportDto> {
    const images = files ?? [];
    if (images.length > PROBLEM_REPORT_MAX_IMAGES) {
      throw new AppException(
        'PROBLEM_REPORT_TOO_MANY_IMAGES',
        `Attach at most ${PROBLEM_REPORT_MAX_IMAGES} screenshots.`,
      );
    }
    const checked = images.map((f) => {
      if (f.size > PROBLEM_REPORT_IMAGE_MAX_BYTES) {
        throw new AppException('PROBLEM_REPORT_IMAGE_TOO_LARGE', 'Each screenshot must be 5 MB or smaller.');
      }
      const mime = detectImageMimeType(f.buffer);
      if (!mime) {
        throw new AppException('PROBLEM_REPORT_IMAGE_TYPE', 'Screenshots must be JPG, PNG or WebP images.');
      }
      return { buffer: f.buffer, mime };
    });

    const since = new Date(Date.now() - 24 * 3600_000);
    const recent = await this.prisma.problemReport.count({
      where: { reporterUserId: userId, createdAt: { gte: since } },
    });
    if (recent >= PROBLEM_REPORT_DAILY_LIMIT) {
      throw new AppException(
        'PROBLEM_REPORT_DAILY_LIMIT',
        'You have sent many reports today. Please add details to an existing report instead.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const priority = await this.priorityFor(userId);
    // Upload first so a database row never points at a missing file; a failed upload leaves
    // nothing behind in the database.
    const stored: { key: string; mime: string; size: number }[] = [];
    for (const img of checked) {
      const key = `problem-reports/${randomUUID()}`;
      await this.storage.put(key, img.buffer, img.mime);
      stored.push({ key, mime: img.mime, size: img.buffer.length });
    }
    try {
      const row = await this.prisma.problemReport.create({
        data: {
          reporterUserId: userId,
          priority,
          description: input.description,
          pageUrl: input.pageUrl ?? null,
          platform: input.platform ?? null,
          appVersion: input.appVersion ?? null,
          userAgent: userAgent?.slice(0, 300) ?? null,
          images: { create: stored.map((s) => ({ storageKey: s.key, mimeType: s.mime, sizeBytes: s.size })) },
          messages: { create: { fromFastQue: true, body: PROBLEM_REPORT_AUTO_REPLY } },
        },
        include,
      });
      return this.toDto(row);
    } catch (err) {
      await Promise.all(stored.map((s) => this.storage.delete(s.key).catch(() => undefined)));
      throw err;
    }
  }

  async listMine(userId: string): Promise<ProblemReportDto[]> {
    const rows = await this.prisma.problemReport.findMany({
      where: { reporterUserId: userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include,
    });
    return rows.map((r) => this.toDto(r));
  }

  private async ownRow(userId: string, id: string): Promise<Row> {
    const row = await this.prisma.problemReport.findFirst({ where: { id, reporterUserId: userId }, include });
    if (!row) throw notFound();
    return row;
  }

  async getMine(userId: string, id: string): Promise<ProblemReportDto> {
    return this.toDto(await this.ownRow(userId, id));
  }

  async replyAsReporter(userId: string, id: string, body: string): Promise<ProblemReportDto> {
    const row = await this.ownRow(userId, id);
    await this.prisma.problemReportMessage.create({
      data: { reportId: row.id, authorUserId: userId, fromFastQue: false, body },
    });
    // A reporter writing back on a closed report re-opens it for review.
    if (DONE.includes(row.status)) {
      await this.prisma.problemReport.update({
        where: { id: row.id },
        data: { status: 'IN_REVIEW', resolvedAt: null },
      });
    }
    return this.getMine(userId, id);
  }

  /**
   * The app attaches screenshots one at a time after creating the report: React Native's fetch
   * multipart with file parts fails on Android, and the app's native uploader sends one file per
   * request (see apiUploadImage in apps/mobile/lib/api.ts).
   */
  async addImageAsReporter(
    userId: string,
    id: string,
    file: Express.Multer.File | undefined,
  ): Promise<ProblemReportDto> {
    const row = await this.ownRow(userId, id);
    if (!file) throw new AppException('PROBLEM_REPORT_IMAGE_MISSING', 'Choose a screenshot to attach.');
    if (row.images.length >= PROBLEM_REPORT_MAX_IMAGES) {
      throw new AppException(
        'PROBLEM_REPORT_TOO_MANY_IMAGES',
        `Attach at most ${PROBLEM_REPORT_MAX_IMAGES} screenshots.`,
      );
    }
    if (file.size > PROBLEM_REPORT_IMAGE_MAX_BYTES) {
      throw new AppException('PROBLEM_REPORT_IMAGE_TOO_LARGE', 'Each screenshot must be 5 MB or smaller.');
    }
    const mime = detectImageMimeType(file.buffer);
    if (!mime) {
      throw new AppException('PROBLEM_REPORT_IMAGE_TYPE', 'Screenshots must be JPG, PNG or WebP images.');
    }
    const key = `problem-reports/${randomUUID()}`;
    await this.storage.put(key, file.buffer, mime);
    try {
      await this.prisma.problemReportImage.create({
        data: { reportId: row.id, storageKey: key, mimeType: mime, sizeBytes: file.buffer.length },
      });
    } catch (err) {
      await this.storage.delete(key).catch(() => undefined);
      throw err;
    }
    return this.getMine(userId, id);
  }

  async imageForReporter(userId: string, imageId: string) {
    const img = await this.prisma.problemReportImage.findFirst({
      where: { id: imageId, report: { reporterUserId: userId } },
    });
    return this.loadImage(img);
  }

  // ---------- admin ----------

  private async toAdminDto(r: Row): Promise<ProblemReportAdminDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: r.reporterUserId },
      select: { email: true, phone: true, roles: { select: { role: true } } },
    });
    return {
      ...this.toDto(r),
      reporter: {
        id: r.reporterUserId,
        label: user?.email ?? user?.phone ?? `User ${r.reporterUserId.slice(0, 8)}`,
        roles: (user?.roles ?? []).map((x) => x.role),
      },
      internalNote: r.internalNote,
      fixReference: r.fixReference,
    };
  }

  async adminList(q: ProblemReportListQuery): Promise<ProblemReportListDto<ProblemReportAdminDto>> {
    const rows = await this.prisma.problemReport.findMany({
      where: { ...(q.priority ? { priority: q.priority } : {}), ...(q.status ? { status: q.status } : {}) },
      orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      include,
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      items: await Promise.all(page.map((r) => this.toAdminDto(r))),
      nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
    };
  }

  async adminGet(id: string): Promise<ProblemReportAdminDto> {
    const row = await this.prisma.problemReport.findUnique({ where: { id }, include });
    if (!row) throw notFound();
    return this.toAdminDto(row);
  }

  async adminUpdate(id: string, input: ProblemReportAdminUpdateInput): Promise<ProblemReportAdminDto> {
    const row = await this.prisma.problemReport.findUnique({ where: { id } });
    if (!row) throw notFound();
    const data: Prisma.ProblemReportUpdateInput = {};
    if (input.status) {
      data.status = input.status;
      data.resolvedAt = DONE.includes(input.status) ? new Date() : null;
    }
    if (input.category !== undefined) data.category = input.category;
    if (input.internalNote !== undefined) data.internalNote = input.internalNote;
    if (input.fixReference !== undefined) data.fixReference = input.fixReference;
    await this.prisma.problemReport.update({ where: { id }, data });
    return this.adminGet(id);
  }

  async adminReply(adminUserId: string, id: string, body: string): Promise<ProblemReportAdminDto> {
    const row = await this.prisma.problemReport.findUnique({ where: { id }, select: { id: true } });
    if (!row) throw notFound();
    await this.prisma.problemReportMessage.create({
      data: { reportId: id, authorUserId: adminUserId, fromFastQue: true, body },
    });
    return this.adminGet(id);
  }

  async imageForAdmin(imageId: string) {
    return this.loadImage(await this.prisma.problemReportImage.findUnique({ where: { id: imageId } }));
  }

  private async loadImage(img: { storageKey: string; mimeType: string } | null) {
    if (!img) throw notFound();
    const body = await this.storage.get(img.storageKey);
    if (!body) throw notFound();
    return { body, mimeType: img.mimeType };
  }
}
