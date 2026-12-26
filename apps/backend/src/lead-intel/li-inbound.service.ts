import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { Prisma } from '@prisma/client';
import {
  LEAD_CONSENT_TEXT,
  LEAD_CONSENT_VERSION,
  leadNameKey,
  leadPhone,
  type LeadEnquiryInput,
  type LeadNeed,
  type LeadSource,
  analyseLeadText,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { LiConfigService } from './li-config.service';
import { LiProspectsService } from './li-prospects.service';
import {
  canSuppress,
  clip,
  leadFlag,
  liFail,
  suppressionHash,
} from './li-support';
import { getJson, type Fetcher } from './sources/source-types';

export interface InboundLead {
  source: Extract<LeadSource, 'ENQUIRY' | 'META_LEAD_ADS' | 'GOOGLE_LEAD_FORM'>;
  externalId: string;
  ownerName: string | null;
  salonName: string | null;
  phone: string;
  email: string | null;
  city: string | null;
  locality: string | null;
  branches: number | null;
  challenge: string | null;
  needs: LeadNeed[];
  campaign: string | null;
  consentText: string;
  consentVersion: string;
  at: Date;
}

const safeEqual = (a: string, b: string) => {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
};
const env = (n: string) => process.env[n]?.trim() ?? '';
const key = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

/** Form questions are named by whoever built the ad; accept the usual names. */
export function mapFormFields(fields: Array<{ name: string; value: string }>) {
  const get = (re: RegExp) =>
    clip(fields.find((f) => re.test(key(f.name)) && f.value)?.value, 1000);
  const branches = Number(/\d+/.exec(get(/branch|outlets/) ?? '')?.[0]);
  return {
    ownerName:
      get(/^(full_name|user_name|owner_name|name|your_name)$/) ??
      (clip(
        [get(/^first_name$/), get(/^last_name$/)].filter(Boolean).join(' '),
        120,
      ) ||
        null),
    salonName: get(/salon|shop|business_name|company|parlou?r/),
    phone: get(/phone|mobile|whatsapp/),
    email: get(/email/),
    city: get(/^city|city$|town/),
    locality: get(/locality|area|sector/),
    branches: branches > 0 && branches <= 500 ? branches : null,
    challenge: get(/challenge|problem|help|need|question|message|feature/),
  };
}

/** Salon owners who contact FastQue: the enquiry form and lead-form webhooks from ads. */
@Injectable()
export class LiInboundService {
  private readonly log = new Logger(LiInboundService.name);
  fetcher: Fetcher = fetch;
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: LiConfigService,
    private readonly prospects: LiProspectsService,
  ) {}

  status() {
    const meta = [
      'LEAD_INTEL_META_APP_SECRET',
      'LEAD_INTEL_META_VERIFY_TOKEN',
      'LEAD_INTEL_META_PAGE_TOKEN',
    ];
    const ads = leadFlag('LEAD_INTEL_ADS_ENABLED');
    return {
      ENQUIRY: {
        on: leadFlag('LEAD_INTEL_ENQUIRY_ENABLED'),
        missing: [] as string[],
      },
      META_LEAD_ADS: {
        on: ads && meta.every((m) => !!env(m)),
        missing: meta.filter((m) => !env(m)),
      },
      GOOGLE_LEAD_FORM: {
        on: ads && !!env('LEAD_INTEL_GOOGLE_LEAD_KEY'),
        missing: env('LEAD_INTEL_GOOGLE_LEAD_KEY')
          ? []
          : ['LEAD_INTEL_GOOGLE_LEAD_KEY'],
      },
      META_AD_REPORT: {
        on:
          ads &&
          !!env('LEAD_INTEL_META_ADS_TOKEN') &&
          /^\d+$/.test(env('LEAD_INTEL_META_AD_ACCOUNT_ID')),
        missing: [
          'LEAD_INTEL_META_ADS_TOKEN',
          'LEAD_INTEL_META_AD_ACCOUNT_ID',
        ].filter((m) => !env(m)),
      },
    };
  }

  async enquiry(input: LeadEnquiryInput) {
    if (!leadFlag('LEAD_INTEL_ENQUIRY_ENABLED'))
      throw liFail('DISABLED', 'Not available.', HttpStatus.NOT_FOUND);
    // A robot filled the hidden field: answer as usual and keep nothing.
    if (input.website) return { ok: true };
    const phone = leadPhone(input.phone)!;
    // The same person pressing the button twice on one day is one enquiry.
    const externalId = createHash('sha256')
      .update(
        `${phone}|${leadNameKey(input.salonName)}|${LiConfigService.day.indiaDay()}`,
      )
      .digest('hex');
    await this.accept({
      source: 'ENQUIRY',
      externalId,
      ownerName: clip(input.ownerName, 120),
      salonName: clip(input.salonName, 160),
      phone,
      email: null,
      city: clip(input.city, 80),
      locality: clip(input.locality, 120),
      branches: input.branches ?? null,
      challenge: clip(input.challenge, 1000),
      needs: input.needs,
      campaign: clip(input.campaign, 120),
      consentText: LEAD_CONSENT_TEXT,
      consentVersion: LEAD_CONSENT_VERSION,
      at: new Date(),
    });
    return { ok: true };
  }

  /** Stores the request with its consent and makes (or finds) the lead. Safe to call twice. */
  async accept(l: InboundLead): Promise<string | null> {
    const phone = leadPhone(l.phone);
    if (!phone) return null;
    const fields = {
      ownerName: l.ownerName,
      salonName: l.salonName,
      city: l.city,
      locality: l.locality,
      branches: l.branches,
      challenge: l.challenge,
      needs: l.needs,
    } as Prisma.InputJsonValue;
    let inboundId: string;
    try {
      inboundId = (
        await this.prisma.liInbound.create({
          data: {
            id: randomUUID(),
            source: l.source,
            externalId: l.externalId.slice(0, 200),
            campaign: clip(l.campaign, 160),
            fields,
            consentText: l.consentText.slice(0, 1000),
            consentVersion: l.consentVersion.slice(0, 40),
            consentAt: l.at,
          },
        })
      ).id;
    } catch (e) {
      if (!(
        e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'
      ))
        throw e;
      const before = await this.prisma.liInbound.findUnique({
        where: {
          source_externalId: {
            source: l.source,
            externalId: l.externalId.slice(0, 200),
          },
        },
      });
      if (!before || before.prospectId) return before?.prospectId ?? null;
      inboundId = before.id; // The first attempt stopped half-way: finish it.
    }
    const ownerName = l.ownerName;
    // Anyone can type a number into a form, so a "forget me" request stays in force for the agent's own
    // searches. The new request is kept, and a person is asked to check it before calling.
    const askedToForget =
      canSuppress() &&
      !!(await this.prisma.liSuppression.findFirst({
        where: { keyHash: suppressionHash('phone', phone) },
        select: { keyHash: true },
      }));
    const { ids } = await this.prospects.ingest(
      [
        {
          source: l.source,
          externalId: l.externalId,
          url: null,
          license: null,
          name:
            l.salonName ??
            (ownerName ? `Salon of ${ownerName}` : 'Salon (name not given)'),
          category: 'UNISEX_SALON',
          phones: [phone],
          email: l.email,
          website: null,
          socials: [],
          addressLine: null,
          locality: l.locality,
          city: l.city,
          state: null,
          postalCode: null,
          lat: null,
          lng: null,
          operatingStatus: 'UNKNOWN',
          existence: 0.85,
          ownerName,
          ownerStatus: 'SELF_DECLARED_OWNER',
          branches: l.branches,
          data: { form: l.source },
        },
      ],
      null,
      { onRequest: true },
    );
    const prospectId = ids[0] ?? null;
    if (prospectId) {
      const text = l.challenge ?? 'Asked FastQue to get in touch.';
      const needs = [
        ...new Set([...l.needs, ...analyseLeadText(`my salon ${text}`).needs]),
      ];
      await this.prisma.liSignal.upsert({
        where: {
          source_externalId: {
            source: l.source,
            externalId: l.externalId.slice(0, 300),
          },
        },
        update: { prospectId },
        create: {
          prospectId,
          source: l.source,
          externalId: l.externalId.slice(0, 300),
          text,
          businessName: l.salonName,
          city: l.city,
          role: 'OWNER',
          roleConfidence: 0.75,
          level: 'CONFIRMED',
          category: 'SOFTWARE',
          needs,
          strength: 1,
          reasons: [
            'Filled in a FastQue form',
            ...(askedToForget
              ? [
                  'this number asked to be forgotten before, so confirm the owner really sent this',
                ]
              : []),
          ],
          needsReview: askedToForget,
          classifier: 'form',
          postedAt: l.at,
          expiresAt: new Date(l.at.getTime() + 365 * 86_400_000),
        },
      });
      await this.prisma.liInbound.update({
        where: { id: inboundId },
        data: { prospectId },
      });
      await this.config.event('ENQUIRY', 'Asked FastQue to get in touch', {
        prospectId,
        data: { source: l.source },
      });
      await this.prospects.rescore([prospectId]);
    }
    return prospectId;
  }

  // ---------- Facebook / Instagram lead ads ----------

  metaChallenge(q: Record<string, string | undefined>): string {
    if (
      !this.status().META_LEAD_ADS.on ||
      q['hub.mode'] !== 'subscribe' ||
      !safeEqual(
        q['hub.verify_token'] ?? '',
        env('LEAD_INTEL_META_VERIFY_TOKEN'),
      )
    )
      throw liFail('FORBIDDEN', 'Not allowed.', HttpStatus.FORBIDDEN);
    return /^[\w-]{1,200}$/.test(q['hub.challenge'] ?? '')
      ? q['hub.challenge']!
      : '';
  }

  async metaWebhook(
    raw: Buffer | undefined,
    signature: string | undefined,
  ): Promise<{ received: number }> {
    if (!this.status().META_LEAD_ADS.on)
      throw liFail('DISABLED', 'Not available.', HttpStatus.NOT_FOUND);
    const expected = `sha256=${createHmac(
      'sha256',
      env('LEAD_INTEL_META_APP_SECRET'),
    )
      .update(raw ?? Buffer.alloc(0))
      .digest('hex')}`;
    if (!raw || !signature || !safeEqual(signature, expected))
      throw liFail('SIGNATURE', 'Not allowed.', HttpStatus.UNAUTHORIZED);
    const body = JSON.parse(raw.toString('utf8')) as {
      entry?: Array<{
        changes?: Array<{
          field?: string;
          value?: { leadgen_id?: string | number };
        }>;
      }>;
    };
    const ids = (body.entry ?? [])
      .flatMap((e) => e.changes ?? [])
      .filter((c) => c.field === 'leadgen')
      .map((c) => String(c.value?.leadgen_id ?? ''))
      .filter((id) => /^\d{5,30}$/.test(id))
      .slice(0, 50);
    const meter = { requests: 0, bytes: 0 };
    let received = 0;
    for (const id of ids) {
      const base = `https://graph.facebook.com/${env('LEAD_INTEL_META_API_VERSION') || 'v27.0'}`;
      const r = await getJson<{
        id: string;
        created_time?: string;
        campaign_id?: string;
        campaign_name?: string;
        is_organic?: boolean;
        field_data?: Array<{ name: string; values?: string[] }>;
      }>(
        this.fetcher,
        meter,
        `${base}/${id}?fields=id,created_time,campaign_id,campaign_name,is_organic,field_data`,
        {
          headers: {
            authorization: `Bearer ${env('LEAD_INTEL_META_PAGE_TOKEN')}`,
          },
        },
      );
      const f = mapFormFields(
        (r.field_data ?? []).map((x) => ({
          name: x.name,
          value: x.values?.[0] ?? '',
        })),
      );
      if (!f.phone || !leadPhone(f.phone)) {
        this.log.warn(
          'A Facebook lead form arrived without a usable phone number.',
        );
        continue;
      }
      await this.accept({
        ...f,
        phone: f.phone,
        source: 'META_LEAD_ADS',
        externalId: r.id,
        needs: [],
        campaign: r.campaign_id ?? null,
        consentText: `Submitted a Facebook/Instagram lead form${r.campaign_name ? ` in "${r.campaign_name}"` : ''}. The form shows its own privacy notice.`,
        consentVersion: 'meta-lead-form',
        at: r.created_time ? new Date(r.created_time) : new Date(),
      });
      received += 1;
    }
    await this.config.usage('META_LEAD_ADS', meter);
    return { received };
  }

  // ---------- Google Ads lead forms ----------

  async googleWebhook(body: {
    google_key?: unknown;
    lead_id?: unknown;
    is_test?: unknown;
    campaign_id?: unknown;
    user_column_data?: unknown;
  }): Promise<Record<string, never>> {
    if (!this.status().GOOGLE_LEAD_FORM.on)
      throw liFail('DISABLED', 'Not available.', HttpStatus.NOT_FOUND);
    if (
      typeof body?.google_key !== 'string' ||
      !safeEqual(body.google_key, env('LEAD_INTEL_GOOGLE_LEAD_KEY'))
    )
      throw liFail('KEY', 'Not allowed.', HttpStatus.UNAUTHORIZED);
    // Google's "send test data" button must succeed without creating a fake lead.
    if (body.is_test === true) return {};
    if (
      typeof body.lead_id !== 'string' ||
      !body.lead_id ||
      !Array.isArray(body.user_column_data)
    )
      throw liFail('VALIDATION', 'Unexpected form data.');
    const f = mapFormFields(
      (
        body.user_column_data as Array<{
          column_id?: unknown;
          string_value?: unknown;
        }>
      )
        .slice(0, 50)
        .map((c) => ({
          name: typeof c?.column_id === 'string' ? c.column_id : '',
          value: typeof c?.string_value === 'string' ? c.string_value : '',
        })),
    );
    if (!f.phone || !leadPhone(f.phone)) return {};
    await this.accept({
      ...f,
      phone: f.phone,
      source: 'GOOGLE_LEAD_FORM',
      externalId: body.lead_id,
      needs: [],
      campaign: ['string', 'number'].includes(typeof body.campaign_id)
        ? String(body.campaign_id)
        : null,
      consentText:
        'Submitted a Google Ads lead form. The form links to its own privacy policy.',
      consentVersion: 'google-lead-form',
      at: new Date(),
    });
    return {};
  }

  // ---------- Campaign report ----------

  /** Read-only ad figures from Meta. Nothing here can start, change or pay for an ad. */
  private async metaFigures(days: number): Promise<Map<
    string,
    {
      name: string;
      impressions: number;
      clicks: number;
      spend: number;
      currency: string;
    }
  > | null> {
    if (!this.status().META_AD_REPORT.on) return null;
    const until = LiConfigService.day.indiaDay();
    const since = LiConfigService.day.addDays(until, -days);
    const meter = { requests: 0, bytes: 0 };
    const q = new URLSearchParams({
      level: 'campaign',
      fields:
        'campaign_id,campaign_name,impressions,clicks,spend,account_currency',
      time_range: JSON.stringify({ since, until }),
      limit: '200',
    });
    try {
      const r = await getJson<{ data?: Array<Record<string, string>> }>(
        this.fetcher,
        meter,
        `https://graph.facebook.com/${env('LEAD_INTEL_META_API_VERSION') || 'v27.0'}/act_${env('LEAD_INTEL_META_AD_ACCOUNT_ID')}/insights?${q}`,
        {
          headers: {
            authorization: `Bearer ${env('LEAD_INTEL_META_ADS_TOKEN')}`,
          },
        },
      );
      return new Map(
        (r.data ?? []).map((d) => [
          d.campaign_id,
          {
            name: d.campaign_name,
            impressions: Number(d.impressions) || 0,
            clicks: Number(d.clicks) || 0,
            spend: Number(d.spend) || 0,
            currency: d.account_currency ?? 'INR',
          },
        ]),
      );
    } catch (e) {
      this.log.warn(
        `Meta ad figures: ${e instanceof Error ? e.message : 'failed'}`,
      );
      return null;
    }
  }

  async campaigns(days = 90) {
    const from = new Date(Date.now() - days * 86_400_000);
    const { settings } = await this.config.state();
    const [rows, named, figures] = await Promise.all([
      this.prisma.liInbound.findMany({
        where: { createdAt: { gte: from } },
        select: {
          source: true,
          campaign: true,
          prospectId: true,
          prospect: { select: { score: true, status: true } },
        },
      }),
      this.prisma.viCampaign.findMany({
        select: {
          code: true,
          name: true,
          metaCampaignId: true,
          googleAdsCampaignId: true,
        },
      }),
      this.metaFigures(days),
    ]);
    const groups = new Map<
      string,
      {
        source: string;
        campaign: string | null;
        leads: Set<string>;
        qualified: Set<string>;
        onboarded: Set<string>;
        forms: number;
      }
    >();
    const group = (source: string, campaign: string | null) => {
      const k = `${source}|${campaign ?? ''}`;
      if (!groups.has(k))
        groups.set(k, {
          source,
          campaign,
          leads: new Set(),
          qualified: new Set(),
          onboarded: new Set(),
          forms: 0,
        });
      return groups.get(k)!;
    };
    for (const id of figures?.keys() ?? []) group('META_LEAD_ADS', id);
    for (const r of rows) {
      const g = group(r.source, r.campaign);
      g.forms += 1;
      if (!r.prospectId) continue;
      g.leads.add(r.prospectId);
      if ((r.prospect?.score ?? 0) >= settings.minScore)
        g.qualified.add(r.prospectId);
      if (r.prospect?.status === 'ONBOARDED') g.onboarded.add(r.prospectId);
    }
    const per = (spend: number | null, n: number) =>
      spend == null || !n ? null : Math.round((spend / n) * 100) / 100;
    return [...groups.values()]
      .map((g) => {
        const f =
          g.source === 'META_LEAD_ADS' && g.campaign
            ? figures?.get(g.campaign)
            : undefined;
        const known = named.find(
          (n) =>
            g.campaign &&
            [n.code, n.metaCampaignId, n.googleAdsCampaignId].includes(
              g.campaign,
            ),
        );
        return {
          source: g.source,
          campaign: g.campaign,
          name: f?.name ?? known?.name ?? null,
          impressions: f?.impressions ?? null,
          clicks: f?.clicks ?? null,
          spend: f?.spend ?? null,
          currency: f?.currency ?? null,
          forms: g.forms,
          leads: g.leads.size,
          qualified: g.qualified.size,
          onboarded: g.onboarded.size,
          costPerLead: per(f?.spend ?? null, g.leads.size),
          costPerQualified: per(f?.spend ?? null, g.qualified.size),
        };
      })
      .sort((a, b) => b.leads - a.leads);
  }
}
