import { HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import {
  LEAD_BUSINESS_CATEGORIES,
  LEAD_INTENT_LEVELS,
  LEAD_NEEDS,
  LEAD_OUTCOME_FROM_CRM,
  LEAD_SOURCES,
  compareLeads,
  leadBrandKey,
  leadDataConfidence,
  leadDistanceKm,
  leadDomain,
  leadFit,
  leadNameKey,
  leadPhone,
  leadPitch,
  scoreLead,
  type LeadBulkInput,
  type LeadBusinessCategory,
  type LeadConfidence,
  type LeadIdentity,
  type LeadIntentLevel,
  type LeadNeed,
  type LeadOutcome,
  type LeadOwnerStatus,
  type LeadRole,
  type LeadScoreWeights,
  type LeadUpdateInput,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { CrmLeadsService } from '../crm/crm-leads.service';
import type { CrmActor } from '../crm/crm-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { LiConfigService } from './li-config.service';
import {
  canSuppress,
  clip,
  liFail,
  suppressionHash,
  webUrl,
} from './li-support';
import type { BusinessRecord } from './sources/source-types';

const missing = (what = 'Lead') =>
  liFail('NOT_FOUND', `${what} not found.`, HttpStatus.NOT_FOUND);
const pct = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

export const scoreSelect = {
  id: true,
  areaId: true,
  category: true,
  ownerStatus: true,
  phone: true,
  otherPhones: true,
  email: true,
  socials: true,
  addressLine: true,
  city: true,
  lat: true,
  lng: true,
  onlineBooking: true,
  branches: true,
  operatingStatus: true,
  distanceKm: true,
  area: { select: { lat: true, lng: true, radiusKm: true } },
  signals: {
    where: { status: 'OPEN' },
    select: {
      level: true,
      strength: true,
      needs: true,
      role: true,
      category: true,
      postedAt: true,
      collectedAt: true,
    },
  },
  evidence: { select: { confidence: true, source: true } },
  feedback: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { outcome: true },
  },
} satisfies Prisma.LiProspectSelect;
type ScoreRow = Prisma.LiProspectGetPayload<{ select: typeof scoreSelect }>;

/** Everything that follows from the facts. The same function serves a new lead and every rescore. */
export function deriveLead(
  p: ScoreRow,
  weights: LeadScoreWeights,
  now = new Date(),
) {
  const status = p.ownerStatus as LeadOwnerStatus;
  const last = p.feedback[0]?.outcome as LeadOutcome | undefined;
  const distanceKm =
    p.area && p.lat != null && p.lng != null
      ? leadDistanceKm(p.area.lat, p.area.lng, p.lat, p.lng)
      : null;
  const radiusKm = p.area?.radiusKm ?? null;
  const signals = p.signals.map((s) => ({
    level: s.level as LeadIntentLevel,
    strength: s.strength,
    needs: s.needs as LeadNeed[],
    role: s.role as LeadRole,
    at: s.postedAt ?? s.collectedAt,
    category: s.category,
  }));
  const badContact = last === 'INCORRECT_CONTACT';
  const r = scoreLead(
    {
      signals,
      ownerStatus: status,
      hasPhone: !!p.phone && !badContact,
      hasEmail: !!p.email,
      hasSocial: p.socials.length > 0,
      distanceKm,
      radiusKm,
      onlineBooking: p.onlineBooking,
      branches: p.branches,
      now,
    },
    weights,
  );
  const sources = new Set(p.evidence.map((e) => e.source));
  const seen = Math.max(0, ...p.evidence.map((e) => e.confidence ?? 0.5));
  const inbound = ['ENQUIRY', 'META_LEAD_ADS', 'GOOGLE_LEAD_FORM'].some((s) =>
    sources.has(s),
  );
  const level = r.level;
  const confidence: LeadConfidence = {
    existence:
      p.operatingStatus === 'CLOSED'
        ? 0
        : pct(
            Math.max(seen * 100, inbound ? 85 : 0) +
              (sources.size > 1 ? 10 : 0),
          ),
    location: p.lat != null ? (p.addressLine ? 85 : 70) : p.city ? 30 : 0,
    owner: {
      VERIFIED_OWNER: 100,
      SELF_DECLARED_OWNER: 75,
      PROBABLE_OWNER: 50,
      MANAGER: 45,
      GENERAL_CONTACT: 15,
      UNKNOWN: 0,
    }[status],
    decisionMaker: {
      VERIFIED_OWNER: 95,
      SELF_DECLARED_OWNER: 75,
      PROBABLE_OWNER: 50,
      MANAGER: 40,
      GENERAL_CONTACT: 10,
      UNKNOWN: 0,
    }[status],
    contact: badContact
      ? 5
      : p.phone
        ? inbound
          ? 90
          : sources.size > 1
            ? 75
            : 60
        : p.email || p.socials.length
          ? 35
          : 0,
    need: signals.some((s) => s.needs.length)
      ? { CONFIRMED: 90, EXPLICIT: 80, INFERRED: 50, GENERAL: 20 }[level]
      : r.needs.length
        ? 25
        : 0,
    interest: level === 'CONFIRMED' ? 100 : 0,
  };
  const dataConfidence = leadDataConfidence(confidence);
  const open =
    p.operatingStatus === 'CLOSED'
      ? false
      : p.operatingStatus === 'OPEN'
        ? true
        : null;
  const latest = signals.length
    ? new Date(Math.max(...signals.map((s) => s.at.getTime())))
    : null;
  return {
    distanceKm: distanceKm == null ? null : Math.round(distanceKm * 100) / 100,
    confidence,
    dataConfidence,
    score: open === false ? 0 : r.score,
    possibleMax: open === false ? 0 : r.possibleMax,
    band: open === false ? 'LOW' : r.band,
    scoreParts: r.parts,
    needs: r.needs,
    intentLevel: level,
    intentCategory:
      [...signals]
        .sort((a, b) => b.strength - a.strength)
        .find((s) => s.level === level)?.category ?? null,
    lastSignalAt: latest,
    fit: leadFit({
      category: p.category as LeadBusinessCategory,
      hasPhone: !!p.phone && !badContact,
      hasSocial: p.socials.length > 0,
      hasEmail: !!p.email,
      dataConfidence,
      distanceKm,
      radiusKm,
      open,
    }),
  };
}

const KNOWN = {
  id: true,
  name: true,
  phone: true,
  lat: true,
  lng: true,
  city: true,
  domain: true,
  status: true,
  mergedIntoId: true,
  lockedFields: true,
  category: true,
  ownerName: true,
  ownerStatus: true,
  otherPhones: true,
  email: true,
  website: true,
  socials: true,
  addressLine: true,
  locality: true,
  state: true,
  postalCode: true,
  branches: true,
  operatingStatus: true,
  sources: true,
  areaId: true,
  distanceKm: true,
} satisfies Prisma.LiProspectSelect;
type Known = Prisma.LiProspectGetPayload<{ select: typeof KNOWN }>;
type SalonRef = LeadIdentity & { id: string };

export interface IngestCounts {
  found: number;
  created: number;
  updated: number;
  duplicates: number;
  toReview: number;
  existingSalons: number;
  inCrm: number;
  closed: number;
  rejected: number;
}
export const emptyCounts = (): IngestCounts => ({
  found: 0,
  created: 0,
  updated: 0,
  duplicates: 0,
  toReview: 0,
  existingSalons: 0,
  inCrm: 0,
  closed: 0,
  rejected: 0,
});

const cell = (n: number) => Math.floor(n / 0.002);

/** Quick lookups over everything already known near an area, so each listing needs no query. */
export class LeadIndex {
  readonly byId = new Map<string, Known>();
  private readonly phones = new Map<string, Set<string>>();
  private readonly cells = new Map<string, Set<string>>();
  private readonly domains = new Map<string, Set<string>>();
  readonly evidence = new Map<string, string>();
  private readonly put = (m: Map<string, Set<string>>, k: string, id: string) =>
    m.set(k, (m.get(k) ?? new Set()).add(id));
  add(p: Known) {
    this.byId.set(p.id, p);
    for (const n of [p.phone, ...p.otherPhones])
      if (n) this.put(this.phones, n, p.id);
    if (p.domain) this.put(this.domains, p.domain, p.id);
    if (p.lat != null && p.lng != null)
      this.put(this.cells, `${cell(p.lat)}:${cell(p.lng)}`, p.id);
  }
  near(
    phones: string[],
    domain: string | null,
    lat: number | null,
    lng: number | null,
  ): Known[] {
    const ids = new Set<string>();
    for (const n of phones) this.phones.get(n)?.forEach((id) => ids.add(id));
    if (domain) this.domains.get(domain)?.forEach((id) => ids.add(id));
    if (lat != null && lng != null)
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          this.cells
            .get(`${cell(lat) + a}:${cell(lng) + b}`)
            ?.forEach((id) => ids.add(id));
    return [...ids]
      .map((id) => this.byId.get(id)!)
      .filter((p) => p && p.status !== 'MERGED');
  }
}

/**
 * The FastQue city a map listing means ("NOIDA", "New Delhi", "Ghaziabad Sub-District"). A misspelled
 * city or a village gives null, and the searched area's city is used; the address keeps its words.
 */
export function knownCity(
  raw: string | null | undefined,
  places: ReadonlyArray<{ name: string; city: string }>,
): string | null {
  const plain = (x: string) =>
    ` ${x
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()} `;
  const text = plain(raw ?? '');
  const hit = places
    .flatMap((p) => [
      { key: plain(p.city), city: p.city },
      { key: plain(p.name), city: p.city },
    ])
    .filter((x) => x.key.trim() && text.includes(x.key))
    .sort((x, y) => y.key.length - x.key.length)[0];
  return hit?.city ?? null;
}

@Injectable()
export class LiProspectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: LiConfigService,
    private readonly crmLeads: CrmLeadsService,
  ) {}

  // ---------- Taking in businesses ----------

  async loadIndex(
    area: { lat: number; lng: number; radiusKm: number } | null,
    records: BusinessRecord[],
  ): Promise<LeadIndex> {
    const ix = new LeadIndex();
    const phones = [
      ...new Set(
        records
          .flatMap((r) => r.phones.map((p) => leadPhone(p)))
          .filter((p): p is string => !!p),
      ),
    ];
    const domains = [
      ...new Set(
        records
          .map((r) => leadDomain(r.website))
          .filter((d): d is string => !!d),
      ),
    ];
    const pad = 0.004;
    const boxes = area
      ? [
          {
            lat: {
              gte: area.lat - area.radiusKm / 110 - pad,
              lte: area.lat + area.radiusKm / 110 + pad,
            },
            lng: {
              gte: area.lng - area.radiusKm / 90 - pad,
              lte: area.lng + area.radiusKm / 90 + pad,
            },
          },
        ]
      : records
          .filter((r) => r.lat != null && r.lng != null)
          .slice(0, 200)
          .map((r) => ({
            lat: { gte: r.lat! - pad, lte: r.lat! + pad },
            lng: { gte: r.lng! - pad, lte: r.lng! + pad },
          }));
    const or: Prisma.LiProspectWhereInput[] = [
      ...boxes,
      ...(phones.length
        ? [{ phone: { in: phones } }, { otherPhones: { hasSome: phones } }]
        : []),
      ...(domains.length ? [{ domain: { in: domains } }] : []),
    ];
    if (or.length)
      for (const p of await this.prisma.liProspect.findMany({
        where: { OR: or },
        select: KNOWN,
      }))
        ix.add(p);
    for (let i = 0; i < records.length; i += 1000) {
      const part = records.slice(i, i + 1000);
      const seen = await this.prisma.liEvidence.findMany({
        where: {
          source: part[0].source,
          externalId: { in: part.map((r) => r.externalId) },
        },
        select: {
          externalId: true,
          source: true,
          prospectId: true,
          prospect: { select: KNOWN },
        },
      });
      for (const e of seen) {
        ix.evidence.set(`${e.source}:${e.externalId}`, e.prospectId);
        if (!ix.byId.has(e.prospectId)) ix.add(e.prospect);
      }
    }
    return ix;
  }

  private async salons(): Promise<SalonRef[]> {
    const rows = await this.prisma.salon.findMany({
      select: {
        id: true,
        name: true,
        phone: true,
        lat: true,
        lng: true,
        city: { select: { name: true } },
      },
    });
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      phone: leadPhone(s.phone),
      lat: s.lat,
      lng: s.lng,
      city: s.city?.name ?? null,
      domain: null,
    }));
  }
  private async crm(): Promise<SalonRef[]> {
    const rows = await this.prisma.employeeCrmLead.findMany({
      select: {
        id: true,
        shopName: true,
        phone: true,
        whatsappPhone: true,
        latitude: true,
        longitude: true,
        city: true,
      },
    });
    return rows.map((l) => ({
      id: l.id,
      name: l.shopName,
      phone: leadPhone(l.phone) ?? leadPhone(l.whatsappPhone),
      lat: l.latitude,
      lng: l.longitude,
      city: l.city,
      domain: null,
    }));
  }

  /**
   * Adds or updates leads from one source. A listing joins an existing lead only on strong evidence;
   * a doubtful match becomes a question for a person. Salons already on FastQue are kept aside.
   */
  async ingest(
    records: BusinessRecord[],
    area: {
      id: string;
      city: string;
      state: string;
      lat: number;
      lng: number;
      radiusKm: number;
    } | null,
    o: {
      categories?: readonly string[];
      now?: Date;
      /** The owner sent a form: not something the agent found by itself. */
      onRequest?: boolean;
    } = {},
  ): Promise<{ counts: IngestCounts; ids: string[] }> {
    const now = o.now ?? new Date();
    const counts = emptyCounts();
    counts.found = records.length;
    const wanted = records.filter(
      (r) =>
        leadNameKey(r.name) &&
        (!o.categories || o.categories.includes(r.category)),
    );
    counts.rejected = records.length - wanted.length;
    if (!wanted.length) return { counts, ids: [] };
    const [places, ix, salons, crm, forgotten, { version, weights }] =
      await Promise.all([
        this.prisma.liArea.findMany({ select: { name: true, city: true } }),
        this.loadIndex(area, wanted),
        this.salons(),
        this.crm(),
        this.forgotten(wanted),
        this.config.activeWeights(),
      ]);
    const cityOf = (r: BusinessRecord) =>
      area && ['OVERTURE', 'OSM'].includes(r.source)
        ? (knownCity(r.city, places) ?? area.city)
        : (clip(r.city, 80) ?? area?.city ?? null);
    const usedCrm = new Set(
      (
        await this.prisma.liProspect.findMany({
          where: { crmLeadId: { not: null } },
          select: { crmLeadId: true },
        })
      ).map((p) => p.crmLeadId),
    );
    const creates: Prisma.LiProspectCreateManyInput[] = [];
    const evidence: Prisma.LiEvidenceCreateManyInput[] = [];
    const updates = new Map<string, Prisma.LiProspectUncheckedUpdateInput>();
    const pairs: Array<{ aId: string; bId: string; reason: string }> = [];
    const refresh: Array<{ r: BusinessRecord; prospectId: string }> = [];
    const touched = new Set<string>();

    for (const r of wanted) {
      if (!o.onRequest && forgotten(r)) {
        counts.rejected += 1;
        continue;
      }
      const phones = [
        ...new Set(
          r.phones.map((p) => leadPhone(p)).filter((p): p is string => !!p),
        ),
      ];
      const website = webUrl(r.website);
      const domain = leadDomain(website);
      const me: LeadIdentity = {
        name: r.name,
        phone: phones[0] ?? null,
        lat: r.lat,
        lng: r.lng,
        city: cityOf(r),
        domain,
      };
      const key = `${r.source}:${r.externalId}`;
      let target = ix.byId.get(ix.evidence.get(key) ?? '');
      const known = !!target;
      const doubts: Array<{ id: string; reason: string }> = [];
      if (!target)
        for (const c of ix.near(phones, domain, r.lat, r.lng)) {
          // Compare on whichever number the two have in common.
          const shared = phones.find(
            (p) => p === c.phone || c.otherPhones.includes(p),
          );
          const v = compareLeads(
            { ...me, phone: shared ?? me.phone },
            { ...c, phone: shared ?? c.phone },
          );
          if (v.verdict === 'SAME') {
            target = c;
            break;
          }
          if (v.verdict === 'REVIEW')
            doubts.push({ id: c.id, reason: v.reason });
        }
      if (!target && r.operatingStatus === 'CLOSED') {
        counts.closed += 1;
        continue;
      }
      const facts = {
        phone: phones[0] ?? null,
        email: r.email?.toLowerCase().slice(0, 254) ?? null,
        website,
        domain,
        addressLine: clip(r.addressLine, 400),
        locality: clip(r.locality, 120),
        city: cityOf(r),
        state: clip(r.state, 80) ?? area?.state ?? null,
        postalCode: /^\d{6}$/.test(r.postalCode ?? '') ? r.postalCode : null,
        lat: r.lat,
        lng: r.lng,
        branches: r.branches ?? null,
        ownerName: clip(r.ownerName, 120),
      };
      const socials = [
        ...new Set(
          r.socials.map((s) => webUrl(s)).filter((s): s is string => !!s),
        ),
      ].slice(0, 6);
      const distanceKm =
        area && r.lat != null && r.lng != null
          ? leadDistanceKm(area.lat, area.lng, r.lat, r.lng)
          : null;
      const proof = {
        source: r.source,
        externalId: r.externalId.slice(0, 300),
        url: webUrl(r.url),
        license: clip(r.license, 120),
        data: {
          name: r.name,
          phones,
          category: r.category,
          ...r.data,
        } as Prisma.InputJsonValue,
        confidence: r.existence,
        collectedAt: now,
        expiresAt: this.expiry(r.source, now),
      };

      if (target) {
        const patch: Prisma.LiProspectUncheckedUpdateInput = {
          ...updates.get(target.id),
          lastSeenAt: now,
        };
        const t = target as unknown as Record<string, unknown>;
        // Fill gaps only: a second source never silently replaces a fact, and never a person's correction.
        for (const [k, v] of Object.entries(facts))
          if (v != null && t[k] == null && !target.lockedFields.includes(k)) {
            (patch as Record<string, unknown>)[k] = v;
            t[k] = v;
          }
        const others = [
          ...new Set([
            ...target.otherPhones,
            ...phones.filter((p) => p !== target.phone),
          ]),
        ].slice(0, 5);
        if (others.length !== target.otherPhones.length)
          patch.otherPhones = target.otherPhones = others;
        const social = [...new Set([...target.socials, ...socials])].slice(
          0,
          6,
        );
        if (social.length !== target.socials.length)
          patch.socials = target.socials = social;
        if (!target.sources.includes(r.source))
          patch.sources = target.sources = [...target.sources, r.source];
        const claim =
          r.ownerStatus && !target.lockedFields.includes('ownerStatus')
            ? r.ownerStatus
            : null;
        if (
          claim &&
          ['UNKNOWN', 'GENERAL_CONTACT'].includes(target.ownerStatus)
        )
          patch.ownerStatus = target.ownerStatus = claim;
        else if (target.ownerStatus === 'UNKNOWN' && target.phone)
          patch.ownerStatus = target.ownerStatus = 'GENERAL_CONTACT';
        if (
          r.operatingStatus !== 'UNKNOWN' &&
          r.operatingStatus !== target.operatingStatus
        ) {
          patch.operatingStatus = target.operatingStatus = r.operatingStatus;
          if (r.operatingStatus === 'CLOSED') {
            counts.closed += 1;
            if (['NEW', 'REVIEWED'].includes(target.status)) {
              patch.status = target.status = 'REJECTED';
              patch.rejectReason = 'Closed, according to the listing';
            }
          }
        }
        if (
          area &&
          (target.areaId == null ||
            (distanceKm != null &&
              target.distanceKm != null &&
              distanceKm < target.distanceKm - 0.01))
        )
          patch.areaId = target.areaId = area.id;
        updates.set(target.id, patch);
        touched.add(target.id);
        if (known) refresh.push({ r, prospectId: target.id });
        else {
          counts.duplicates += 1;
          evidence.push({ ...proof, prospectId: target.id });
          ix.evidence.set(key, target.id);
          ix.add(target);
        }
        counts.updated += 1;
        continue;
      }

      const id = randomUUID();
      const salon = this.match(me, phones, salons);
      const lead = salon ? null : this.match(me, phones, crm);
      if (salon) counts.existingSalons += 1;
      if (lead) counts.inCrm += 1;
      const crmLeadId = lead && !usedCrm.has(lead.id) ? lead.id : null;
      if (crmLeadId) usedCrm.add(crmLeadId);
      const ownerStatus =
        r.ownerStatus ?? (phones.length ? 'GENERAL_CONTACT' : 'UNKNOWN');
      const row = {
        id,
        ...facts,
        name: r.name.trim().slice(0, 200),
        nameKey: leadNameKey(r.name).slice(0, 200),
        brandKey: leadBrandKey(r.name).slice(0, 200),
        category: r.category as string,
        ownerStatus: ownerStatus as string,
        otherPhones: phones.slice(1, 6),
        socials,
        operatingStatus: r.operatingStatus as string,
        sources: [r.source as string],
        areaId: area?.id ?? null,
        status: salon ? 'EXISTING_SALON' : lead ? 'IN_CRM' : 'NEW',
        matchedSalonId: salon?.id ?? null,
        crmLeadId,
        firstSeenAt: now,
        lastSeenAt: now,
        updatedAt: now,
        scoreVersion: version,
      };
      const d = deriveLead(
        {
          ...row,
          onlineBooking: null,
          distanceKm,
          area,
          signals: [],
          evidence: [{ confidence: r.existence, source: r.source }],
          feedback: [],
        },
        weights,
        now,
      );
      creates.push({
        ...row,
        ...d,
        confidence: d.confidence as unknown as Prisma.InputJsonValue,
        scoreParts: d.scoreParts as unknown as Prisma.InputJsonValue,
      });
      evidence.push({ ...proof, prospectId: id });
      ix.evidence.set(key, id);
      ix.add({
        ...row,
        distanceKm,
        mergedIntoId: null,
        lockedFields: [],
      });
      touched.add(id);
      if (!salon && !lead) counts.created += 1;
      for (const q of doubts.slice(0, 3)) {
        const [aId, bId] = [q.id, id].sort();
        pairs.push({ aId, bId, reason: q.reason });
      }
    }

    const made = new Set(creates.map((c) => c.id));
    for (let i = 0; i < creates.length; i += 500)
      await this.prisma.liProspect.createMany({
        data: creates.slice(i, i + 500),
        skipDuplicates: true,
      });
    for (let i = 0; i < evidence.length; i += 500)
      await this.prisma.liEvidence.createMany({
        data: evidence.slice(i, i + 500),
        skipDuplicates: true,
      });
    if (pairs.length)
      counts.toReview = (
        await this.prisma.liDuplicate.createMany({
          data: pairs,
          skipDuplicates: true,
        })
      ).count;
    const seenOnly: string[] = [];
    const work: Array<() => Promise<unknown>> = [];
    for (const [id, patch] of updates) {
      if (Object.keys(patch).length === 1 && !made.has(id)) seenOnly.push(id);
      else
        work.push(() =>
          this.prisma.liProspect.update({ where: { id }, data: patch }),
        );
    }
    for (const x of refresh)
      work.push(() =>
        this.prisma.liEvidence.update({
          where: {
            source_externalId: {
              source: x.r.source,
              externalId: x.r.externalId.slice(0, 300),
            },
          },
          data: {
            collectedAt: now,
            confidence: x.r.existence,
            data: {
              name: x.r.name,
              phones: x.r.phones,
              category: x.r.category,
              ...x.r.data,
            },
          },
        }),
      );
    for (let i = 0; i < work.length; i += 8)
      await Promise.all(work.slice(i, i + 8).map((f) => f()));
    if (seenOnly.length)
      await this.prisma.liProspect.updateMany({
        where: { id: { in: seenOnly } },
        data: { lastSeenAt: now },
      });
    await this.markChains([...touched]);
    await this.rescore([...touched].filter((id) => updates.has(id)));
    return { counts, ids: [...touched] };
  }

  private expiry(source: string, now: Date): Date | null {
    const days =
      LEAD_SOURCES[source as keyof typeof LEAD_SOURCES]?.retentionDays;
    return days ? new Date(now.getTime() + days * 86_400_000) : null;
  }

  private match(
    me: LeadIdentity,
    phones: string[],
    known: SalonRef[],
  ): SalonRef | null {
    for (const s of known) {
      const phone = s.phone && phones.includes(s.phone) ? s.phone : me.phone;
      // Far-away salons with another number cannot match; skip the name comparison for speed.
      if (
        phone !== s.phone &&
        s.lat != null &&
        me.lat != null &&
        Math.abs(s.lat - me.lat) > 0.01
      )
        continue;
      const v = compareLeads({ ...me, phone }, s).verdict;
      // The same number is enough here: asking a salon that is already with us to join would be a mistake.
      if (v === 'SAME' || (phone && phone === s.phone)) return s;
    }
    return null;
  }

  /** Listings that share a phone or website are branches of one business: count them. */
  private async markChains(ids: string[]) {
    if (!ids.length) return;
    await this.prisma.$executeRaw`
      UPDATE li_prospects p SET branches = c.n
      FROM (
        SELECT t.id, GREATEST(
          (SELECT count(*) FROM li_prospects o WHERE o.phone = t.phone AND o.status <> 'MERGED'),
          (SELECT count(*) FROM li_prospects o WHERE o.domain = t.domain AND o.status <> 'MERGED'))::int AS n
        FROM li_prospects t WHERE t.id = ANY(${ids}::uuid[])
      ) c
      WHERE p.id = c.id AND c.n > 1 AND c.n > COALESCE(p.branches, 0) AND NOT ('branches' = ANY(p."lockedFields"))`;
  }

  private async forgotten(
    records: BusinessRecord[],
  ): Promise<(r: BusinessRecord) => boolean> {
    if (
      !canSuppress() ||
      !(await this.prisma.liSuppression.findFirst({
        select: { keyHash: true },
      }))
    )
      return () => false;
    const keys = (r: BusinessRecord) => [
      suppressionHash('listing', `${r.source}:${r.externalId}`),
      ...r.phones
        .map((p) => leadPhone(p))
        .filter(Boolean)
        .map((p) => suppressionHash('phone', p!)),
    ];
    const all = [...new Set(records.flatMap(keys))];
    const hit = new Set<string>();
    for (let i = 0; i < all.length; i += 5000)
      for (const s of await this.prisma.liSuppression.findMany({
        where: { keyHash: { in: all.slice(i, i + 5000) } },
      }))
        hit.add(s.keyHash);
    return (r) => keys(r).some((k) => hit.has(k));
  }

  // ---------- Scoring ----------

  /** Recomputes leads (all of them when no ids are given) in blocks, one statement per block. */
  async rescore(ids?: string[], now = new Date()): Promise<number> {
    if (ids && !ids.length) return 0;
    const { version, weights } = await this.config.activeWeights();
    let after: string | undefined;
    let done = 0;
    for (let i = 0; ; i++) {
      const rows = await this.prisma.liProspect.findMany({
        where: ids
          ? { id: { in: ids.slice(i * 500, (i + 1) * 500) } }
          : {
              status: { not: 'MERGED' },
              ...(after ? { id: { gt: after } } : {}),
            },
        select: scoreSelect,
        orderBy: { id: 'asc' },
        take: 500,
      });
      if (!rows.length) return done;
      const values = rows.map((p) => ({
        id: p.id,
        ...deriveLead(p, weights, now),
      }));
      await this.prisma.$executeRaw`
        UPDATE li_prospects p SET "distanceKm" = v."distanceKm", confidence = v.confidence, "dataConfidence" = v."dataConfidence", score = v.score, "possibleMax" = v."possibleMax",
          band = v.band, "scoreParts" = v."scoreParts", needs = ARRAY(SELECT jsonb_array_elements_text(v.needs)), "intentLevel" = v."intentLevel", "intentCategory" = v."intentCategory",
          "lastSignalAt" = v."lastSignalAt", fit = v.fit, "scoreVersion" = ${version}
        FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb) AS v(id uuid, "distanceKm" float8, confidence jsonb, "dataConfidence" int, score int, "possibleMax" int, band text, "scoreParts" jsonb, needs jsonb, "intentLevel" text, "intentCategory" text, "lastSignalAt" timestamptz, fit int)
        WHERE p.id = v.id`;
      done += rows.length;
      after = rows[rows.length - 1].id;
      if (ids && (i + 1) * 500 >= ids.length) return done;
    }
  }

  // ---------- One lead ----------

  async detail(id: string) {
    const p = await this.prisma.liProspect.findUnique({
      where: { id },
      include: {
        area: { select: { id: true, name: true, radiusKm: true } },
        evidence: { orderBy: { collectedAt: 'desc' } },
        signals: { orderBy: { collectedAt: 'desc' }, take: 50 },
        feedback: { orderBy: { createdAt: 'desc' }, take: 50 },
        inbound: { orderBy: { createdAt: 'desc' }, take: 10 },
        mergedFrom: { select: { id: true, name: true } },
        duplicateA: {
          where: { status: 'OPEN' },
          include: { b: { select: { id: true, name: true } } },
        },
        duplicateB: {
          where: { status: 'OPEN' },
          include: { a: { select: { id: true, name: true } } },
        },
      },
    });
    if (!p) throw missing();
    const [events, crmLead, salon] = await Promise.all([
      this.prisma.liEvent.findMany({
        where: { prospectId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      p.crmLeadId
        ? this.prisma.employeeCrmLead.findUnique({
            where: { id: p.crmLeadId },
            select: {
              id: true,
              status: true,
              employeeProfile: { select: { id: true, fullName: true } },
              onboardingApplication: {
                select: { reference: true, status: true },
              },
            },
          })
        : null,
      p.matchedSalonId
        ? this.prisma.salon.findUnique({
            where: { id: p.matchedSalonId },
            select: { id: true, name: true, publicId: true },
          })
        : null,
    ]);
    const needs = p.needs as LeadNeed[];
    const { duplicateA, duplicateB, ...rest } = p;
    return {
      ...rest,
      duplicates: [
        ...duplicateA.map((d) => ({ id: d.id, reason: d.reason, other: d.b })),
        ...duplicateB.map((d) => ({ id: d.id, reason: d.reason, other: d.a })),
      ],
      events,
      crmLead,
      salon,
      analysis: this.analysis(p),
      features: needs.map((n) => ({
        need: n,
        ...LEAD_NEEDS[n],
        pitch: undefined,
      })),
      pitch: leadPitch(p.name, needs, p.intentLevel as LeadIntentLevel),
    };
  }

  /** A plain summary built from the recorded facts, so it can never say more than the evidence does. */
  private analysis(p: {
    name: string;
    category: string;
    locality: string | null;
    city: string | null;
    branches: number | null;
    onlineBooking: boolean | null;
    existingSoftware: string | null;
    needs: string[];
    intentLevel: string;
    sources: string[];
    phone: string | null;
    ownerStatus: string;
    websiteCheckedAt: Date | null;
    website: string | null;
  }): string[] {
    const place = [p.locality, p.city].filter(Boolean).join(', ');
    return [
      `${LEAD_BUSINESS_CATEGORIES[p.category as LeadBusinessCategory] ?? 'Business'}${place ? ` in ${place}` : ''}, found in ${p.sources.map((s) => LEAD_SOURCES[s as keyof typeof LEAD_SOURCES]?.label ?? s).join(', ')}.`,
      p.branches && p.branches > 1
        ? `Seems to have ${p.branches} branches.`
        : null,
      p.existingSoftware
        ? `Its website uses ${p.existingSoftware}.`
        : p.websiteCheckedAt
          ? p.onlineBooking
            ? 'Its website offers online booking.'
            : 'No online booking was found on its website.'
          : p.website
            ? 'Its website has not been read yet.'
            : 'No website is listed. Many good salons have none.',
      p.needs.length
        ? `Needs seen: ${p.needs.map((n) => LEAD_NEEDS[n as LeadNeed].problem.toLowerCase()).join(', ')}.`
        : 'No business need is known yet.',
      `Intent: ${LEAD_INTENT_LEVELS[p.intentLevel as LeadIntentLevel]}.`,
      p.phone && ['GENERAL_CONTACT', 'UNKNOWN'].includes(p.ownerStatus)
        ? 'The phone number may belong to an employee: ask for the owner.'
        : null,
    ].filter((x): x is string => !!x);
  }

  async update(id: string, input: LeadUpdateInput, actorUserId: string) {
    const p = await this.prisma.liProspect.findUnique({
      where: { id },
      select: { lockedFields: true, status: true },
    });
    if (!p || p.status === 'MERGED') throw missing();
    const data: Prisma.LiProspectUncheckedUpdateInput = {};
    const set = data as Record<string, unknown>;
    for (const [k, v] of Object.entries(input))
      if (v !== undefined) set[k] = v === '' ? null : v;
    if (input.phone) {
      const phone = leadPhone(input.phone);
      if (!phone) throw liFail('PHONE', 'Enter a valid Indian phone number.');
      data.phone = phone;
    }
    if (
      input.ownerStatus &&
      input.ownerStatus !== 'VERIFIED_OWNER' &&
      input.ownerProof === undefined
    )
      data.ownerProof = null;
    const changed = Object.keys(input).filter((k) => k !== 'notes');
    data.lockedFields = [...new Set([...p.lockedFields, ...changed])];
    await this.prisma.liProspect.update({ where: { id }, data });
    await this.config.event(
      'EDITED',
      `Changed ${Object.keys(input).join(', ')}`,
      { prospectId: id, actorUserId, data: { fields: Object.keys(input) } },
    );
    await this.rescore([id]);
    return this.detail(id);
  }

  async bulk(a: CrmActor, input: LeadBulkInput) {
    if (input.action === 'assign')
      return this.assign(a, input.ids, input.employeeId);
    const from =
      input.action === 'reopen'
        ? ['REJECTED']
        : input.action === 'review'
          ? ['NEW']
          : ['NEW', 'REVIEWED'];
    const to =
      input.action === 'reopen'
        ? 'NEW'
        : input.action === 'review'
          ? 'REVIEWED'
          : 'REJECTED';
    const rows = await this.prisma.liProspect.findMany({
      where: { id: { in: input.ids }, status: { in: from } },
      select: { id: true },
    });
    const ids = rows.map((r) => r.id);
    await this.prisma.$transaction([
      this.prisma.liProspect.updateMany({
        where: { id: { in: ids }, status: { in: from } },
        data: {
          status: to,
          rejectReason: input.action === 'reject' ? input.reason : null,
        },
      }),
      this.prisma.liEvent.createMany({
        data: ids.map((prospectId) => ({
          prospectId,
          actorUserId: a.userId,
          type: to,
          summary:
            input.action === 'reject'
              ? 'Rejected'
              : input.action === 'review'
                ? 'Marked as reviewed'
                : 'Opened again',
          data:
            input.action === 'reject' ? { reason: input.reason } : undefined,
        })),
      }),
    ]);
    return {
      done: ids.length,
      skipped: input.ids.length - ids.length,
      problems: [] as string[],
    };
  }

  /** Gives leads to a salesperson: creates the CRM lead (or links the one that already exists). */
  private async assign(a: CrmActor, ids: string[], employeeId: string) {
    const rows = await this.prisma.liProspect.findMany({
      where: { id: { in: ids }, status: { in: ['NEW', 'REVIEWED', 'IN_CRM'] } },
      include: {
        evidence: { take: 1, orderBy: { collectedAt: 'desc' } },
        signals: {
          where: { status: 'OPEN' },
          take: 1,
          orderBy: { strength: 'desc' },
        },
      },
    });
    const problems: string[] = [];
    const already = rows.filter((r) => r.crmLeadId);
    let done = 0;
    if (already.length) {
      const r = await this.crmLeads.assign(
        a,
        already.map((p) => p.crmLeadId!),
        employeeId,
        null,
      );
      done += r.assigned;
      for (const s of r.skipped)
        problems.push(
          `${already.find((p) => p.crmLeadId === s.id)?.name ?? 'Lead'}: ${s.reason}`,
        );
    }
    for (const p of rows.filter((r) => !r.crmLeadId)) {
      const level = p.intentLevel as LeadIntentLevel;
      const inbound = p.sources.some((s) =>
        ['ENQUIRY', 'META_LEAD_ADS', 'GOOGLE_LEAD_FORM'].includes(s),
      );
      let crmLeadId: string | null = null;
      try {
        const lead = await this.crmLeads.create(a, {
          shopName: p.name.slice(0, 160),
          businessType:
            (
              {
                UNISEX_SALON: 'SALON',
                BEAUTY_SALON: 'BEAUTY_PARLOUR',
                BARBER: 'BARBER',
                SPA: 'SPA',
                NAIL_SALON: 'NAIL_STUDIO',
              } as const
            )[p.category as 'SPA'] ?? 'OTHER',
          ownerName: p.ownerName,
          phone: p.phone,
          alternatePhone: p.otherPhones[0] ?? null,
          email: p.email,
          addressLine: p.addressLine?.slice(0, 300) ?? null,
          locality: p.locality,
          city: p.city,
          state: p.state,
          postalCode: p.postalCode,
          mapsUrl:
            p.lat != null
              ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`
              : null,
          latitude: p.lat,
          longitude: p.lng,
          existingSoftware: p.existingSoftware,
          source: inbound
            ? 'INBOUND'
            : p.signals.length
              ? 'SOCIAL_MEDIA'
              : 'OTHER',
          priority:
            p.score >= 80 ? 'URGENT' : p.score >= 60 ? 'HIGH' : 'NORMAL',
          notes: [
            `From Lead Intelligence. Score ${p.score}, data confidence ${p.dataConfidence}%.`,
            leadPitch(p.name, p.needs as LeadNeed[], level),
            ['GENERAL_CONTACT', 'UNKNOWN'].includes(p.ownerStatus)
              ? 'The owner is not confirmed: ask for the owner.'
              : null,
            p.signals[0]?.url ? `Public post: ${p.signals[0].url}` : null,
          ]
            .filter(Boolean)
            .join('\n')
            .slice(0, 2000),
          assignToEmployeeId: employeeId,
        });
        crmLeadId = lead.id;
      } catch (e) {
        if (!(e instanceof AppException) || e.code !== 'CRM_DUPLICATE_LEAD')
          throw e;
        const existing = e.details?.leadId as string | undefined;
        const free =
          existing &&
          !(await this.prisma.liProspect.findUnique({
            where: { crmLeadId: existing },
            select: { id: true },
          }));
        problems.push(
          `${p.name}: ${e.message}${free ? ' It was linked, not created again.' : ''}`,
        );
        if (!free) continue;
        crmLeadId = existing;
      }
      await this.prisma.liProspect.update({
        where: { id: p.id },
        data: { status: 'IN_CRM', crmLeadId },
      });
      await this.config.event('ASSIGNED', 'Given to sales', {
        prospectId: p.id,
        actorUserId: a.userId,
        data: { employeeId, crmLeadId },
      });
      done += 1;
    }
    return { done, skipped: ids.length - rows.length, problems };
  }

  async feedback(
    id: string,
    outcome: LeadOutcome,
    note: string | null,
    actorUserId: string | null,
    origin: 'ADMIN' | 'CRM' = 'ADMIN',
  ) {
    const p = await this.prisma.liProspect.findUnique({
      where: { id },
      select: {
        score: true,
        scoreVersion: true,
        ownerStatus: true,
        status: true,
        lockedFields: true,
      },
    });
    if (!p || p.status === 'MERGED') throw missing();
    // Taken before anything changes, so the score is judged on what it said at the time.
    await this.prisma.liFeedback.create({
      data: {
        prospectId: id,
        outcome,
        note: note || null,
        origin,
        score: p.score,
        scoreVersion: p.scoreVersion,
        ownerStatus: p.ownerStatus,
        actorUserId,
      },
    });
    const data: Prisma.LiProspectUncheckedUpdateInput = {};
    if (outcome === 'CLOSED_BUSINESS')
      Object.assign(data, { operatingStatus: 'CLOSED' });
    if (
      ['CLOSED_BUSINESS', 'INVALID_BUSINESS', 'DUPLICATE'].includes(outcome) &&
      ['NEW', 'REVIEWED'].includes(p.status)
    )
      Object.assign(data, {
        status: 'REJECTED',
        rejectReason: `Sales: ${outcome.toLowerCase().replace(/_/g, ' ')}`,
      });
    if (outcome === 'NOT_SALON_OWNER' && p.ownerStatus !== 'VERIFIED_OWNER')
      Object.assign(data, {
        ownerStatus: 'GENERAL_CONTACT',
        lockedFields: [...new Set([...p.lockedFields, 'ownerStatus'])],
      });
    if (outcome === 'ONBOARDED') data.status = 'ONBOARDED';
    if (Object.keys(data).length)
      await this.prisma.liProspect.update({ where: { id }, data });
    await this.config.event(
      'FEEDBACK',
      `Sales feedback: ${outcome.toLowerCase().replace(/_/g, ' ')}`,
      { prospectId: id, actorUserId, data: { outcome, origin } },
    );
    await this.rescore([id]);
    return { ok: true };
  }

  /** Reads what happened in the CRM, so sales never has to report the same thing twice. */
  async syncCrm(): Promise<{ outcomes: number; onboarded: number }> {
    const rows = await this.prisma.liProspect.findMany({
      where: { status: 'IN_CRM' },
      select: {
        id: true,
        crmLeadId: true,
        feedback: {
          where: { origin: 'CRM' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { outcome: true },
        },
      },
    });
    const leads = new Map(
      (
        await this.prisma.employeeCrmLead.findMany({
          where: {
            id: {
              in: rows.map((r) => r.crmLeadId).filter((x): x is string => !!x),
            },
          },
          select: { id: true, status: true, onboardedSalonId: true },
        })
      ).map((l) => [l.id, l]),
    );
    let outcomes = 0;
    let onboarded = 0;
    for (const r of rows) {
      const lead = r.crmLeadId ? leads.get(r.crmLeadId) : null;
      if (r.crmLeadId && !lead) {
        await this.prisma.liProspect.update({
          where: { id: r.id },
          data: { crmLeadId: null, status: 'REVIEWED' },
        });
        continue;
      }
      const outcome = lead ? LEAD_OUTCOME_FROM_CRM[lead.status] : undefined;
      if (!outcome || r.feedback[0]?.outcome === outcome) continue;
      await this.feedback(r.id, outcome, null, null, 'CRM');
      outcomes += 1;
      if (outcome === 'ONBOARDED') {
        onboarded += 1;
        if (lead!.onboardedSalonId)
          await this.prisma.liProspect.update({
            where: { id: r.id },
            data: { matchedSalonId: lead!.onboardedSalonId },
          });
      }
    }
    return { outcomes, onboarded };
  }

  // ---------- Duplicates ----------

  async merge(keepId: string, removeId: string, actorUserId: string) {
    await this.prisma.$transaction(async (tx) => {
      // Lock both rows in one order, so two people merging the same pair cannot cross.
      await tx.$queryRaw`SELECT id FROM li_prospects WHERE id = ANY(${[keepId, removeId].sort()}::uuid[]) ORDER BY id FOR UPDATE`;
      const [keep, gone] = await Promise.all(
        [keepId, removeId].map((id) =>
          tx.liProspect.findUnique({
            where: { id },
            include: {
              evidence: { select: { id: true } },
              signals: { select: { id: true } },
              feedback: { select: { id: true } },
              inbound: { select: { id: true } },
            },
          }),
        ),
      );
      if (
        !keep ||
        !gone ||
        keep.status === 'MERGED' ||
        gone.status === 'MERGED'
      )
        throw missing();
      if (keep.crmLeadId && gone.crmLeadId)
        throw liFail(
          'BOTH_IN_CRM',
          'Both are already sales leads. Close one of them in the CRM first.',
          HttpStatus.CONFLICT,
        );
      const filled: Prisma.LiProspectUncheckedUpdateInput = {};
      const k = keep as unknown as Record<string, unknown>;
      const g = gone as unknown as Record<string, unknown>;
      for (const f of [
        'ownerName',
        'ownerDesignation',
        'phone',
        'email',
        'website',
        'domain',
        'addressLine',
        'locality',
        'city',
        'state',
        'postalCode',
        'lat',
        'lng',
        'branches',
        'existingSoftware',
        'onlineBooking',
        'websiteCheckedAt',
        'areaId',
      ])
        if (k[f] == null && g[f] != null && !keep.lockedFields.includes(f))
          (filled as Record<string, unknown>)[f] = g[f];
      const before = {
        otherPhones: keep.otherPhones,
        socials: keep.socials,
        sources: keep.sources,
        status: keep.status,
      };
      const extra = [
        ...new Set([
          ...keep.otherPhones,
          ...[gone.phone, ...gone.otherPhones].filter(
            (p): p is string => !!p && p !== keep.phone && p !== filled.phone,
          ),
        ]),
      ].slice(0, 5);
      const moved = {
        evidence: gone.evidence.map((x) => x.id),
        signals: gone.signals.map((x) => x.id),
        feedback: gone.feedback.map((x) => x.id),
        inbound: gone.inbound.map((x) => x.id),
      };
      await tx.liEvidence.updateMany({
        where: { prospectId: removeId },
        data: { prospectId: keepId },
      });
      await tx.liSignal.updateMany({
        where: { prospectId: removeId },
        data: { prospectId: keepId },
      });
      await tx.liFeedback.updateMany({
        where: { prospectId: removeId },
        data: { prospectId: keepId },
      });
      await tx.liInbound.updateMany({
        where: { prospectId: removeId },
        data: { prospectId: keepId },
      });
      await tx.liProspect.update({
        where: { id: removeId },
        data: { status: 'MERGED', mergedIntoId: keepId, crmLeadId: null },
      });
      await tx.liProspect.update({
        where: { id: keepId },
        data: {
          ...filled,
          otherPhones: extra,
          socials: [...new Set([...keep.socials, ...gone.socials])].slice(0, 6),
          sources: [...new Set([...keep.sources, ...gone.sources])],
          ...(gone.crmLeadId
            ? { crmLeadId: gone.crmLeadId, status: 'IN_CRM' }
            : {}),
        },
      });
      const [aId, bId] = [keepId, removeId].sort();
      await tx.liDuplicate.updateMany({
        where: { aId, bId },
        data: {
          status: 'MERGED',
          decidedByUserId: actorUserId,
          decidedAt: new Date(),
        },
      });
      // Counts and ids only: the merged row keeps its own facts, which is what makes undo possible.
      await this.config.event('MERGED', 'Merged a duplicate into this lead', {
        tx,
        prospectId: keepId,
        actorUserId,
        data: {
          removeId,
          moved,
          filled: Object.keys(filled),
          removedStatus: gone.status,
          movedCrm: gone.crmLeadId ?? null,
          keepStatus: before.status,
          before: {
            phones: before.otherPhones.length,
            socials: before.socials.length,
            sources: before.sources,
          },
        },
      });
    });
    await this.rescore([keepId]);
    return { ok: true };
  }

  async undoMerge(removeId: string, actorUserId: string) {
    const gone = await this.prisma.liProspect.findUnique({
      where: { id: removeId },
    });
    if (!gone?.mergedIntoId) throw missing('Merged lead');
    const keepId = gone.mergedIntoId;
    const ev = (
      await this.prisma.liEvent.findMany({
        where: { prospectId: keepId, type: 'MERGED' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      })
    ).find(
      (e) => (e.data as { removeId?: string } | null)?.removeId === removeId,
    );
    if (!ev)
      throw liFail(
        'NO_HISTORY',
        'This merge can no longer be undone.',
        HttpStatus.CONFLICT,
      );
    const d = ev.data as unknown as {
      moved: Record<'evidence' | 'signals' | 'feedback' | 'inbound', string[]>;
      filled: string[];
      removedStatus: string;
      movedCrm: string | null;
      keepStatus: string;
      before: { phones: number; socials: number; sources: string[] };
    };
    await this.prisma.$transaction(async (tx) => {
      const keep = await tx.liProspect.findUniqueOrThrow({
        where: { id: keepId },
      });
      const back = { data: { prospectId: removeId } };
      await tx.liEvidence.updateMany({
        where: { id: { in: d.moved.evidence }, prospectId: keepId },
        ...back,
      });
      await tx.liSignal.updateMany({
        where: { id: { in: d.moved.signals }, prospectId: keepId },
        ...back,
      });
      await tx.liFeedback.updateMany({
        where: { id: { in: d.moved.feedback }, prospectId: keepId },
        ...back,
      });
      await tx.liInbound.updateMany({
        where: { id: { in: d.moved.inbound }, prospectId: keepId },
        ...back,
      });
      const clear: Record<string, unknown> = {};
      // Only values the merge brought in are taken out, and only if nobody changed them since.
      for (const f of d.filled)
        if (
          JSON.stringify((keep as Record<string, unknown>)[f]) ===
            JSON.stringify((gone as Record<string, unknown>)[f]) &&
          !keep.lockedFields.includes(f)
        )
          clear[f] = null;
      await tx.liProspect.update({
        where: { id: keepId },
        data: {
          ...clear,
          otherPhones: keep.otherPhones.slice(0, d.before.phones),
          socials: keep.socials.slice(0, d.before.socials),
          sources: d.before.sources,
          ...(d.movedCrm && keep.crmLeadId === d.movedCrm
            ? { crmLeadId: null, status: d.keepStatus }
            : {}),
        },
      });
      await tx.liProspect.update({
        where: { id: removeId },
        data: {
          status: d.removedStatus,
          mergedIntoId: null,
          crmLeadId:
            d.movedCrm && keep.crmLeadId === d.movedCrm ? d.movedCrm : null,
        },
      });
      const [aId, bId] = [keepId, removeId].sort();
      await tx.liDuplicate.upsert({
        where: { aId_bId: { aId, bId } },
        create: {
          aId,
          bId,
          reason: 'Separated by a person',
          status: 'KEPT',
          decidedByUserId: actorUserId,
          decidedAt: new Date(),
        },
        update: {
          status: 'KEPT',
          decidedByUserId: actorUserId,
          decidedAt: new Date(),
        },
      });
      await this.config.event('UNMERGED', 'A merge was undone', {
        tx,
        prospectId: keepId,
        actorUserId,
        data: { removeId },
      });
    });
    await this.rescore([keepId, removeId]);
    return { ok: true };
  }

  async decideDuplicate(
    id: string,
    decision: 'MERGE' | 'KEEP_BOTH',
    actorUserId: string,
  ) {
    const d = await this.prisma.liDuplicate.findFirst({
      where: { id, status: 'OPEN' },
      include: {
        a: {
          select: {
            id: true,
            crmLeadId: true,
            dataConfidence: true,
            status: true,
          },
        },
        b: {
          select: {
            id: true,
            crmLeadId: true,
            dataConfidence: true,
            status: true,
          },
        },
      },
    });
    if (!d) throw missing('Question');
    if (decision === 'KEEP_BOTH') {
      await this.prisma.liDuplicate.update({
        where: { id },
        data: {
          status: 'KEPT',
          decidedByUserId: actorUserId,
          decidedAt: new Date(),
        },
      });
      return { ok: true };
    }
    // Keep the one sales already works on, else the better documented one.
    const rank = (x: typeof d.a) =>
      (x.crmLeadId ? 1000 : 0) +
      (x.status === 'EXISTING_SALON' ? 500 : 0) +
      x.dataConfidence;
    const [keep, gone] = rank(d.a) >= rank(d.b) ? [d.a, d.b] : [d.b, d.a];
    return this.merge(keep.id, gone.id, actorUserId);
  }

  // ---------- Forget me ----------

  /** Deletes a business and everything about it, and remembers only a keyed hash so it is not found again. */
  async erase(id: string, reason: string, actorUserId: string) {
    if (!canSuppress())
      throw liFail(
        'NO_HASH_KEY',
        'Set LEAD_INTEL_HASH_KEY on the server first, so the business is not found again.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const p = await this.prisma.liProspect.findUnique({
      where: { id },
      include: {
        evidence: { select: { source: true, externalId: true } },
        mergedFrom: { select: { id: true } },
      },
    });
    if (!p) throw missing();
    const ids = [id, ...p.mergedFrom.map((m) => m.id)];
    const phones = [p.phone, ...p.otherPhones].filter((x): x is string => !!x);
    const hashes = [
      ...phones.map((x) => ({
        kind: 'phone',
        keyHash: suppressionHash('phone', x),
      })),
      ...p.evidence.map((e) => ({
        kind: 'listing',
        keyHash: suppressionHash('listing', `${e.source}:${e.externalId}`),
      })),
    ];
    await this.prisma.$transaction([
      this.prisma.liSuppression.createMany({
        data: hashes.map((h) => ({ ...h, createdByUserId: actorUserId })),
        skipDuplicates: true,
      }),
      this.prisma.liSignal.deleteMany({ where: { prospectId: { in: ids } } }),
      this.prisma.liInbound.deleteMany({ where: { prospectId: { in: ids } } }),
      this.prisma.liProspect.deleteMany({ where: { id: { in: ids } } }),
      this.prisma.srIndiaSalon.deleteMany({ where: { phone: { in: phones } } }),
      this.prisma.liEvent.create({
        data: {
          type: 'ERASED',
          summary: 'A lead was erased on request',
          actorUserId,
          data: { reason },
        },
      }),
    ]);
    return { ok: true, crmLeadRemains: !!p.crmLeadId };
  }
}
