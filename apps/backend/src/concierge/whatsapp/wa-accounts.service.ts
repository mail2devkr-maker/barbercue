import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CgWaAccount } from '@prisma/client';
import type { ConciergeWaAccountDto } from '@barbercue/shared';
import { randomInt } from 'crypto';
import { CryptoService } from '../../auth/services/crypto.service';
import { PrismaService } from '../../prisma/prisma.service';
import { cgError, conciergeFlag } from '../concierge-config.service';
import { type WaCreds, WaError, WaProviderHolder } from './wa-provider';

/** Connect, check and disconnect a salon's own WhatsApp Business number (Meta Embedded Signup). */
@Injectable()
export class WaAccountsService {
  private readonly logger = new Logger(WaAccountsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly holder: WaProviderHolder,
  ) {}

  creds(a: CgWaAccount): WaCreds {
    if (a.status === 'DISCONNECTED' || !a.tokenCipher)
      throw new WaError('This WhatsApp number is disconnected', null, false);
    return {
      phoneNumberId: a.phoneNumberId,
      wabaId: a.wabaId,
      token: this.crypto.decrypt(a.tokenCipher),
    };
  }

  /** Public ids the owner's browser needs to open Meta's own sign-up window. No secret. */
  setup() {
    const appId = process.env.CONCIERGE_META_APP_ID ?? null;
    const configId = process.env.CONCIERGE_META_CONFIG_ID ?? null;
    const version = process.env.CONCIERGE_META_GRAPH_VERSION ?? null;
    const provider = conciergeFlag('CONCIERGE_WHATSAPP_ENABLED')
      ? this.holder.provider.name
      : 'none';
    return {
      ready:
        provider === 'fake' ||
        (provider === 'meta' &&
          !!appId &&
          !!configId &&
          !!version &&
          !!process.env.CONCIERGE_META_APP_SECRET),
      appId,
      configId,
      version,
      provider,
    };
  }

  async list(salonId: string): Promise<ConciergeWaAccountDto[]> {
    return (
      await this.prisma.cgWaAccount.findMany({
        where: { salonId },
        orderBy: { createdAt: 'asc' },
      })
    ).map(waDto);
  }

  async connect(
    salonId: string,
    userId: string,
    i: {
      code: string;
      phoneNumberId: string;
      wabaId: string;
      coexistence: boolean;
      branchSalonIds: string[];
    },
  ): Promise<ConciergeWaAccountDto> {
    if (!this.setup().ready)
      throw cgError(
        'CONCIERGE_WA_OFF',
        'WhatsApp connection is not switched on yet.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const me = await this.prisma.salon.findUniqueOrThrow({
      where: { id: salonId },
      select: { ownerUserId: true },
    });
    const branches = [...new Set(i.branchSalonIds)].filter(
      (id) => id !== salonId,
    );
    // One number may answer only for salons of the same owner.
    if (
      branches.length &&
      (await this.prisma.salon.count({
        where: { id: { in: branches }, ownerUserId: me.ownerUserId },
      })) !== branches.length
    )
      throw cgError(
        'CONCIERGE_BRANCH_NOT_YOURS',
        'One of those branches does not belong to this owner.',
        HttpStatus.FORBIDDEN,
      );
    const old = await this.prisma.cgWaAccount.findUnique({
      where: { phoneNumberId: i.phoneNumberId },
    });
    if (old && old.salonId !== salonId && old.status !== 'DISCONNECTED')
      throw cgError(
        'CONCIERGE_WA_IN_USE',
        'This WhatsApp number is already connected to another salon.',
        HttpStatus.CONFLICT,
      );
    if (old && old.salonId !== salonId)
      throw cgError(
        'CONCIERGE_WA_IN_USE',
        'This number was used by another salon before. Please ask FastQue support to move it.',
        HttpStatus.CONFLICT,
      );

