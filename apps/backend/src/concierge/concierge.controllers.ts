import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthenticatedUser,
  CONCIERGE_DEFAULT_SETTINGS,
  CONCIERGE_LIMITS,
  conciergeConfigPatchSchema,
  conciergeConnectSchema,
  conciergeCreditSchema,
  conciergeFaqSchema,
  conciergeOwnerAskSchema,
  conciergePreferencesSchema,
  type ConciergePreferencesDto,
  conciergeReplySchema,
  conciergeSendSchema,
  type ConciergeSendInput,
  conciergeSettingsSchema,
  type ConciergeSettingsPatch,
  conciergeSimulateSchema,
  conciergeStartSchema,
  conciergeStateSchema,
  conciergeStyleSchema,
  type ConciergeLanguage,
  type ConciergeState,
  Role,
} from '@barbercue/shared';
import { randomInt, randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { OwnerAssistantService } from '../owner-ops/owner-assistant.service';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import {
  cgError,
  cgNotFound,
  ConciergeConfigService,
  ConciergeEnabledGuard,
  conciergeFlags,
  OptionalJwtGuard,
} from './concierge-config.service';
import { ConciergeConversationsService } from './concierge-conversations.service';
import { ConciergeInsightsService } from './concierge-insights.service';
import { ConciergeJobsService } from './concierge-jobs.service';
import { maskPhone, sha } from './concierge-support';
import { ConciergeToolsService } from './concierge-tools.service';
import { WaAccountsService } from './whatsapp/wa-accounts.service';
import { WaChannelService } from './whatsapp/wa-channel.service';
import { FakeWaProvider, WaProviderHolder } from './whatsapp/wa-provider';

const Z = <T extends z.ZodTypeAny>(s: T) => new ZodValidationPipe(s);
const afterSchema = z.object({
  after: z.coerce.number().int().min(0).default(0),
});
const daysSchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
});
const inboxSchema = z.object({
  needsHuman: z.enum(['true', 'false']).optional(),
  cursor: z.string().datetime().optional(),
});
type User = AuthenticatedUser;

/** Website chat. Visitors may talk; the chat key (header) opens the conversation, never the id alone. */
@Controller('concierge/chat')
@UseGuards(ConciergeEnabledGuard, OptionalJwtGuard)
@Public()
export class ConciergeChatController {
  constructor(
    private readonly chats: ConciergeConversationsService,
    private readonly wa: WaChannelService,
  ) {}

  @Get('available')
  available(
    @Query(Z(z.object({ salonId: z.string().uuid().optional() })))
    q: {
      salonId?: string;
    },
  ) {
    return this.chats.available(q.salonId);
  }
  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  start(
    @Body(Z(conciergeStartSchema))
    b: { salonId?: string; language?: ConciergeLanguage },
    @CurrentUser() u?: User,
  ) {
    return this.chats.start(b, u?.id ?? null);
  }
  @Get(':id')
  async read(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-concierge-token') t: string,
    @Query(Z(afterSchema)) q: { after: number },
    @CurrentUser() u?: User,
  ) {
    await this.chats.open(id, t, u?.id ?? null);
    return this.chats.chat(id, q.after);
  }
  @Post(':id/messages')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async send(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-concierge-token') t: string,
    @Query(Z(afterSchema)) q: { after: number },
    @Body(Z(conciergeSendSchema)) b: ConciergeSendInput,
    @CurrentUser() u?: User,
  ) {
    await this.chats.open(id, t, u?.id ?? null);
    await this.chats.receive(id, {
      externalId: `web:${b.clientMessageId}`,
      text: b.text,
      action: b.action,
      location: b.location,
    });
    return this.chats.chat(id, q.after);
  }
  @Post(':id/photo')
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('photo', {
      limits: { fileSize: CONCIERGE_LIMITS.maxImageBytes, files: 1 },
    }),
  )
  async photo(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-concierge-token') t: string,
    @Query(Z(afterSchema)) q: { after: number },
    @UploadedFile() file?: { buffer: Buffer },
    @CurrentUser() u?: User,
  ) {
    const conv = await this.chats.open(id, t, u?.id ?? null);
    if (!(await this.chats.available(conv.salonId ?? undefined)).images)
      throw cgError('CONCIERGE_NO_PHOTOS', 'Photos are not accepted here.');
    const saved = file && (await this.wa.savePhoto(id, file.buffer));
    if (!saved)
      throw cgError('CONCIERGE_BAD_PHOTO', 'Please choose a JPG or PNG photo.');
    await this.chats.receive(id, {
      externalId: `web:photo:${randomUUID()}`,
      ...saved,
    });
    return this.chats.chat(id, q.after);
  }
}

