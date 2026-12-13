import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { BookingStatus } from '@prisma/client';
import { STYLE_LOOK_LIMITS, type StyleLookDto } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { detectImageMimeType } from '../storage/image-signature';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';

/**
 * AI Style Gallery (owner request, 8 Dec). Customers make hair/beard looks with Google AI Mode on
 * their own device (FastQue never calls Google), bring the pictures back here, and pick one "for my
 * next visit". That look is attached to their next booking or queue join, so the salon's staff can
 * see what the customer wants before they arrive.
 *
 * Privacy: pictures go to private object storage only (no public URL), are re-encoded (EXIF/GPS
 * stripped), and are readable by the customer, and by staff/owners of a salon the customer attached
 * the look to, for STYLE_LOOK_LIMITS.salonAccessDays after that visit. Platform admins get no path.
 */
const MAX_SIDE = 1600;
const DAY_MS = 24 * 60 * 60 * 1000;

const lookNotFound = () =>
  new AppException('STYLE_LOOK_NOT_FOUND', 'That look was not found.', HttpStatus.NOT_FOUND);

function toDto(look: {
  id: string;
  label: string | null;
  useNext: boolean;
  createdAt: Date;
}): StyleLookDto {
  return {
    id: look.id,
    label: look.label,
    useNext: look.useNext,
    createdAt: look.createdAt.toISOString(),
  };
}

/** Cleans an optional caption ("Textured crop", "Short beard"); empty means none. */
export function cleanLookLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const printable = [...raw].map((c) => (c < ' ' || c === '\u007f' ? ' ' : c)).join('');
  const label = printable.replace(/\s+/g, ' ').trim();
  return label ? label.slice(0, 80) : null;
}

/**
 * Moves the customer's "use for my next visit" look onto a just-created booking or queue entry
 * and clears the flag, so one pick is used exactly once. Never throws: a booking or queue join
 * must not fail because of a look picture. Returns the attached look id, or null.
 */
export async function attachNextStyleLook(
  prisma: PrismaService,
  customerId: string,
  target: { bookingId: string } | { queueEntryId: string },
): Promise<string | null> {
  try {
    const look = await prisma.styleLook.findFirst({
      where: { customerId, useNext: true },
      select: { id: true },
    });
    if (!look) return null;
    // Claim it atomically: a concurrent booking + queue join cannot both take the same pick.
    const claimed = await prisma.styleLook.updateMany({
      where: { id: look.id, useNext: true },
      data: { useNext: false },
    });
    if (claimed.count !== 1) return null;
    try {
      if ('bookingId' in target) {
        await prisma.booking.update({
          where: { id: target.bookingId },
          data: { styleLookId: look.id },
        });
      } else {
        await prisma.queueEntry.update({
          where: { id: target.queueEntryId },
          data: { styleLookId: look.id },
        });
      }
    } catch (err) {
      // Give the pick back so the customer's next visit still gets it.
      await prisma.styleLook.updateMany({ where: { id: look.id }, data: { useNext: true } });
      throw err;
    }
    return look.id;
  } catch (err) {
    new Logger('StyleLooks').warn(
      `Could not attach the next look: ${err instanceof Error ? err.message : 'unknown error'}`,
    );
    return null;
  }
}

