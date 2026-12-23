import { HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { USER_AVATAR_MAX_BYTES, type UpdateUserProfileInput, type UserProfileDto } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { detectImageMimeType, extensionForMimeType } from '../storage/image-signature';
import { AppException } from '../common/exceptions/app.exception';

/**
 * "My Profile" for any signed-in account. Optional personal detail only; the sign-in email/phone
 * stay on User and are returned read-only. The avatar is a private object: bytes are only ever
 * returned to the account that owns it, never as a public URL.
 */
@Injectable()
export class UserProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: PrivateObjectStorageService,
  ) {}

  async get(userId: string): Promise<UserProfileDto> {
    const [user, p] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, phone: true } }),
      this.prisma.userProfile.findUnique({ where: { userId } }),
    ]);
    return {
      displayName: p?.displayName ?? null,
      gender: (p?.gender as UserProfileDto['gender']) ?? null,
      contactEmail: p?.contactEmail ?? null,
      addressLine: p?.addressLine ?? null,
      city: p?.city ?? null,
      postalCode: p?.postalCode ?? null,
      hasAvatar: Boolean(p?.avatarKey),
      signInEmail: user?.email ?? null,
      signInPhone: user?.phone ?? null,
    };
  }

  async update(userId: string, input: UpdateUserProfileInput): Promise<UserProfileDto> {
    // Only fields the client actually sent are written; an explicit empty value clears it.
    const data: Record<string, unknown> = {};
    for (const k of ['displayName', 'gender', 'contactEmail', 'addressLine', 'city', 'postalCode'] as const) {
      if (input[k] !== undefined) data[k] = input[k] ?? null;
    }
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.get(userId);
  }

  async setAvatar(userId: string, file: Express.Multer.File | undefined): Promise<UserProfileDto> {
    if (!file?.buffer?.length) {
      throw new AppException('AVATAR_REQUIRED', 'Choose a picture to upload.', HttpStatus.BAD_REQUEST);
    }
    if (file.buffer.length > USER_AVATAR_MAX_BYTES) {
      throw new AppException('AVATAR_TOO_LARGE', 'That picture is larger than 2 MB.', HttpStatus.BAD_REQUEST);
    }
    // The declared type and file name are attacker-controlled; only the leading bytes decide.
    const mime = detectImageMimeType(file.buffer);
    if (!mime) {
      throw new AppException('AVATAR_TYPE', 'Use a JPEG, PNG or WebP picture.', HttpStatus.BAD_REQUEST);
    }
    const key = `avatars/${userId}/${randomUUID()}.${extensionForMimeType(mime)}`;
    await this.files.put(key, file.buffer, mime);
    const existing = await this.prisma.userProfile.findUnique({ where: { userId }, select: { avatarKey: true } });
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, avatarKey: key, avatarMime: mime },
      update: { avatarKey: key, avatarMime: mime },
    });
    if (existing?.avatarKey) await this.files.delete(existing.avatarKey);
    return this.get(userId);
  }

  async getAvatar(userId: string): Promise<{ body: Buffer; mime: string } | null> {
    const p = await this.prisma.userProfile.findUnique({ where: { userId }, select: { avatarKey: true, avatarMime: true } });
    if (!p?.avatarKey || !p.avatarMime) return null;
    const body = await this.files.get(p.avatarKey);
    return body ? { body, mime: p.avatarMime } : null;
  }

  async removeAvatar(userId: string): Promise<UserProfileDto> {
    const p = await this.prisma.userProfile.findUnique({ where: { userId }, select: { avatarKey: true } });
    if (p?.avatarKey) {
      await this.prisma.userProfile.update({ where: { userId }, data: { avatarKey: null, avatarMime: null } });
      await this.files.delete(p.avatarKey);
    }
    return this.get(userId);
  }
}