/** Meta's webhook. Signature first; an answer never waits for the assistant. */
@Controller('concierge/whatsapp/webhook')
@Public()
export class ConciergeWebhookController {
  constructor(private readonly wa: WaChannelService) {}
  @Get()
  verify(@Query() q: Record<string, unknown>, @Res() res: Response) {
    res.type('text/plain').send(this.wa.challenge(q));
  }
  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 3000, ttl: 60_000 } })
  receive(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-hub-signature-256') sig?: string,
  ) {
    return this.wa.webhook(req.rawBody, sig);
  }
}

/** The signed-in customer's own choices: what is remembered, joined WhatsApp chats, delete everything. */
@Controller('concierge/me')
@UseGuards(ConciergeEnabledGuard)
export class ConciergeMeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  @Get()
  async get(@CurrentUser() u: User): Promise<ConciergePreferencesDto> {
    const [p, links, consent] = await Promise.all([
      this.prisma.cgPreference.findUnique({ where: { userId: u.id } }),
      this.prisma.cgWaLink.findMany({ where: { userId: u.id } }),
      this.prisma.cgConsent.count({
        where: { contactKey: { in: await this.keys(u.id) }, marketing: true },
      }),
    ]);
    return {
      personalization: p?.personalization ?? false,
      marketing: consent > 0,
      likes: p?.likes ?? [],
      birthday: p?.birthday ?? null,
      anniversary: p?.anniversary ?? null,
      whatsappLinks: links.map((l) => ({
        id: l.id,
        phone: maskPhone(l.contactPhone) ?? 'WhatsApp',
        linkedAt: l.createdAt.toISOString(),
      })),
    };
  }
  private keys = async (userId: string) => [
    `user:${userId}`,
    ...(
      await this.prisma.cgWaLink.findMany({
        where: { userId },
        select: { contactKey: true },
      })
    ).map((l) => l.contactKey),
  ];

  @Patch()
  async set(
    @CurrentUser() u: User,
    @Body(Z(conciergePreferencesSchema))
    b: z.infer<typeof conciergePreferencesSchema>,
  ) {
    const { marketing, ...p } = b;
    // Switching memory off also forgets what was stored.
    const data =
      p.personalization === false
        ? {
            personalization: false,
            likes: [],
            birthday: null,
            anniversary: null,
            consentAt: null,
          }
        : { ...p, ...(p.personalization ? { consentAt: new Date() } : {}) };
    await this.prisma.cgPreference.upsert({
      where: { userId: u.id },
      create: { userId: u.id, ...data },
      update: data,
    });
    // Marketing is agreed salon by salon in the chat; here it can only be stopped everywhere at once.
    if (marketing === false)
      await this.prisma.cgConsent.updateMany({
        where: { contactKey: { in: await this.keys(u.id) } },
        data: { marketing: false, stopped: true, source: 'ACCOUNT_SETTINGS' },
      });
    return this.get(u);
  }
  @Post('link-code')
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  async code(@CurrentUser() u: User) {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from(
      { length: 10 },
      () => abc[randomInt(abc.length)],
    ).join('');
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    await this.prisma.$transaction([
      this.prisma.cgLinkCode.deleteMany({ where: { userId: u.id } }),
      this.prisma.cgLinkCode.create({
        data: { codeHash: sha(code), userId: u.id, expiresAt },
      }),
    ]);
    return { message: `LINK ${code}`, expiresAt: expiresAt.toISOString() };
  }
  @Delete('links/:id')
  async unlink(@CurrentUser() u: User, @Param('id', ParseUUIDPipe) id: string) {
    const l = await this.prisma.cgWaLink.findFirst({
      where: { id, userId: u.id },
    });
    if (!l) throw cgNotFound();
    await this.prisma.$transaction([
      this.prisma.cgWaLink.delete({ where: { id } }),
      this.prisma.cgConversation.updateMany({
        where: { waAccountId: l.waAccountId, contactKey: l.contactKey },
        data: { customerId: null, context: {} },
      }),
    ]);
    return this.get(u);
  }
  @Delete('data')
  async forget(@CurrentUser() u: User) {
    const convs = { conversation: { customerId: u.id } };
    for (const p of await this.prisma.cgMessage.findMany({
      where: { ...convs, imageKey: { not: null } },
      select: { imageKey: true },
    }))
      await this.storage.delete(p.imageKey!).catch(() => undefined);
    // STOP choices stay: deleting them would allow messages again.
    await this.prisma.$transaction([
      this.prisma.cgConversation.deleteMany({ where: { customerId: u.id } }),
      this.prisma.cgPreference.deleteMany({ where: { userId: u.id } }),
      this.prisma.cgWaLink.deleteMany({ where: { userId: u.id } }),
      this.prisma.cgLinkCode.deleteMany({ where: { userId: u.id } }),
    ]);
    return { ok: true };
  }
}

