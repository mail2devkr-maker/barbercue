import { randomUUID } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import {
  SALON_OWN_PHOTOS_MAX,
  SALON_PHOTO_UPLOAD,
  type SalonDeskPhotoDto,
  type SalonOwnPhotoSource,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { detectImageMimeType } from '../storage/image-signature';
import { ObjectStorageService } from '../storage/object-storage.service';
import { srFail } from './sr-support';

/**
 * Real photos of salons that have not joined: sent by the salon, which agreed to have them shown, or taken by
 * our own team. The person who adds one says which. Google's photos are never kept here.
 */
@Injectable()
export class SrPhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorageService,
  ) {}

  async add(
    prospectId: string,
    source: SalonOwnPhotoSource,
    file: Express.Multer.File | undefined,
    userId: string,
  ): Promise<SalonDeskPhotoDto> {
    const salon = await this.prisma.liProspect.findUnique({
      where: { id: prospectId },
      select: { requestListing: { select: { status: true } } },
    });
    if (!salon)
      throw srFail('NOT_FOUND', 'Salon not found.', HttpStatus.NOT_FOUND);
    if (salon.requestListing?.status === 'HIDDEN')
      throw srFail(
        'HIDDEN',
        'This salon is not shown, so it cannot have photos.',
        HttpStatus.CONFLICT,
      );
    await this.room(this.prisma, prospectId);
    const picture = await this.clean(file);
    const url = await this.storage.putPublicObject(
      `salon-requests/${prospectId}/${randomUUID()}.jpg`,
      picture.data,
      'image/jpeg',
    );
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Photos sent together are counted one after another.
        await tx.$queryRaw`SELECT "id" FROM "li_prospects" WHERE "id" = ${prospectId}::uuid FOR UPDATE`;
        await this.room(tx, prospectId);
        const row = await tx.srPhoto.create({
          data: {
            prospectId,
            url,
            width: picture.info.width,
            height: picture.info.height,
            source,
            addedById: userId,
          },
        });
        return { id: row.id, url: row.url };
      });
    } catch (e) {
      await this.storage.deleteObject(url);
      throw e;
    }
  }

  async remove(id: string): Promise<{ ok: true }> {
    const row = await this.prisma.srPhoto.findUnique({ where: { id } });
    if (row) {
      await this.prisma.srPhoto.deleteMany({ where: { id } });
      await this.storage.deleteObject(row.url);
    }
    return { ok: true };
  }

  /** The salon does not want to be shown: its photos go too. */
  async removeAll(prospectId: string): Promise<void> {
    const rows = await this.prisma.srPhoto.findMany({ where: { prospectId } });
    await this.prisma.srPhoto.deleteMany({
      where: { id: { in: rows.map((r) => r.id) } },
    });
    for (const r of rows) await this.storage.deleteObject(r.url);
  }

  private async room(
    db: Pick<PrismaService, 'srPhoto'>,
    prospectId: string,
  ): Promise<void> {
    if (
      (await db.srPhoto.count({ where: { prospectId } })) >=
      SALON_OWN_PHOTOS_MAX
    )
      throw srFail(
        'PHOTOS_FULL',
        `A salon can have ${SALON_OWN_PHOTOS_MAX} photos. Remove one first.`,
        HttpStatus.CONFLICT,
      );
  }

  /** Decoded and written again: the right way up, a sensible size, and without the place stored in the file. */
  private async clean(file: Express.Multer.File | undefined) {
    if (!file?.buffer?.length)
      throw srFail('PHOTO', 'Please choose a photo.');
    if (file.buffer.length > SALON_PHOTO_UPLOAD.maxBytes)
      throw srFail(
        'PHOTO_SIZE',
        `That photo is too large. Please choose one under ${Math.floor(SALON_PHOTO_UPLOAD.maxBytes / 1_048_576)} MB.`,
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    const bad = () =>
      srFail(
        'PHOTO_TYPE',
        'That file is not a photo we can use. Please choose a JPG, PNG or WebP.',
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      );
    if (!detectImageMimeType(file.buffer)) throw bad();
    try {
      return await sharp(file.buffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
    } catch {
      throw bad();
    }
  }
}