    const p = this.holder.provider;
    const pin = String(randomInt(100_000, 1_000_000));
    try {
      const token = await p.exchangeCode(i.code);
      const c = { phoneNumberId: i.phoneNumberId, wabaId: i.wabaId, token };
      // The ids came from the browser; the token must really control them.
      if (!(await p.phoneIds(c)).includes(i.phoneNumberId))
        throw cgError(
          'CONCIERGE_WA_MISMATCH',
          'Meta did not confirm this number. Please connect again.',
        );
      const info = await p.phone(c);
      await p.subscribe(c);
      if (i.coexistence)
        await p
          .syncBusinessApp(c)
          .catch(() => this.logger.warn('Business app sync did not start'));
      else await p.register(c, pin);
      const data = {
        wabaId: i.wabaId,
        branchSalonIds: branches,
        displayPhone: info.displayPhone,
        verifiedName: info.verifiedName,
        quality: info.quality,
        tokenCipher: this.crypto.encrypt(token),
        pinCipher: i.coexistence ? null : this.crypto.encrypt(pin),
        coexistence: i.coexistence,
        status: 'CONNECTED',
        lastError: null,
        lastCheckedAt: new Date(),
        connectedById: userId,
      };
      const row = await this.prisma.cgWaAccount.upsert({
        where: { phoneNumberId: i.phoneNumberId },
        create: { ...data, salonId, phoneNumberId: i.phoneNumberId },
        update: data,
      });
      await this.audit(salonId, userId, 'WA_CONNECTED', row.id);
      await this.syncTemplates(row).catch(() => undefined);
      return waDto(row);
    } catch (e) {
      if (e instanceof WaError)
        throw cgError(
          'CONCIERGE_WA_FAILED',
          `Meta did not complete the connection. ${e.message}.`,
          HttpStatus.BAD_GATEWAY,
        );
      throw e;
    }
  }

  async owned(salonId: string, id: string) {
    const a = await this.prisma.cgWaAccount.findFirst({
      where: { id, salonId },
    });
    if (!a)
      throw cgError('CONCIERGE_NOT_FOUND', 'Not found.', HttpStatus.NOT_FOUND);
    return a;
  }

  async check(salonId: string, id: string): Promise<ConciergeWaAccountDto> {
    const a = await this.owned(salonId, id);
    try {
      const info = await this.holder.provider.phone(this.creds(a));
      await this.syncTemplates(a);
      return waDto(
        await this.prisma.cgWaAccount.update({
          where: { id },
          data: {
            status: 'CONNECTED',
            displayPhone: info.displayPhone,
            verifiedName: info.verifiedName,
            quality: info.quality,
            lastCheckedAt: new Date(),
            lastError: null,
          },
        }),
      );
    } catch (e) {
      return waDto(
        await this.prisma.cgWaAccount.update({
          where: { id },
          data: {
            ...(a.status === 'DISCONNECTED' ? {} : { status: 'ERROR' }),
            lastCheckedAt: new Date(),
            lastError: (e instanceof Error ? e.message : 'error').slice(0, 300),
          },
        }),
      );
    }
  }

  /** Removes our access and the stored token. Chats stay readable for the owner until they expire. */
  async disconnect(salonId: string, id: string, userId: string) {
    const a = await this.owned(salonId, id);
    if (a.status !== 'DISCONNECTED') {
      const others = await this.prisma.cgWaAccount.count({
        where: {
          wabaId: a.wabaId,
          id: { not: a.id },
          status: { not: 'DISCONNECTED' },
        },
      });
      if (!others)
        await this.holder.provider
          .unsubscribe(this.creds(a))
          .catch(() => this.logger.warn('Meta did not confirm the disconnect'));
    }
    const row = await this.prisma.cgWaAccount.update({
      where: { id },
      data: { status: 'DISCONNECTED', tokenCipher: null, pinCipher: null },
    });
    await this.audit(salonId, userId, 'WA_DISCONNECTED', id);
    return waDto(row);
  }

  /** Templates named fastque_<message kind>, e.g. fastque_reminder_day, as approved by Meta. */
  async syncTemplates(a: CgWaAccount) {
    for (const t of await this.holder.provider.templates(this.creds(a))) {
      const kind = /^fastque_([a-z_]{3,20})$/.exec(t.name)?.[1]?.toUpperCase();
      if (!kind) continue;
      const data = {
        name: t.name,
        category: t.category,
        status: t.status,
        syncedAt: new Date(),
      };
      await this.prisma.cgTemplate.upsert({
        where: {
          accountId_kind_language: {
            accountId: a.id,
            kind,
            language: t.language,
          },
        },
        create: { accountId: a.id, kind, language: t.language, ...data },
        update: data,
      });
    }
  }

  audit = (
    salonId: string,
    actorUserId: string | null,
    type: string,
    accountId: string,
  ) =>
    this.prisma.cgAudit.create({
      data: { salonId, actorUserId, type, detail: { accountId } },
    });
}

export const waDto = (a: CgWaAccount): ConciergeWaAccountDto => ({
  id: a.id,
  status: a.status as 'CONNECTED',
  displayPhone: a.displayPhone,
  verifiedName: a.verifiedName,
  coexistence: a.coexistence,
  quality: a.quality,
  lastWebhookAt: a.lastWebhookAt?.toISOString() ?? null,
  lastCheckedAt: a.lastCheckedAt?.toISOString() ?? null,
  lastError: a.lastError,
  branchSalonIds: a.branchSalonIds,
});
