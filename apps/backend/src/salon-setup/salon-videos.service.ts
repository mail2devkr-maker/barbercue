import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type SalonVideo } from '@prisma/client';
import { SALON_VIDEO_UPLOAD, type SalonVideoDto } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import {
  SalonAccessService,
  type SalonAccessActor,
} from '../common/salon-access/salon-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { ObjectStorageService } from '../storage/object-storage.service';
import {
  blankVideoMetadata,
  detectVideoMimeType,
  extensionForVideo,
  videoExtensionMatches,
} from '../storage/video-signature';

const MAX_MB = SALON_VIDEO_UPLOAD.maxTotalBytes / (1024 * 1024);

/**
 * The shop's videos (owner dashboard, "Photos & Videos"). Same access rule and same storage as
 * SalonPhotosService. Videos are returned by this service only; no public route includes them.
 */
@Injectable()
export class SalonVideosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
    private readonly storage: ObjectStorageService,
  ) {}

  async list(userId: string, salonId: string): Promise<SalonVideoDto[]> {
    await this.salonAccess.assertOwnerOrAdminAccess(userId, salonId);
    const videos = await this.prisma.salonVideo.findMany({
      where: { salonId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return videos.map((v) => this.toDto(v));
  }

  async upload(
    userId: string,
    salonId: string,
    file: Express.Multer.File | undefined,
  ): Promise<SalonVideoDto> {
    const actor = await this.salonAccess.assertOwnerOrAdminAccess(
      userId,
      salonId,
    );
    // A quick refusal before anything is stored. The check that counts is the locked one below.
    await this.assertRoom(this.prisma, salonId, 0);
    const mimeType = this.validate(file);
    await this.assertRoom(this.prisma, salonId, file!.buffer.length);
    blankVideoMetadata(file!.buffer);
    const url = await this.store(
      `salons/${salonId}/videos/${randomUUID()}.${extensionForVideo(mimeType)}`,
      file!.buffer,
      mimeType,
    );

    try {
      const video = await this.prisma.$transaction(async (tx) => {
        // Uploads for one shop take turns here, so simultaneous ones cannot all see a free place.
        await tx.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`salon-videos:${salonId}`}))`,
        );
        await this.assertRoom(tx, salonId, file!.buffer.length);
        const created = await tx.salonVideo.create({
          data: { salonId, url, mimeType, sizeBytes: file!.buffer.length },
        });
        await this.logAdmin(
          tx,
          actor,
          userId,
          'ADMIN_SALON_VIDEO_ADDED',
          created,
        );
        return created;
      });
      return this.toDto(video);
    } catch (error) {
      await this.storage.deleteObject(url).catch(() => undefined);
      throw error;
    }
  }

  async remove(
    userId: string,
    salonId: string,
    videoId: string,
  ): Promise<void> {
    const actor = await this.salonAccess.assertOwnerOrAdminAccess(
      userId,
      salonId,
    );
    const notFound = () =>
      new AppException(
        'VIDEO_NOT_FOUND',
        'Video not found.',
        HttpStatus.NOT_FOUND,
      );
    // Always scoped by salonId: an id alone would reach another shop's video.
    const where = { id: videoId, salonId };
    const video = await this.prisma.salonVideo.findFirst({ where });
    if (!video) throw notFound();
    await this.prisma.$transaction(async (tx) => {
      if ((await tx.salonVideo.deleteMany({ where })).count === 0)
        throw notFound();
      await this.logAdmin(
        tx,
        actor,
        userId,
        'ADMIN_SALON_VIDEO_REMOVED',
        video,
      );
    });
    // Best effort: the video is already gone for the owner, and the driver logs its own failures.
    await this.storage.deleteObject(video.url).catch(() => undefined);
  }

  /** Room for one more video of `bytes`: at most three videos, and 3 MB for all of them together. */
  private async assertRoom(
    db: Prisma.TransactionClient,
    salonId: string,
    bytes: number,
  ): Promise<void> {
    const used = await db.salonVideo.aggregate({
      where: { salonId },
      _count: true,
      _sum: { sizeBytes: true },
    });
    if (used._count >= SALON_VIDEO_UPLOAD.maxPerSalon) {
      throw new AppException(
        'VIDEO_LIMIT_REACHED',
        `You can add up to ${SALON_VIDEO_UPLOAD.maxPerSalon} videos. Remove one to add another.`,
        HttpStatus.CONFLICT,
      );
    }
    if ((used._sum.sizeBytes ?? 0) + bytes > SALON_VIDEO_UPLOAD.maxTotalBytes) {
      throw new AppException(
        'VIDEO_TOTAL_SIZE_REACHED',
        `All your videos together can be up to ${MAX_MB} MB. Remove one or choose a smaller video.`,
        HttpStatus.CONFLICT,
      );
    }
  }

  private validate(file: Express.Multer.File | undefined) {
    if (!file?.buffer?.length) {
      throw new AppException(
        'VIDEO_FILE_REQUIRED',
        'Please choose a video to upload.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (file.buffer.length > SALON_VIDEO_UPLOAD.maxTotalBytes) {
      throw new AppException(
        'VIDEO_TOO_LARGE',
        `That video is too large. All your videos together can be up to ${MAX_MB} MB.`,
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }
    const mimeType = detectVideoMimeType(file.buffer);
    if (!mimeType || !videoExtensionMatches(file.originalname, mimeType)) {
      throw new AppException(
        'VIDEO_UNSUPPORTED_TYPE',
        'That file is not a supported video. Please upload a complete MP4, MOV or WebM video.',
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      );
    }
    return mimeType;
  }

  /** Storage errors are worded for photos (and suggest pasting a link), so reword them here. */
  private async store(
    key: string,
    body: Buffer,
    mimeType: string,
  ): Promise<string> {
    if (!this.storage.isConfigured) {
      throw new AppException(
        'OBJECT_STORAGE_NOT_CONFIGURED',
        'Video uploads are not available yet. Please try again later.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    try {
      return await this.storage.putPublicObject(key, body, mimeType);
    } catch {
      throw new AppException(
        'VIDEO_UPLOAD_FAILED',
        'Could not save that video. Please try again.',
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  /** Admin and Co-Founder changes to a shop are audited, as they are for photos. */
  private async logAdmin(
    tx: Prisma.TransactionClient,
    actor: SalonAccessActor,
    userId: string,
    action: string,
    video: SalonVideo,
  ): Promise<void> {
    if (actor === 'OWNER') return;
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        action,
        entityType: 'SalonVideo',
        entityId: video.id,
        metadata: { salonId: video.salonId, url: video.url },
      },
    });
  }

  private toDto(v: SalonVideo): SalonVideoDto {
    return {
      id: v.id,
      url: v.url,
      mimeType: v.mimeType,
      sizeBytes: v.sizeBytes,
      createdAt: v.createdAt.toISOString(),
    };
  }
}
