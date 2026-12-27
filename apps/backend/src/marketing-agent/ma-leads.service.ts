import { Injectable, OnModuleInit } from '@nestjs/common';
import type { MkComment } from '@prisma/client';
import {
  MKT_CTAS,
  MKT_PERSONAS,
  MKT_PLATFORMS,
  mktClaimProblems,
  type MktCta,
  type MktPersona,
  type MktPlatform,
} from '@barbercue/shared';
import { z } from 'zod';
import { dateOnly, indiaDay } from '../growth/growth-support';
import { PrismaService } from '../prisma/prisma.service';
import { languageOf, sortComment, suggestReply } from './engine/comments';
import { MaConfigService } from './ma-config.service';
import { MaJobsService } from './ma-jobs.service';
import { goUrl } from './ma-studio.service';
import {
  CODE,
  clean,
  isCode,
  json,
  maConflict,
  maFail,
  maNotFound,
  sameText,
  signedBy,
} from './ma-support';
import { PLATFORMS, PlatformRefused, PlatformUnsure } from './platforms';

const SAY = {
  en: 'Hello, I saw your video and want to know more for my salon.',
  hinglish:
    'Namaste, maine aapka video dekha. Mujhe apne salon ke liye jaanna hai.',
  hi: 'नमस्ते, मैंने आपका वीडियो देखा। मुझे अपने सैलून के लिए जानना है।',
};
const metaSchema = z.object({
  object: z.string(),
  entry: z
    .array(
      z.object({
        id: z.string(),
        changes: z
          .array(
            z.object({
              field: z.string(),
              value: z.record(z.string(), z.unknown()),
            }),
          )
          .default([]),
      }),
    )
    .max(100),
});

/**
 * From a viewer to an owner who wants to talk. The code in the link comes back with the enquiry form
 * or the WhatsApp message; the lead itself stays in Lead Intelligence and with the AI Sales Agent,
 * which gets the story behind it. Nobody is contacted from here.
 */