@Injectable()
export class StyleLooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: PrivateObjectStorageService,
    private readonly salonAccess: SalonAccessService,
  ) {}

  async list(customerId: string): Promise<StyleLookDto[]> {
    const looks = await this.prisma.styleLook.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      take: STYLE_LOOK_LIMITS.maxLooks,
    });
    return looks.map(toDto);
  }

  async add(
    customerId: string,
    file: { buffer: Buffer } | undefined,
    rawLabel: unknown,
  ): Promise<StyleLookDto> {
    if (!file?.buffer?.length) {
      throw new AppException('STYLE_LOOK_IMAGE_REQUIRED', 'Choose a picture to save.', HttpStatus.BAD_REQUEST);
    }
    if (file.buffer.length > STYLE_LOOK_LIMITS.maxBytes) {
      throw new AppException('STYLE_LOOK_TOO_LARGE', 'That picture is too large (8 MB max).', HttpStatus.PAYLOAD_TOO_LARGE);
    }
    if (!detectImageMimeType(file.buffer)) {
      throw new AppException('STYLE_LOOK_BAD_IMAGE', 'Save a JPG, PNG or WebP picture.', HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    }
    const count = await this.prisma.styleLook.count({ where: { customerId } });
    if (count >= STYLE_LOOK_LIMITS.maxLooks) {
      throw new AppException(
        'STYLE_LOOK_LIMIT',
        `Your gallery is full (${STYLE_LOOK_LIMITS.maxLooks} looks). Delete one to add another.`,
        HttpStatus.CONFLICT,
      );
    }
    let jpeg: Buffer;
    try {
      // Re-encoding drops EXIF/GPS and anything hidden in the file; rotate() keeps it upright.
      jpeg = await sharp(file.buffer, { failOn: 'error', limitInputPixels: 40_000_000 })
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
    } catch {
      throw new AppException('STYLE_LOOK_BAD_IMAGE', 'That picture could not be read. Try another one.', HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    }
    const imageKey = `style-looks/${customerId}/${randomUUID()}.jpg`;
    await this.files.put(imageKey, jpeg, 'image/jpeg');
    try {
      const look = await this.prisma.styleLook.create({
        data: { customerId, imageKey, imageType: 'image/jpeg', label: cleanLookLabel(rawLabel) },
      });
      return toDto(look);
    } catch (err) {
      await this.files.delete(imageKey);
      throw err;
    }
  }

  private async own(customerId: string, id: string) {
    const look = await this.prisma.styleLook.findFirst({ where: { id, customerId } });
    if (!look) throw lookNotFound();
    return look;
  }

  async image(customerId: string, id: string): Promise<{ body: Buffer; type: string }> {
    const look = await this.own(customerId, id);
    return this.read(look);
  }

  /** Marks one look for the next booking/queue join (clearing any other), or clears it. */
  async setUseNext(customerId: string, id: string, on: boolean): Promise<StyleLookDto> {
    await this.own(customerId, id);
    const look = await this.prisma.$transaction(async (tx) => {
      await tx.styleLook.updateMany({
        where: { customerId, useNext: true, ...(on ? { NOT: { id } } : {}) },
        data: { useNext: false },
      });
      return tx.styleLook.update({ where: { id }, data: { useNext: on } });
    });
    return toDto(look);
  }

  /** Removes the look everywhere, including from salons it was shared with. */
  async remove(customerId: string, id: string): Promise<{ deleted: true }> {
    const look = await this.own(customerId, id);
    await this.prisma.styleLook.delete({ where: { id: look.id } });
    await this.files.delete(look.imageKey);
    return { deleted: true };
  }

  /**
   * A salon's staff/owner opening a customer's look: only when that look is attached to one of
   * this salon's bookings (not cancelled) or queue visits within the access window.
   */
  async salonImage(
    userId: string,
    salonId: string,
    id: string,
    now: Date = new Date(),
  ): Promise<{ body: Buffer; type: string }> {
    await this.salonAccess.assertAccess(userId, salonId);
    const since = new Date(now.getTime() - STYLE_LOOK_LIMITS.salonAccessDays * DAY_MS);
    const look = await this.prisma.styleLook.findFirst({
      where: {
        id,
        OR: [
          {
            bookings: {
              some: { salonId, slotEnd: { gte: since }, status: { not: BookingStatus.CANCELLED } },
            },
          },
          { queueEntries: { some: { salonId, joinedAt: { gte: since } } } },
        ],
      },
    });
    if (!look) throw lookNotFound();
    return this.read(look);
  }

  private async read(look: { imageKey: string; imageType: string }) {
    const body = await this.files.get(look.imageKey);
    if (!body) throw lookNotFound();
    return { body, type: look.imageType };
  }
}
