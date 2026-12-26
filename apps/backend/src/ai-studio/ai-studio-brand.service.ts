import { HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type {
  AiStudioBrandDto,
  UpdateAiStudioBrandInput,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildPublicQueueUrl,
  PublicQueueTokenService,
} from '../public-queue/public-queue-token.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import type { Brand } from './engine/overlays';
import { filePath } from './ai-studio.dto';

export const LOGO_MAX_BYTES = 5 * 1024 * 1024;

/** The shop's look, filled in from what FastQue already knows about the shop. */
@Injectable()
export class AiStudioBrandService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: PublicQueueTokenService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  private async load(salonId: string) {
    const [salon, brand, token] = await Promise.all([
      this.prisma.salon.findUniqueOrThrow({
        where: { id: salonId },
        select: {
          name: true,
          phone: true,
          showPhoneToCustomers: true,
          addressLine: true,
          localityText: true,
          locality: { select: { name: true } },
          city: { select: { name: true } },
        },
      }),
      this.prisma.aiStudioBrand.findUnique({ where: { salonId } }),
      this.tokens.getOrCreateToken(salonId),
    ]);
    const area = salon.localityText || salon.locality?.name || null;
    return {
      brand,
      area,
      city: salon.city.name,
      salonName: salon.name,
      // A shop that hides its number from customers does not want it in a public video either.
      phone: salon.showPhoneToCustomers ? salon.phone : null,
      address: [area ?? salon.addressLine, salon.city.name]
        .filter((v, i, all) => v && all.indexOf(v) === i)
        .join(', '),
      bookingUrl: buildPublicQueueUrl(token),
    };
  }

  async get(salonId: string): Promise<AiStudioBrandDto> {
    const { brand, salonName, phone, address, bookingUrl } =
      await this.load(salonId);
    return {
      salonName,
      phone,
      address,
      bookingUrl,
      accentColor: brand?.accentColor ?? null,
      tagline: brand?.tagline ?? '',
      instagram: brand?.instagram ?? '',
      logoUrl: brand?.logoKey ? filePath(brand.logoKey) : null,
    };
  }

  async facts(salonId: string) {
    const { salonName, city, area, phone, bookingUrl } =
      await this.load(salonId);
    return { salonName, city, area, phone, bookingUrl };
  }

  async forRender(
    salonId: string,
  ): Promise<Brand & { accentColor: string | null }> {
    const { brand, salonName, phone, address, bookingUrl } =
      await this.load(salonId);
    const logo = brand?.logoKey ? await this.storage.get(brand.logoKey) : null;
    return {
      salonName,
      phone,
      address,
      bookingUrl,
      tagline:
        brand?.tagline ||
        (brand?.instagram ? `@${brand.instagram.replace(/^@/, '')}` : ''),
      logo,
      accentColor: brand?.accentColor ?? null,
    };
  }

  async update(
    salonId: string,
    input: UpdateAiStudioBrandInput,
  ): Promise<AiStudioBrandDto> {
    await this.prisma.aiStudioBrand.upsert({
      where: { salonId },
      create: { salonId, ...input },
      update: input,
    });
    return this.get(salonId);
  }

  async setLogo(
    salonId: string,
    file: Express.Multer.File | undefined,
  ): Promise<AiStudioBrandDto> {
    const bad = (message: string) =>
      new AppException('AI_STUDIO_LOGO', message, HttpStatus.BAD_REQUEST);
    if (!file?.buffer?.length) throw bad('Please choose a logo picture.');
    let png: Buffer;
    try {
      const picture = sharp(file.buffer, { limitInputPixels: 40_000_000 });
      const { format } = await picture.metadata();
      if (!format || !['jpeg', 'png', 'webp'].includes(format))
        throw new Error('type');
      png = await picture
        .rotate()
        .resize(800, 800, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
    } catch {
      throw bad(
        'This picture cannot be used. Please choose a JPG, PNG or WebP picture.',
      );
    }
    const old = await this.prisma.aiStudioBrand.findUnique({
      where: { salonId },
    });
    const logoKey = `ai-studio/brands/${salonId}/${randomUUID()}.png`;
    await this.storage.put(logoKey, png, 'image/png');
    await this.prisma.aiStudioBrand.upsert({
      where: { salonId },
      create: { salonId, logoKey },
      update: { logoKey },
    });
    if (old?.logoKey) await this.storage.delete(old.logoKey);
    return this.get(salonId);
  }

  async removeLogo(salonId: string): Promise<AiStudioBrandDto> {
    const old = await this.prisma.aiStudioBrand.findUnique({
      where: { salonId },
    });
    if (old?.logoKey) {
      await this.prisma.aiStudioBrand.update({
        where: { salonId },
        data: { logoKey: null },
      });
      await this.storage.delete(old.logoKey);
    }
    return this.get(salonId);
  }
}
