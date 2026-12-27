import { Injectable } from '@nestjs/common';
import { Prisma, type TipDestination } from '@prisma/client';
import {
  TipErrorCode,
  buildTipUpiUri,
  maskVpa,
  type AuthenticatedUser,
  type TipDestinationDecisionInput,
  type TipDestinationDto,
  type TipDestinationInput,
  type TipStaffAccountDto,
  type TipStaffSettingsInput,
} from '@barbercue/shared';
import { CryptoService } from '../auth/services/crypto.service';
import { PrismaService } from '../prisma/prisma.service';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { decodePaymentQr } from '../salon-setup/payment-qr-decoder';
import type { Tx } from '../pay/payables/payable';
import { TipAuditService } from './tip-audit.service';
import { TipNotifyService } from './tip-notify.service';
import { TipSettingsService } from './tip-settings.service';
import { tipConflict, tipError, tipNotFound, vpaFingerprint } from './tips-config';

export const toDestinationDto = (d: TipDestination): TipDestinationDto => ({
  id: d.id,
  version: d.version,
  status: d.status,
  holderName: d.holderName,
  vpaMasked: d.vpaMasked,
  providerLinked: !!d.providerAccountId,
  awaitingStaffConfirmation: !d.staffConfirmedAt,
  submittedBy: d.submittedBy as 'STAFF' | 'OWNER',
  reviewNote: d.reviewNote,
  createdAt: d.createdAt.toISOString(),
  activatedAt: d.activatedAt?.toISOString() ?? null,
});

/** Verified first, then the newest one still being checked. */
const WAITING = ['PENDING', 'VERIFICATION_REQUIRED'] as const;

/**
 * Where a person's tips go. The person enters or confirms the details, FastQue verifies them, and
 * only then are they used. The salon can propose details but never put them into use, and never
 * sees more than a masked UPI ID.
 */