/** The salon owner's side. Every route proves ownership of :salonId first; staff do not see customer chats. */
@Controller('concierge/salons/:salonId')
@UseGuards(ConciergeEnabledGuard)
export class ConciergeOwnerController {
  constructor(
    private readonly access: SalonAccessService,
    private readonly config: ConciergeConfigService,
    private readonly chats: ConciergeConversationsService,
    private readonly wa: WaAccountsService,
    private readonly insights: ConciergeInsightsService,
    private readonly prisma: PrismaService,
    private readonly assistant: OwnerAssistantService,
    private readonly tools: ConciergeToolsService,
    private readonly storage: PrivateObjectStorageService,
  ) {}
  private ok = (u: User, salonId: string) =>
    this.access.assertOwnerAccess(u.id, salonId);

  @Get()
  async overview(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
  ) {
    await this.ok(u, s);
    const me = await this.prisma.salon.findUniqueOrThrow({
      where: { id: s },
      select: { ownerUserId: true },
    });
    const [
      settings,
      inRollout,
      accounts,
      faqs,
      styles,
      services,
      photos,
      branches,
      cfg,
      unanswered,
    ] = await Promise.all([
      this.config.settings(s),
      this.config.inRollout(s),
      this.wa.list(s),
      this.prisma.cgFaq.findMany({
        where: { salonId: s },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.cgStyle.findMany({
        where: { salonId: s },
        orderBy: { updatedAt: 'desc' },
      }),
      this.tools.services(s),
      this.prisma.photo.findMany({
        where: { salonId: s },
        select: { id: true, url: true, altText: true },
        take: 60,
      }),
      this.prisma.salon.findMany({
        where: {
          ownerUserId: me.ownerUserId,
          status: 'ACTIVE',
          id: { not: s },
        },
        select: { id: true, name: true },
        take: 9,
      }),
      this.config.config(),
      this.insights.unanswered(s),
    ]);
    return {
      settings,
      inRollout,
      flags: conciergeFlags(),
      platformFeatures: cfg.features,
      whatsapp: { setup: this.wa.setup(), accounts },
      faqs,
      unanswered,
      styles,
      services: services.map((x) => ({ id: x.id, name: x.name })),
      photos,
      branches,
    };
  }
  @Patch('settings')
  async settings(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Body(Z(conciergeSettingsSchema)) b: ConciergeSettingsPatch,
  ) {
    await this.ok(u, s);
    if (b.enabled && !(await this.config.inRollout(s)))
      throw cgError(
        'CONCIERGE_NOT_ROLLED_OUT',
        'FastQue has not opened the AI Concierge for this salon yet.',
      );
    return this.config.updateSettings(s, b, u.id);
  }
  @Get('inbox')
  async inbox(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Query(Z(inboxSchema)) q: { needsHuman?: string; cursor?: string },
  ) {
    await this.ok(u, s);
    return this.chats.inbox(s, {
      needsHuman: q.needsHuman === 'true',
      cursor: q.cursor,
    });
  }
  @Get('inbox/:id')
  async thread(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.ok(u, s);
    return this.chats.thread(s, id);
  }
  @Get('inbox/:id/photo/:messageId')
  async photo(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('messageId', ParseUUIDPipe) m: string,
    @Res() res: Response,
  ) {
    await this.ok(u, s);
    await this.chats.thread(s, id);
    const row = await this.prisma.cgMessage.findFirst({
      where: { id: m, conversationId: id },
    });
    const body = row?.imageKey ? await this.storage.get(row.imageKey) : null;
    if (!body) throw cgNotFound();
    res
      .set({
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(body);
  }
  @Post('inbox/:id/reply')
  async reply(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(Z(conciergeReplySchema)) b: { text: string; clientMessageId: string },
  ) {
    await this.ok(u, s);
    return this.chats.humanReply(s, id, u.id, b);
  }
  @Post('inbox/:id/state')
  async state(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(Z(conciergeStateSchema)) b: { state: ConciergeState },
  ) {
    await this.ok(u, s);
    return this.chats.setState(s, id, u.id, b.state);
  }
  @Get('insights')
  async numbers(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Query(Z(daysSchema)) q: { days: number },
  ) {
    await this.ok(u, s);
    return this.insights.owner(s, q.days);
  }
  /** The owner's own questions. Uses owner figures only here; the customer chat has no path to them. */
  @Post('ask')
  async ask(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Body(Z(conciergeOwnerAskSchema)) b: { question: string },
  ) {
    await this.ok(u, s);
    return this.assistant.query(u.id, s, b);
  }
  @Post('faqs')
  async addFaq(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Body(Z(conciergeFaqSchema))
    b: { question: string; answer: string; approved: boolean },
  ) {
    await this.ok(u, s);
    if ((await this.prisma.cgFaq.count({ where: { salonId: s } })) >= 100)
      throw cgError('CONCIERGE_LIMIT', 'You can keep up to 100 answers.');
    return this.prisma.cgFaq.create({
      data: { ...b, salonId: s, createdByUserId: u.id },
    });
  }
  @Patch('faqs/:id')
  async editFaq(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(Z(conciergeFaqSchema))
    b: { question: string; answer: string; approved: boolean },
  ) {
    await this.ok(u, s);
    if (
      !(
        await this.prisma.cgFaq.updateMany({
          where: { id, salonId: s },
          data: b,
        })
      ).count
    )
      throw cgNotFound();
    return { ok: true };
  }
  @Delete('faqs/:id')
  async dropFaq(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.ok(u, s);
    await this.prisma.cgFaq.deleteMany({ where: { id, salonId: s } });
    return { ok: true };
  }
  @Delete('unanswered/:messageId')
  async dropUnanswered(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('messageId', ParseUUIDPipe) id: string,
  ) {
    await this.ok(u, s);
    return this.insights.dropUnanswered(s, id);
  }
  @Post('styles')
  async addStyle(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Body(Z(conciergeStyleSchema)) b: z.infer<typeof conciergeStyleSchema>,
  ) {
    await this.ok(u, s);
    if ((await this.prisma.cgStyle.count({ where: { salonId: s } })) >= 60)
      throw cgError('CONCIERGE_LIMIT', 'You can keep up to 60 styles.');
    if (
      (await this.prisma.service.count({
        where: { salonId: s, isActive: true, id: { in: b.serviceIds } },
      })) !== b.serviceIds.length
    )
      throw cgError('VALIDATION_ERROR', 'Choose services of this salon.');
    if (
      b.photoId &&
      !(await this.prisma.photo.count({ where: { id: b.photoId, salonId: s } }))
    )
      throw cgError('VALIDATION_ERROR', 'Choose a photo of this salon.');
    return this.prisma.cgStyle.create({ data: { ...b, salonId: s } as never });
  }
  @Delete('styles/:id')
  async dropStyle(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.ok(u, s);
    await this.prisma.cgStyle.deleteMany({ where: { id, salonId: s } });
    return { ok: true };
  }
  @Post('whatsapp')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async connect(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Body(Z(conciergeConnectSchema))
    b: Parameters<WaAccountsService['connect']>[2],
  ) {
    await this.ok(u, s);
    if (!(await this.config.inRollout(s)))
      throw cgError(
        'CONCIERGE_NOT_ROLLED_OUT',
        'FastQue has not opened the AI Concierge for this salon yet.',
      );
    return this.wa.connect(s, u.id, b);
  }
  @Post('whatsapp/:id/check')
  async check(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.ok(u, s);
    return this.wa.check(s, id);
  }
  @Delete('whatsapp/:id')
  async disconnect(
    @CurrentUser() u: User,
    @Param('salonId', ParseUUIDPipe) s: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.ok(u, s);
    return this.wa.disconnect(s, id, u.id);
  }
}

/** FastQue administrators: rollout, limits, prices, health, and support for FastQue's own chat. */
@Controller('concierge/admin')
@UseGuards(ConciergeEnabledGuard)
@Roles(Role.PLATFORM_ADMIN)
export class ConciergeAdminController {
  constructor(
    private readonly config: ConciergeConfigService,
    private readonly insights: ConciergeInsightsService,
    private readonly chats: ConciergeConversationsService,
    private readonly jobs: ConciergeJobsService,
    private readonly prisma: PrismaService,
    private readonly wa: WaChannelService,
    private readonly holder: WaProviderHolder,
  ) {}

  @Get()
  get(@Query(Z(daysSchema)) q: { days: number }) {
    return this.insights.admin(q.days);
  }
  @Patch('config')
  set(@CurrentUser() u: User, @Body(Z(conciergeConfigPatchSchema)) b: unknown) {
    return this.config.updateConfig(b, u.id);
  }
  @Post('credits')
  async credit(
    @CurrentUser() u: User,
    @Body(Z(conciergeCreditSchema))
    b: { salonId: string; messages: number; note: string },
  ) {
    if (!(await this.prisma.salon.count({ where: { id: b.salonId } })))
      throw cgNotFound();
    await this.prisma.$transaction([
      this.prisma.cgSalonSettings.upsert({
        where: { salonId: b.salonId },
        create: {
          salonId: b.salonId,
          extraReplies: b.messages,
          settings: CONCIERGE_DEFAULT_SETTINGS as never,
        },
        update: { extraReplies: { increment: b.messages } },
      }),
      this.prisma.cgAudit.create({
        data: {
          salonId: b.salonId,
          actorUserId: u.id,
          type: 'CREDITS_ADDED',
          detail: { messages: b.messages, note: b.note },
        },
      }),
    ]);
    return { ok: true };
  }
  @Get('support')
  support(@Query(Z(inboxSchema)) q: { needsHuman?: string; cursor?: string }) {
    return this.chats.inbox(null, {
      needsHuman: q.needsHuman === 'true',
      cursor: q.cursor,
    });
  }
  @Get('support/:id')
  thread(@Param('id', ParseUUIDPipe) id: string) {
    return this.chats.thread(null, id);
  }
  @Post('support/:id/reply')
  reply(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(Z(conciergeReplySchema)) b: { text: string; clientMessageId: string },
  ) {
    return this.chats.humanReply(null, id, u.id, b);
  }
  @Post('support/:id/state')
  state(
    @CurrentUser() u: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(Z(conciergeStateSchema)) b: { state: ConciergeState },
  ) {
    return this.chats.setState(null, id, u.id, b.state);
  }
  @Post('jobs/:id/retry')
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.jobs.retry(id);
  }
  /** Local testing only: a pretend customer writes to a pretend number. Refused unless the provider is `fake`. */
  @Post('simulate/:phoneNumberId')
  async simulate(
    @Param('phoneNumberId') phoneNumberId: string,
    @Body(Z(conciergeSimulateSchema))
    b: z.infer<typeof conciergeSimulateSchema>,
  ) {
    const p = this.holder.provider;
    if (!(p instanceof FakeWaProvider)) throw cgNotFound();
    const a = await this.prisma.cgWaAccount.findUnique({
      where: { phoneNumberId },
    });
    if (!a) throw cgNotFound();
    const n = p.outbox.length;
    await this.wa.store(a.wabaId, 'messages', {
      metadata: { phone_number_id: phoneNumberId },
      contacts: [{ wa_id: b.from, profile: { name: b.name } }],
      messages: [
        {
          id: b.messageId ?? `wamid.sim.${randomUUID()}`,
          from: b.from,
          type: b.action ? 'interactive' : 'text',
          ...(b.action
            ? { interactive: { button_reply: { id: b.action } } }
            : { text: { body: b.text } }),
        },
      ],
    });
    await this.jobs.drain();
    await this.jobs.drain();
    return { sent: p.outbox.slice(n) };
  }
}