@Injectable()
export class MaLeadsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: MaConfigService,
    private readonly jobs: MaJobsService,
  ) {}
  onModuleInit() {
    this.jobs.on<Record<string, never>>(
      'LEADS',
      async () => void (await this.collect()),
    );
    this.jobs.on<{ id: string }>('COMMENT', (p) => this.autoReply(p.id));
  }

  /** The content, post or advert behind a code. */
  async origin(code: string) {
    const [post, content, ad] = await Promise.all([
      this.prisma.mkPost.findUnique({
        where: { code },
        include: { content: true },
      }),
      this.prisma.mkContent.findUnique({ where: { code } }),
      this.prisma.mkAd.findUnique({ where: { code } }),
    ]);
    const c =
      content ??
      post?.content ??
      (ad &&
        (await this.prisma.mkContent.findUnique({
          where: { id: ad.contentId },
        })));
    return c
      ? {
          content: c,
          platform: post?.platform ?? (ad ? ad.network : null),
          campaignId: post?.campaignId ?? ad?.campaignId ?? null,
          postId: post?.id ?? null,
          adId: ad?.id ?? null,
        }
      : null;
  }
  /** Where a tracking link leads. Counts per day, without address, device or person. */
  async go(code: string): Promise<{ url: string }> {
    const brand = await this.config.brand();
    const site = brand.site.replace(/\/+$/, '');
    const o = isCode(code) ? await this.origin(code) : null;
    if (!o) return { url: `${site}/` };
    const cta = o.content.cta as MktCta;
    const captured = !(await this.config.blocked('leadCapture'));
    const follow = o.platform
      ? brand.accounts[o.platform as MktPlatform]
      : (brand.accounts.INSTAGRAM ?? brand.accounts.YOUTUBE);
    const lang = o.content.language as keyof typeof SAY;
    const [target, url] =
      captured &&
      cta !== 'FOLLOW' &&
      cta !== 'ENQUIRY' &&
      cta !== 'REGISTER' &&
      brand.whatsapp
        ? [
            'WHATSAPP',
            `https://wa.me/${brand.whatsapp}?text=${encodeURIComponent(`${SAY[lang]} (FQ-${code})`)}`,
          ]
        : cta === 'FOLLOW' && follow
          ? ['FOLLOW', follow]
          : cta === 'REGISTER'
            ? [
                'REGISTER',
                `${site}/owner/register?utm_source=fastque_video&utm_campaign=${code}`,
              ]
            : [
                'ENQUIRY',
                `${site}/salon-enquiry?utm_source=fastque_video&utm_campaign=${code}`,
              ];
    const where = {
      code_day_target: { code, day: dateOnly(indiaDay()), target },
    };
    await this.prisma.mkClick
      .upsert({
        where,
        create: { ...where.code_day_target, count: 1 },
        update: { count: { increment: 1 } },
      })
      .catch(() => undefined);
    return { url };
  }

  /** Looks for our codes in new enquiries and in messages owners sent to the sales number. */
  async collect(now = new Date()): Promise<{ found: number; handed: number }> {
    if (await this.config.blocked('leadCapture'))
      return { found: 0, handed: 0 };
    const since = new Date(now.getTime() - 14 * 86_400_000);
    const add = async (t: {
      code: string;
      channel: string;
      externalKey: string;
      at: Date;
      prospectId?: string | null;
      saLeadId?: string | null;
    }) => {
      if (!(await this.origin(t.code))) return 0;
      const person = [
        ...(t.prospectId ? [{ prospectId: t.prospectId }] : []),
        ...(t.saLeadId ? [{ saLeadId: t.saLeadId }] : []),
      ];
      const firstTouch =
        !person.length ||
        !(await this.prisma.mkTouch.count({ where: { OR: person } }));
      return (
        await this.prisma.mkTouch.createMany({
          data: [{ ...t, firstTouch }],
          skipDuplicates: true,
        })
      ).count;
    };
    let found = 0;
    for (const i of await this.prisma.liInbound.findMany({
      where: { createdAt: { gte: since }, campaign: { startsWith: 'M' } },
      orderBy: { createdAt: 'asc' },
      take: 2000,
      select: { id: true, campaign: true, createdAt: true, prospectId: true },
    }))
      if (isCode(i.campaign))
        found += await add({
          code: i.campaign,
          channel: 'ENQUIRY',
          externalKey: `li:${i.id}`,
          at: i.createdAt,
          prospectId: i.prospectId,
        });
    if (!(await this.config.blocked('salesAgent'))) {
      for (const m of await this.prisma.saMessage.findMany({
        where: {
          direction: 'IN',
          createdAt: { gte: since },
          text: { contains: 'FQ-M', mode: 'insensitive' },
          lead: { simulated: false },
        },
        orderBy: { createdAt: 'asc' },
        take: 2000,
        select: {
          id: true,
          text: true,
          createdAt: true,
          leadId: true,
          lead: { select: { prospectId: true } },
        },
      })) {
        const code = CODE.exec(m.text)?.[1]?.toUpperCase();
        if (code)
          found += await add({
            code,
            channel: 'WHATSAPP',
            externalKey: `sa:${m.id}`,
            at: m.createdAt,
            saLeadId: m.leadId,
            prospectId: m.lead.prospectId,
          });
      }
    }
    const handed = (await this.config.blocked('salesAgent'))
      ? 0
      : await this.handOver();
    if (found || handed)
      await this.config.event(
        'LEADS',
        `${found} new owners from our posts, ${handed} given to the AI Sales Agent with their story`,
      );
    return { found, handed };
  }
  /** Tells the sales agent what the owner saw, so nobody has to ask again. */
  private async handOver(): Promise<number> {
    let n = 0;
    for (const t of await this.prisma.mkTouch.findMany({
      where: {
        handedOver: false,
        createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
      },
      take: 500,
    })) {
      const lead = t.saLeadId
        ? await this.prisma.saLead.findUnique({ where: { id: t.saLeadId } })
        : t.prospectId
          ? await this.prisma.saLead.findUnique({
              where: { prospectId: t.prospectId },
            })
          : null;
      const o = lead && !lead.simulated ? await this.origin(t.code) : null;
      if (!lead || !o) continue; // The sales agent picks enquiries up at its own pace; asked again next time.
      const c = o.content;
      const old = (lead.research ?? {}) as { facts?: Record<string, unknown> };
      const words = `Saw "${c.title}"${o.platform ? ` on ${o.platform.toLowerCase()}` : ''} (${MKT_PERSONAS[c.persona as MktPersona].label.toLowerCase()}, ${c.language}${c.city ? `, ${c.city}` : ''}) and answered "${MKT_CTAS[c.cta as MktCta].label}"`;
      await this.prisma.$transaction(async (tx) => {
        if (
          !(
            await tx.mkTouch.updateMany({
              where: { id: t.id, handedOver: false },
              data: { handedOver: true, saLeadId: lead.id },
            })
          ).count
        )
          return;
        await tx.saLead.update({
          where: { id: lead.id },
          data: {
            research: json({
              ...old,
              facts: { ...old.facts, 'Came from': words },
              marketing: {
                code: t.code,
                contentId: c.id,
                campaignId: o.campaignId,
                need: c.need,
                language: c.language,
                persona: c.persona,
                cta: c.cta,
                at: t.at.toISOString(),
              },
            }),
          },
        });
        await tx.saEvent.create({
          data: {
            leadId: lead.id,
            type: 'MARKETING',
            summary: words.slice(0, 500),
            data: json({ code: t.code }),
          },
        });
        n++;
      });
    }
    return n;
  }

  // ---------- Comments ----------

  challenge(q: Record<string, string | undefined>): string {
    const want = process.env.MARKETING_META_VERIFY_TOKEN?.trim();
    if (
      !want ||
      q['hub.mode'] !== 'subscribe' ||
      !q['hub.verify_token'] ||
      !sameText(q['hub.verify_token'], want)
    )
      throw maNotFound();
    return String(q['hub.challenge'] ?? '')
      .replace(/[^\w-]/g, '')
      .slice(0, 200);
  }
  async webhook(
    raw: Buffer | undefined,
    signature: string | undefined,
  ): Promise<{ ok: true }> {
    if (
      !signedBy(process.env.MARKETING_META_APP_SECRET?.trim(), raw, signature)
    )
      throw maFail('FORBIDDEN', 'Wrong signature.', 403);
    let body: unknown;
    try {
      body = JSON.parse(raw!.toString('utf8'));
    } catch {
      throw maFail('INVALID', 'Not readable.');
    }
    const r = metaSchema.safeParse(body);
    if (!r.success) return { ok: true };
    const own = new Set(
      [
        process.env.MARKETING_IG_USER_ID,
        process.env.MARKETING_FB_PAGE_ID,
      ].filter(Boolean),
    );
    for (const e of r.data.entry)
      for (const { field, value: v } of e.changes) {
        const from = (v.from ?? {}) as {
          id?: string;
          username?: string;
          name?: string;
        };
        if (!own.has(e.id) || (from.id && own.has(from.id))) continue; // other accounts, or our own answer
        const str = (x: unknown) =>
          typeof x === 'string' || typeof x === 'number' ? String(x) : '';
        if (field === 'comments' && str(v.id))
          await this.take({
            platform: 'INSTAGRAM',
            externalId: str(v.id),
            postExternalId: String(
              (v.media as { id?: string } | undefined)?.id ?? '',
            ),
            author: from.username ?? null,
            text: str(v.text),
          });
        if (
          field === 'feed' &&
          v.item === 'comment' &&
          v.verb === 'add' &&
          str(v.comment_id)
        )
          await this.take({
            platform: 'FACEBOOK',
            externalId: str(v.comment_id),
            postExternalId: str(v.post_id),
            author: from.name ?? null,
            text: str(v.message),
          });
      }
    return { ok: true };
  }
  async take(c: {
    platform: MktPlatform;
    externalId: string;
    postExternalId: string;
    author: string | null;
    text: string;
    at?: Date;
  }) {
    const text = clean(c.text, 2000);
    if (!text) return;
    const post = c.postExternalId
      ? await this.prisma.mkPost.findFirst({
          where: {
            platform: c.platform,
            externalId: {
              in: [c.postExternalId, c.postExternalId.split('_').pop()!],
            },
          },
        })
      : null;
    const { kind, confidence, escalate } = sortComment(text);
    const site = (await this.config.brand()).site;
    const reply = suggestReply(
      kind,
      languageOf(text),
      post ? goUrl(site, post.code) : `${site}/salon-enquiry`,
    );
    const data = {
      platform: c.platform,
      externalId: c.externalId.slice(0, 200),
      postId: post?.id ?? null,
      author: clean(c.author, 120),
      text,
      kind,
      confidence,
      escalate,
      reply,
      status: escalate
        ? 'ESCALATED'
        : kind === 'SPAM'
          ? 'IGNORED'
          : reply
            ? 'DRAFTED'
            : 'NEW',
      at: c.at ?? new Date(),
    };
    const made = await this.prisma.mkComment.createManyAndReturn({
      data: [data],
      skipDuplicates: true,
    });
    if (made[0] && data.status === 'DRAFTED' && confidence >= 0.8)
      await this.jobs.add({
        kind: 'COMMENT',
        key: `comment:${made[0].id}`,
        payload: { id: made[0].id },
      });
  }
  comments = (status?: string) =>
    this.prisma.mkComment.findMany({
      where: status ? { status } : {},
      orderBy: { at: 'desc' },
      take: 100,
    });
  private async autoReply(id: string) {
    const c = await this.prisma.mkComment.findUnique({ where: { id } });
    if (
      !c ||
      c.status !== 'DRAFTED' ||
      c.escalate ||
      !c.reply ||
      (await this.config.blocked(
        'autoReplies',
        MKT_PLATFORMS[c.platform as MktPlatform].feature,
      )) ||
      (await this.config.state()).mode !== 'LIVE'
    )
      return;
    // Two answers a day to one person at most, so it can never argue with somebody.
    if (
      c.author &&
      (await this.prisma.mkComment.count({
        where: {
          platform: c.platform,
          author: c.author,
          status: 'REPLIED',
          repliedAt: { gte: new Date(Date.now() - 86_400_000) },
        },
      })) >= 2
    )
      return;
    await this.post(c, c.reply, null);
  }
  private async post(c: MkComment, text: string, actorUserId: string | null) {
    const a = PLATFORMS[c.platform as MktPlatform];
    if (a.problem() || !a.reply)
      throw maConflict(a.problem() ?? 'Answer in the app of this platform.');
    if (
      !(
        await this.prisma.mkComment.updateMany({
          where: { id: c.id, status: { in: ['NEW', 'DRAFTED', 'ESCALATED'] } },
          data: { status: 'REPLIED', reply: text, repliedAt: new Date() },
        })
      ).count
    )
      throw maConflict('Already answered.');
    try {
      await a.reply(c.externalId, text);
    } catch (e) {
      // Not sent for certain: open again. Not certain: stays closed, so nobody gets the same answer twice.
      if (!(e instanceof PlatformUnsure))
        await this.prisma.mkComment.update({
          where: { id: c.id },
          data: { status: c.status, repliedAt: null },
        });
      if (e instanceof PlatformUnsure || e instanceof PlatformRefused)
        throw maConflict(e.message);
      throw e;
    }
    await this.config.event(
      'COMMENT',
      `Answered a comment on ${c.platform.toLowerCase()}`,
      { refId: c.id, actorUserId },
    );
  }
  async answer(
    id: string,
    d: { send: boolean; text?: string | null },
    actorUserId: string,
  ) {
    const c = await this.prisma.mkComment.findUnique({ where: { id } });
    if (!c) throw maNotFound('Comment');
    if (!d.send) {
      await this.prisma.mkComment.update({
        where: { id },
        data: { status: 'IGNORED' },
      });
      return { ok: true };
    }
    const text = clean(d.text ?? c.reply, 1000);
    if (!text) throw maFail('INVALID', 'Write an answer.');
    const bad = mktClaimProblems([text], await this.config.claims());
    if (bad.length)
      throw maConflict(
        `${bad[0].text}${bad[0].quote ? ` "${bad[0].quote}"` : ''}`,
      );
    const { mode } = await this.config.state();
    if (mode !== 'LIVE')
      throw maConflict(
        'In draft mode nothing is posted. Copy the answer or switch to live first.',
      );
    await this.post(c, text, actorUserId);
    return { ok: true };
  }

  /** Owners who came from our posts and how far they got. Names only for people who may see leads anyway. */
  async attribution(days: number) {
    const touches = await this.prisma.mkTouch.findMany({
      where: { at: { gte: new Date(Date.now() - days * 86_400_000) } },
      orderBy: { at: 'desc' },
      take: 300,
    });
    const ids = touches.flatMap((t) => (t.saLeadId ? [t.saLeadId] : []));
    const pros = touches.flatMap((t) => (t.prospectId ? [t.prospectId] : []));
    const [leads, prospects] = await Promise.all([
      this.prisma.saLead.findMany({
        where: {
          OR: [{ id: { in: ids } }, { prospectId: { in: pros } }],
          simulated: false,
        },
        select: {
          id: true,
          prospectId: true,
          name: true,
          city: true,
          status: true,
          qualifiedAt: true,
          meetingAt: true,
          onboardedAt: true,
          activatedAt: true,
        },
      }),
      this.prisma.liProspect.findMany({
        where: { id: { in: pros } },
        select: { id: true, name: true, city: true },
      }),
    ]);
    const seen = new Map<
      string,
      Awaited<ReturnType<MaLeadsService['origin']>>
    >();
    const out: Array<Record<string, unknown>> = [];
    for (const t of touches) {
      if (!seen.has(t.code)) seen.set(t.code, await this.origin(t.code));
      const o = seen.get(t.code);
      const l = leads.find(
        (x) =>
          x.id === t.saLeadId ||
          (!!t.prospectId && x.prospectId === t.prospectId),
      );
      const p = prospects.find((x) => x.id === t.prospectId);
      out.push({
        id: t.id,
        at: t.at,
        channel: t.channel,
        firstTouch: t.firstTouch,
        handedOver: t.handedOver,
        name: l?.name ?? p?.name ?? 'Unknown salon',
        city: l?.city ?? p?.city ?? null,
        content: o?.content.title ?? null,
        contentId: o?.content.id ?? null,
        platform: o?.platform ?? null,
        saLeadId: l?.id ?? null,
        status: l?.status ?? 'With Lead Intelligence',
        step: l?.activatedAt
          ? 'Active on FastQue'
          : l?.onboardedAt
            ? 'Onboarded'
            : l?.meetingAt
              ? 'Meeting'
              : l?.qualifiedAt
                ? 'Qualified'
                : l
                  ? 'Talking'
                  : 'New',
      });
    }
    return out;
  }
}