@Injectable()
export class TipDestinationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: TipAuditService,
    private readonly notify: TipNotifyService,
    private readonly settings: TipSettingsService,
    private readonly salonAccess: SalonAccessService,
  ) {}

  /** The signed-in person's own staff row at this salon. Everything personal goes through here. */
  async ownStaff(userId: string, salonId: string) {
    const s = await this.prisma.salonStaff.findFirst({ where: { userId, salonId, accessRevokedAt: null }, include: { salon: { select: { name: true, timezone: true } }, tipProfile: true } });
    if (!s) throw tipNotFound('Staff profile');
    return s;
  }

  async account(userId: string, salonId: string): Promise<TipStaffAccountDto> {
    const s = await this.ownStaff(userId, salonId);
    const { active: salonEnabled } = await this.settings.salon(salonId);
    const rows = await this.prisma.tipDestination.findMany({ where: { staffId: s.id }, orderBy: { version: 'desc' }, take: 20 });
    const active = rows.find((r) => r.status === 'VERIFIED') ?? null;
    const waiting = rows.find((r) => WAITING.includes(r.status as 'PENDING') && r.version > (active?.version ?? 0)) ?? null;
    return {
      staffId: s.id,
      name: s.displayName,
      salonId,
      salonName: s.salon.name,
      enabled: s.tipProfile?.enabled ?? false,
      showPhoto: s.tipProfile?.showPhoto ?? true,
      salonEnabled,
      active: active && toDestinationDto(active),
      waiting: waiting && toDestinationDto(waiting),
      history: rows.map(toDestinationDto),
    };
  }

  async setOwnSettings(userId: string, salonId: string, input: TipStaffSettingsInput): Promise<TipStaffAccountDto> {
    const s = await this.ownStaff(userId, salonId);
    await this.prisma.$transaction(async (tx) => {
      const consent = input.enabled && !s.tipProfile?.consentAt ? { consentAt: new Date() } : {};
      await tx.tipStaffProfile.upsert({ where: { staffId: s.id }, update: { ...input, ...consent }, create: { staffId: s.id, ...input, ...consent } });
      await this.audit.log(tx, { actorUserId: userId, action: input.enabled ? 'STAFF_TIPS_ON' : 'STAFF_TIPS_OFF', salonId, staffId: s.id });
    });
    return this.account(userId, salonId);
  }

  // ---------------------------------------------------------------- entering details

  async submitOwn(userId: string, salonId: string, input: TipDestinationInput): Promise<TipStaffAccountDto> {
    const s = await this.ownStaff(userId, salonId);
    await this.create(s.id, salonId, userId, 'STAFF', input);
    return this.account(userId, salonId);
  }

  /** The salon types in the details for someone; they wait until that person confirms them. */
  async propose(actor: AuthenticatedUser, salonId: string, staffId: string, input: TipDestinationInput): Promise<TipDestinationDto> {
    await this.salonAccess.assertOwnerOrAdminAccess(actor.id, salonId);
    const s = await this.prisma.salonStaff.findFirst({ where: { id: staffId, salonId }, select: { id: true, userId: true } });
    if (!s) throw tipNotFound('Staff member');
    return toDestinationDto(await this.create(s.id, salonId, actor.id, s.userId === actor.id ? 'STAFF' : 'OWNER', input));
  }

  async confirmProposal(userId: string, salonId: string, id: string, accept: boolean): Promise<TipStaffAccountDto> {
    const s = await this.ownStaff(userId, salonId);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.tipDestination.updateMany({
        where: { id, staffId: s.id, status: 'PENDING', staffConfirmedAt: null },
        data: accept ? { staffConfirmedAt: new Date() } : { status: 'REJECTED', reviewNote: 'Refused by the staff member.', reviewedById: userId, reviewedAt: new Date() },
      });
      if (!n.count) throw tipNotFound('Payment details');
      await this.audit.log(tx, { actorUserId: userId, action: accept ? 'DESTINATION_CONFIRMED_BY_STAFF' : 'DESTINATION_REFUSED_BY_STAFF', salonId, staffId: s.id, entityId: id });
    });
    return this.account(userId, salonId);
  }

  /** Reads a UPI QR picture. The picture is not kept. */
  async readQr(file: { buffer: Buffer } | undefined): Promise<TipDestinationInput> {
    const found = file ? await decodePaymentQr(file.buffer) : null;
    if (!found?.upiVpa || !found.upiPayeeName)
      throw tipError(TipErrorCode.QR_UNREADABLE, 'No UPI details could be read from this picture. Use a clear picture of your personal UPI QR, or type the UPI ID.');
    return { vpa: found.upiVpa, holderName: found.upiPayeeName };
  }

  private async create(staffId: string, salonId: string, actorId: string, by: 'STAFF' | 'OWNER', input: TipDestinationInput): Promise<TipDestination> {
    const vpa = input.vpa.trim();
    const hash = vpaFingerprint(vpa);
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM salon_staff WHERE id = ${staffId} FOR UPDATE`;
      const rows = await tx.tipDestination.findMany({ where: { staffId }, orderBy: { version: 'desc' } });
      const active = rows.find((r) => r.status === 'VERIFIED');
      if (active && active.vpaHash === hash && active.holderName === input.holderName) throw tipConflict('These are the details already in use.');
      // A salon can never push aside what the person entered themself.
      const own = rows.find((r) => r.status === 'PENDING' && r.staffConfirmedAt);
      if (by === 'OWNER' && own) throw tipConflict('This staff member has entered their own details, which are being checked.');
      await tx.tipDestination.updateMany({ where: { staffId, status: 'PENDING' }, data: { status: 'DISABLED', reviewNote: 'Replaced by newer details.' } });
      const row = await tx.tipDestination.create({
        data: {
          staffId,
          version: (rows[0]?.version ?? 0) + 1,
          holderName: input.holderName,
          vpaEncrypted: this.crypto.encrypt(vpa),
          vpaMasked: maskVpa(vpa).slice(0, 120),
          vpaHash: hash,
          submittedById: actorId,
          submittedBy: by,
          staffConfirmedAt: by === 'STAFF' ? new Date() : null,
        },
      });
      await this.audit.log(tx, { actorUserId: actorId, action: 'DESTINATION_SUBMITTED', salonId, staffId, entityId: row.id, metadata: { version: row.version, by, vpa: row.vpaMasked } });
      const others = await tx.tipDestination.findMany({ where: { vpaHash: hash, staffId: { not: staffId }, status: { in: ['PENDING', 'VERIFIED'] } }, select: { staff: { select: { userId: true } } } });
      const self = await tx.salonStaff.findUniqueOrThrow({ where: { id: staffId }, select: { userId: true } });
      // One person working at two salons may use one account; two people may not go unnoticed.
      if (others.some((o) => o.staff.userId !== self.userId))
        await this.audit.alert(tx, { key: `shared-vpa:${row.id}`, kind: 'SHARED_ACCOUNT', salonId, staffId, detail: 'These payment details are also used by another person.' });
      return row;
    });
    await this.notify.account(staffId, `submitted:${created.id}`, by === 'OWNER' ? `The salon entered payment details for your tips (${created.vpaMasked}). Please check them. They are not used until you confirm.` : `New payment details for your tips (${created.vpaMasked}) are being checked. If this was not you, contact FastQue support now.`);
    return created;
  }

  // ---------------------------------------------------------------- FastQue's check

  async decide(actorId: string, id: string, input: TipDestinationDecisionInput): Promise<TipDestinationDto> {
    const row = await this.prisma.$transaction(async (tx) => {
      const first = await tx.tipDestination.findUnique({ where: { id }, include: { staff: { select: { salonId: true, userId: true } } } });
      if (!first) throw tipNotFound('Payment details');
      await tx.$queryRaw`SELECT id FROM salon_staff WHERE id = ${first.staffId} FOR UPDATE`;
      const d = await tx.tipDestination.findUniqueOrThrow({ where: { id } });
      if (first.staff.userId === actorId) throw tipError(TipErrorCode.SELF_APPROVAL, 'Someone else must check your own payment details.', 403);
      const now = new Date();
      const review = { reviewedById: actorId, reviewedAt: now, reviewNote: input.note ?? null };
      let data: Prisma.TipDestinationUpdateInput;
      switch (input.action) {
        case 'VERIFY':
          if (!WAITING.includes(d.status as 'PENDING')) throw tipConflict('These details are not waiting for a check.');
          if (!d.staffConfirmedAt) throw tipConflict('The staff member has not confirmed these details yet.');
          if (d.providerAccountId && input.providerAccountId && input.providerAccountId !== d.providerAccountId) throw tipConflict('A different provider account needs new payment details.');
          await tx.tipDestination.updateMany({ where: { staffId: d.staffId, status: 'VERIFIED' }, data: { status: 'DISABLED', reviewNote: 'Replaced by newer details.' } });
          data = { ...review, status: 'VERIFIED', activatedAt: d.activatedAt ?? now, providerAccountId: input.providerAccountId ?? d.providerAccountId };
          break;
        case 'REJECT':
          if (!WAITING.includes(d.status as 'PENDING')) throw tipConflict('These details are not waiting for a check.');
          data = { ...review, status: 'REJECTED' };
          break;
        case 'REQUIRE_VERIFICATION':
          if (d.status !== 'VERIFIED') throw tipConflict('Only details in use can be sent back for a check.');
          data = { ...review, status: 'VERIFICATION_REQUIRED' };
          break;
        default:
          if (d.status === 'REJECTED' || d.status === 'DISABLED') throw tipConflict('These details are already out of use.');
          data = { ...review, status: 'DISABLED' };
      }
      const saved = await tx.tipDestination.update({ where: { id }, data });
      await this.audit.log(tx, { actorUserId: actorId, action: `DESTINATION_${input.action}`, salonId: first.staff.salonId, staffId: d.staffId, entityId: id, metadata: { version: d.version, note: input.note ?? null, providerAccountId: saved.providerAccountId } });
      return saved;
    });
    const text: Record<TipDestinationDecisionInput['action'], string> = {
      VERIFY: `Your payment details (${row.vpaMasked}) are verified and now receive your tips.`,
      REJECT: `Your payment details (${row.vpaMasked}) were not accepted: ${input.note ?? ''}`,
      REQUIRE_VERIFICATION: `Your payment details (${row.vpaMasked}) must be checked again before you can receive tips: ${input.note ?? ''}`,
      DISABLE: `Your payment details (${row.vpaMasked}) were switched off: ${input.note ?? ''}`,
    };
    await this.notify.account(row.staffId, `${input.action}:${row.id}:${row.updatedAt.getTime()}`, text[input.action]);
    return toDestinationDto(row);
  }

  // ---------------------------------------------------------------- use

  verifiedOf(staffIds: string[], db: Tx | PrismaService = this.prisma) {
    return db.tipDestination.findMany({ where: { staffId: { in: staffIds }, status: 'VERIFIED' } });
  }

  /** The address a customer's UPI app needs for one exact direct tip, or the person's own QR. */
  upiUri(d: TipDestination, amountPaise?: number, reference?: string): string {
    return buildTipUpiUri({ vpa: this.crypto.decrypt(d.vpaEncrypted), name: d.holderName, amountPaise, reference: reference?.replace(/[^A-Za-z0-9]/g, '') });
  }

  /** The person's own QR content, only for themself and only from verified details. */
  async ownQr(userId: string, salonId: string): Promise<{ upiUri: string; holderName: string; vpaMasked: string }> {
    const s = await this.ownStaff(userId, salonId);
    const [d] = await this.verifiedOf([s.id]);
    if (!d) throw tipConflict('Your payment details are not verified yet.', TipErrorCode.STAFF_NOT_READY);
    return { upiUri: this.upiUri(d), holderName: d.holderName, vpaMasked: d.vpaMasked };
  }
}
