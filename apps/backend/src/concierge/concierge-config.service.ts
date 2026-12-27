import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Prisma } from '@prisma/client';
import {
  CONCIERGE_DEFAULT_CONFIG,
  CONCIERGE_DEFAULT_SETTINGS,
  CONCIERGE_FLAG_NAMES,
  type AuthenticatedUser,
  type ConciergeFeature,
  type ConciergeFlagName,
  type ConciergeFlags,
  type ConciergePlatformConfig,
  type ConciergeSettingsDto,
  type ConciergeSettingsPatch,
} from '@barbercue/shared';
import type { Request } from 'express';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';

/** Every switch is OFF unless the variable is exactly "true", and all need CONCIERGE_ENABLED. */
export function conciergeFlag(name: ConciergeFlagName): boolean {
  return (
    process.env[name] === 'true' && process.env.CONCIERGE_ENABLED === 'true'
  );
}
export const conciergeFlags = (): ConciergeFlags =>
  Object.fromEntries(
    CONCIERGE_FLAG_NAMES.map((n) => [n, conciergeFlag(n)]),
  ) as ConciergeFlags;

export const cgError = (
  code: string,
  message: string,
  status = HttpStatus.BAD_REQUEST,
) => new AppException(code, message, status);
/** Same answer as a missing route: a switched-off feature reveals nothing. */
export const cgNotFound = () =>
  cgError('CONCIERGE_NOT_FOUND', 'Not found.', HttpStatus.NOT_FOUND);

@Injectable()
export class ConciergeEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (!conciergeFlag('CONCIERGE_ENABLED')) throw cgNotFound();
    return true;
  }
}

/** For @Public() chat routes: no header = a visitor; a header must be a valid session (401 lets the client refresh). */
@Injectable()
export class OptionalJwtGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    if (!req.headers.authorization) return true;
    return super.canActivate(context);
  }
  handleRequest<TUser = AuthenticatedUser>(
    err: unknown,
    user: TUser | false,
  ): TUser {
    if (err || !user)
      throw cgError(
        'UNAUTHENTICATED',
        'Please sign in again.',
        HttpStatus.UNAUTHORIZED,
      );
    return user;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Stored partial over defaults. Unknown keys and values of the wrong type are dropped; nullable keys accept their type or null. */
export function merge<T>(base: T, patch: unknown): T {
  const walk = (b: unknown, p: unknown): unknown => {
    if (p === undefined) return b;
    if (isObj(b)) {
      if (!isObj(p)) return b;
      return Object.fromEntries(
        Object.keys(b).map((k) => [k, walk(b[k], p[k])]),
      );
    }
    if (b === null || p === null) return p;
    if (Array.isArray(b)) return Array.isArray(p) ? p : b;
    return typeof p === typeof b ? p : b;
  };
  return walk(base, patch) as T;
}

const NULLABLE = new Set(['greeting', 'monthlyBudgetPaise']);

@Injectable()
export class ConciergeConfigService {
  private readonly logger = new Logger(ConciergeConfigService.name);
  private cache: { at: number; value: ConciergePlatformConfig } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async config(): Promise<ConciergePlatformConfig> {
    if (this.cache && Date.now() - this.cache.at < 15_000)
      return this.cache.value;
    const row = await this.prisma.cgConfig.findUnique({ where: { id: 1 } });
    const value = merge(CONCIERGE_DEFAULT_CONFIG, row?.config);
    this.cache = { at: Date.now(), value };
    return value;
  }

  async updateConfig(
    patch: unknown,
    actorUserId: string,
  ): Promise<ConciergePlatformConfig> {
    const row = await this.prisma.cgConfig.findUnique({ where: { id: 1 } });
    const next = merge(merge(CONCIERGE_DEFAULT_CONFIG, row?.config), patch);
    const config = next as unknown as Prisma.InputJsonValue;
    await this.prisma.$transaction([
      this.prisma.cgConfig.upsert({
        where: { id: 1 },
        create: { id: 1, config, updatedByUserId: actorUserId },
        update: { config, updatedByUserId: actorUserId },
      }),
      this.prisma.cgAudit.create({
        data: {
          type: 'CONFIG_CHANGED',
          actorUserId,
          detail: patch as Prisma.InputJsonValue,
        },
      }),
    ]);
    this.cache = null;
    return next;
  }

  async settings(
    salonId: string,
  ): Promise<ConciergeSettingsDto & { extraReplies: number }> {
    const row = await this.prisma.cgSalonSettings.findUnique({
      where: { salonId },
    });
    const s = merge(CONCIERGE_DEFAULT_SETTINGS, row?.settings);
    return {
      ...s,
      enabled: row?.enabled ?? false,
      extraReplies: row?.extraReplies ?? 0,
    };
  }

  async updateSettings(
    salonId: string,
    patch: ConciergeSettingsPatch,
    actorUserId: string,
  ): Promise<ConciergeSettingsDto> {
    for (const [k, v] of Object.entries(patch))
      if (v === null && !NULLABLE.has(k))
        throw cgError('VALIDATION_ERROR', `${k} cannot be empty.`);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- left out on purpose: only an admin changes it
    const { extraReplies: _extra, ...current } = await this.settings(salonId);
    const next = merge(current, patch);
    const settings = next as unknown as Prisma.InputJsonValue;
    await this.prisma.$transaction([
      this.prisma.cgSalonSettings.upsert({
        where: { salonId },
        create: {
          salonId,
          settings,
          enabled: next.enabled,
          updatedByUserId: actorUserId,
        },
        update: {
          settings,
          enabled: next.enabled,
          updatedByUserId: actorUserId,
        },
      }),
      this.prisma.cgAudit.create({
        data: {
          salonId,
          type: 'SETTINGS_CHANGED',
          actorUserId,
          detail: { fields: Object.keys(patch) },
        },
      }),
    ]);
    return next;
  }

  /** Is this salon inside FastQue's rollout? The owner's own switch is a separate, second condition. */
  async inRollout(salonId: string): Promise<boolean> {
    if (!conciergeFlag('CONCIERGE_ENABLED')) return false;
    const { rollout } = await this.config();
    if (rollout.mode === 'ALL') return true;
    if (rollout.mode === 'NONE') return false;
    if (rollout.salonIds.includes(salonId)) return true;
    if (!rollout.citySlugs.length) return false;
    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: { city: { select: { slug: true } } },
    });
    return !!salon && rollout.citySlugs.includes(salon.city.slug);
  }

  /** Rolled out, switched on by the owner, and the shop is live on FastQue. */
  async salonOn(salonId: string): Promise<boolean> {
    if (!(await this.inRollout(salonId))) return false;
    const [s, salon] = await Promise.all([
      this.prisma.cgSalonSettings.findUnique({
        where: { salonId },
        select: { enabled: true },
      }),
      this.prisma.salon.findUnique({
        where: { id: salonId },
        select: { status: true },
      }),
    ]);
    return !!s?.enabled && salon?.status === 'ACTIVE';
  }

  /** What this salon's Concierge may do: allowed by FastQue AND by the owner. */
  async feature(
    salonId: string | null,
    f: ConciergeFeature,
    settings?: ConciergeSettingsDto,
  ): Promise<boolean> {
    const cfg = await this.config();
    if (!cfg.features[f]) return false;
    if (!salonId) return true;
    // A salon that never set up the Concierge can still be booked from FastQue's own chat.
    return (settings ?? (await this.settings(salonId))).features[f];
  }
}
