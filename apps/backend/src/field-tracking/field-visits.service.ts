import { createHash, randomUUID } from 'crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { FieldVisitCapture } from '@prisma/client';
import sharp from 'sharp';
import {
  CrmLeadStatus,
  CrmVisitOutcome,
  FieldErrorCode,
  SalonStatus,
  fieldNameMatch,
  fieldNameTokens,
  fieldTrackingAllowedAt,
  fieldWorkWindow,
  type FieldVisitMeta,
  type FieldVisitResultDto,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { logLeadActivity } from '../crm/crm-events';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import {
  MAX_LATE_MS,
  boxAround,
  clockOffset,
  flagClock,
  raiseFlag,
} from './field-common';
import { FieldLiveService } from './field-live.service';
import { FieldOcrService } from './field-ocr.service';
import {
  SIMILAR_HASH_BITS,
  differenceHash,
  hashDistance,
  isUsable,
  metersBetween,
  speedKmhBetween,
  stayAround,
  type LatLng,
  type TrackPoint,
} from './field-rules';
import { FieldSettingsService } from './field-settings.service';

const HOUR = 3_600_000;
export const UNREGISTERED_SHOP = 'Unregistered storefront';
/** Enough of the board can be read to say it is, or is not, this salon. */
const NAME_YES = 0.75;
const NAME_NO = 0.35;

const cell = (p: LatLng) =>
  `${Math.floor(p.lat * 20)}:${Math.floor(p.lng * 20)}`;

/** Storefront photo visits: storage, automatic salon match, checks and time spent. */
@Injectable()
export class FieldVisitsService {
  private readonly log = new Logger(FieldVisitsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PrivateObjectStorageService,
    private readonly settings: FieldSettingsService,
    private readonly live: FieldLiveService,
    private readonly ocr: FieldOcrService,
  ) {}

  /** Registered salons around a point, nearest first. */
  private async salonsNear(at: LatLng, metres: number) {
    const rows = await this.prisma.salon.findMany({
      where: {
        ...boxAround(at.lat, at.lng, metres),
        status: { not: SalonStatus.SUSPENDED },
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        lat: true,
        lng: true,
        city: { select: { name: true } },
      },
      take: 500,
    });
    return rows
      .map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city.name,
        metres: metersBetween(at, { lat: r.lat!, lng: r.lng! }),
      }))
      .filter((r) => r.metres <= metres)
      .sort((a, b) => a.metres - b.metres);
  }

  /** City of a position: that of the nearest salon, else the nearest city centre FastQue knows. */
  async cityOf(at: LatLng): Promise<string | null> {
    const [salon] = await this.salonsNear(at, 15_000);
    if (salon) return salon.city;
    const box = boxAround(at.lat, at.lng, 40_000);
    const cities = await this.prisma.city.findMany({
      where: { latitude: box.lat, longitude: box.lng },
      select: { name: true, latitude: true, longitude: true },
      take: 500,
    });
    const nearest = cities
      .map((c) => ({
        name: c.name,
        d: metersBetween(at, { lat: c.latitude!, lng: c.longitude! }),
      }))
      .sort((a, b) => a.d - b.d)[0];
    return nearest && nearest.d <= 40_000 ? nearest.name : null;
  }

  /** The city, only when the phone moved to another ~5 km square (undefined = unchanged). */
  async cityChange(
    session: {
      city: string | null;
      lastLat: number | null;
      lastLng: number | null;
    },
    to: LatLng | undefined,
  ): Promise<string | null | undefined> {
    if (!to) return undefined;
    if (
      session.lastLat !== null &&
      session.lastLng !== null &&
      cell({ lat: session.lastLat, lng: session.lastLng }) === cell(to)
    )
      return undefined;
    return this.cityOf(to);
  }

  private bad(message: string): AppException {
    return new AppException(
      FieldErrorCode.BAD_PHOTO,
      message,
      HttpStatus.BAD_REQUEST,
    );
  }

  async capture(
    employee: { id: string; userId: string; hours: unknown },
    meta: FieldVisitMeta,
    photo: Buffer | undefined,
    now = new Date(),
  ): Promise<FieldVisitResultDto> {
    if (!photo?.length)
      throw this.bad('Take a photo of the salon front first.');
    const before = await this.prisma.fieldVisitCapture.findUnique({
      where: { captureId: meta.captureId },
      include: { visit: true },
    });
    if (before) {
      if (before.employeeProfileId !== employee.id)
        throw this.bad('This photo was already sent.');
      return this.result(before, before.visit.shopName, before.visit.leadId);
    }
    const clock = clockOffset(now, meta.sentAt);
    const capturedAt = new Date(new Date(meta.capturedAt).getTime() + clock.ms);
    if (
      capturedAt.getTime() > now.getTime() + 60_000 ||
      now.getTime() - capturedAt.getTime() > MAX_LATE_MS
    )
      throw this.bad('This photo is too old to be used for a visit.');
    // A visit carries the employee's position, so the night is off limits for it too.
    if (!fieldTrackingAllowedAt(capturedAt))
      throw this.bad(
        'Visits can only be recorded between 7:00 AM and 9:00 PM.',
      );

    // Decoding proves it is a real JPEG; re-encoding drops everything hidden in the file.
    let picture: Buffer;
    let hash: string;
    try {
      const info = await sharp(photo, {
        limitInputPixels: 80_000_000,
      }).metadata();
      if (info.format !== 'jpeg') throw new Error('not a jpeg');
      picture = await sharp(photo, { limitInputPixels: 80_000_000 })
        .rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
      hash = differenceHash(
        await sharp(picture)
          .greyscale()
          .resize(9, 8, { fit: 'fill' })
          .raw()
          .toBuffer(),
      );
    } catch {
      throw this.bad('This photo could not be read. Take it again.');
    }

    const s = await this.settings.get();
    const [nearest] = await this.salonsNear(meta, 1_000);
    const salon =
      nearest && nearest.metres <= s.geofenceMeters ? nearest : null;
    const lead = await this.leadFor(
      employee.id,
      salon?.id ?? null,
      meta,
      s.geofenceMeters,
    );
    const shopName = salon?.name ?? lead?.shopName ?? UNREGISTERED_SHOP;
    const city = salon?.city ?? lead?.city ?? (await this.cityOf(meta));
    const key = `field-visits/${employee.id}/${randomUUID()}.jpg`;
    await this.storage.put(key, picture, 'image/jpeg');
    let row: FieldVisitCapture;
    try {
      row = await this.prisma.$transaction(async (tx) => {
        const visit = await tx.employeeCrmVisit.create({
          data: {
            employeeProfileId: employee.id,
            leadId: lead?.id ?? null,
            shopName: shopName.slice(0, 200),
            visitedAt: capturedAt,
            // A photo proves presence, not what was discussed.
            outcome: CrmVisitOutcome.OTHER,
            notes: 'Storefront photo visit',
          },
        });
        if (lead)
          await logLeadActivity(
            tx,
            lead.id,
            employee.userId,
            'FIELD_VISIT_PHOTO',
            'Visited the salon (storefront photo with location)',
            { visitId: visit.id },
          );
        return tx.fieldVisitCapture.create({
          data: {
            visitId: visit.id,
            employeeProfileId: employee.id,
            captureId: meta.captureId,
            salonId: salon?.id ?? null,
            city,
            lat: meta.lat,
            lng: meta.lng,
            accuracy: meta.accuracy,
            mocked: meta.mocked,
            capturedAt,
            receivedAt: now,
            distanceMeters: nearest?.metres ?? null,
            geofenceMeters: s.geofenceMeters,
            withinGeofence: !!salon,
            photoKey: key,
            photoSha256: createHash('sha256').update(photo).digest('hex'),
            photoHash: hash,
            ocrStatus: this.ocr.enabled ? 'PENDING' : 'OFF',
          },
        });
      });
    } catch (error) {
      await this.storage.delete(key).catch(() => undefined);
      // The same capture sent twice at the same moment: answer with the one that won.
      const winner = await this.prisma.fieldVisitCapture.findUnique({
        where: { captureId: meta.captureId },
        include: { visit: true },
      });
      if (winner?.employeeProfileId === employee.id)
        return this.result(winner, winner.visit.shopName, winner.visit.leadId);
      throw error;
    }

    // The visit is saved. A failing check must not make the phone believe it was lost.
    try {
      if (clock.suspicious)
        await flagClock(this.prisma, employee.id, now, clock.ms);
      if (
        !fieldWorkWindow(capturedAt, this.settings.hoursFor(s, employee.hours))
          .within
      )
        await this.flag(
          row,
          'OUTSIDE_HOURS_VISIT',
          'LOW',
          'The photo was taken outside working hours.',
        );
      await this.check(row, shopName);
      await this.refreshStays(employee.id, capturedAt, capturedAt);
    } catch (error) {
      this.log.warn(
        `Visit checks failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.live.changed();
    if (this.ocr.enabled) void this.readName(row.visitId);
    return this.result(row, shopName, lead?.id ?? null);
  }

  private result(
    row: FieldVisitCapture,
    shopName: string,
    leadId: string | null,
  ): FieldVisitResultDto {
    return {
      visitId: row.visitId,
      shopName,
      matched: row.salonId ? 'SALON' : leadId ? 'LEAD' : 'NONE',
      distanceMeters:
        row.distanceMeters === null ? null : Math.round(row.distanceMeters),
      capturedAt: row.capturedAt.toISOString(),
    };
  }

  /** The employee's own CRM lead for this place: the lead that became this salon, else the closest one on the map. */
  private async leadFor(
    employeeProfileId: string,
    salonId: string | null,
    at: LatLng,
    metres: number,
  ) {
    const select = {
      id: true,
      shopName: true,
      city: true,
      latitude: true,
      longitude: true,
    };
    if (salonId)
      return this.prisma.employeeCrmLead.findFirst({
        where: { employeeProfileId, onboardedSalonId: salonId },
        select,
      });
    const box = boxAround(at.lat, at.lng, metres);
    const rows = await this.prisma.employeeCrmLead.findMany({
      where: {
        employeeProfileId,
        latitude: box.lat,
        longitude: box.lng,
        status: { not: CrmLeadStatus.LOST },
      },
      select,
      take: 100,
    });
    return (
      rows
        .map((r) => ({
          ...r,
          d: metersBetween(at, { lat: r.latitude!, lng: r.longitude! }),
        }))
        .filter((r) => r.d <= metres)
        .sort((a, b) => a.d - b.d)[0] ?? null
    );
  }

  private flag(
    row: FieldVisitCapture,
    type: Parameters<typeof raiseFlag>[1]['type'],
    severity: 'LOW' | 'MEDIUM' | 'HIGH',
    detail: string,
  ): Promise<void> {
    return raiseFlag(this.prisma, {
      employeeProfileId: row.employeeProfileId,
      visitId: row.visitId,
      type,
      severity,
      occurredAt: row.capturedAt,
      detail,
      key: row.visitId,
    });
  }

  /** Checks that need only this visit, its photo and earlier visits. */
  private async check(row: FieldVisitCapture, shopName: string): Promise<void> {
    const s = await this.settings.get();
    if (row.mocked)
      await this.flag(
        row,
        'MOCK_LOCATION',
        'HIGH',
        'The phone reported that the visit location was supplied by another app (mock location).',
      );
    if (row.accuracy > s.maxAccuracyMeters)
      await this.flag(
        row,
        'LOW_ACCURACY_VISIT',
        'LOW',
        `The location at the visit is only accurate to ${Math.round(row.accuracy)} m, so the salon match is uncertain.`,
      );

    const others = await this.prisma.fieldVisitCapture.findMany({
      where: {
        visitId: { not: row.visitId },
        capturedAt: {
          gte: new Date(row.capturedAt.getTime() - 180 * 24 * HOUR),
        },
      },
      select: {
        photoSha256: true,
        photoHash: true,
        capturedAt: true,
        visit: {
          select: {
            shopName: true,
            employeeProfile: { select: { fullName: true } },
          },
        },
      },
      orderBy: { capturedAt: 'desc' },
      take: 20_000,
    });
    const day = (d: Date) =>
      d.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    const describe = (o: (typeof others)[number]) =>
      `the visit to ${o.visit.shopName} by ${o.visit.employeeProfile.fullName} on ${day(o.capturedAt)}`;
    const same = others.find((o) => o.photoSha256 === row.photoSha256);
    const similar = same
      ? undefined
      : others.find(
          (o) => hashDistance(o.photoHash, row.photoHash) <= SIMILAR_HASH_BITS,
        );
    if (same)
      await this.flag(
        row,
        'DUPLICATE_PHOTO',
        'HIGH',
        `This is the same photo file as ${describe(same)}.`,
      );
    else if (similar)
      await this.flag(
        row,
        'SIMILAR_PHOTO',
        'MEDIUM',
        `This photo looks almost the same as ${describe(similar)}. Compare them side by side.`,
      );

    // Both neighbours in time: visits made offline can arrive in any order.
    const mine = {
      employeeProfileId: row.employeeProfileId,
      visitId: { not: row.visitId },
    };
    const [prev, next] = await Promise.all([
      this.prisma.fieldVisitCapture.findFirst({
        where: { ...mine, capturedAt: { lte: row.capturedAt } },
        orderBy: { capturedAt: 'desc' },
      }),
      this.prisma.fieldVisitCapture.findFirst({
        where: { ...mine, capturedAt: { gt: row.capturedAt } },
        orderBy: { capturedAt: 'asc' },
      }),
    ]);
    const track = (c: FieldVisitCapture): TrackPoint => ({
      at: c.capturedAt,
      lat: c.lat,
      lng: c.lng,
      accuracy: c.accuracy,
      mocked: false,
    });
    for (const other of [prev, next]) {
      if (!other) continue;
      const metres = metersBetween(other, row);
      const seconds =
        Math.abs(other.capturedAt.getTime() - row.capturedAt.getTime()) / 1000;
      const kmh = speedKmhBetween(track(other), track(row));
      if (
        (metres > 1000 && kmh > s.maxSpeedKmh) ||
        (metres > 200 + row.accuracy + other.accuracy && seconds < 120)
      )
        await this.flag(
          row,
          'RAPID_VISITS',
          'MEDIUM',
          `Another visit ${metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`} away was recorded ${seconds < 120 ? `${Math.round(seconds)} seconds` : `${Math.round(seconds / 60)} minutes`} apart.`,
        );
    }
    const recent = await this.prisma.fieldVisitCapture.findMany({
      where: {
        ...mine,
        capturedAt: {
          gte: new Date(row.capturedAt.getTime() - s.repeatVisitHours * HOUR),
          lte: row.capturedAt,
        },
      },
    });
    const again = recent.filter((r) =>
      row.salonId && r.salonId
        ? r.salonId === row.salonId
        : metersBetween(r, row) <= 40,
    );
    if (again.length)
      await this.flag(
        row,
        'REPEATED_VISIT',
        again.length >= 2 ? 'MEDIUM' : 'LOW',
        `${shopName === UNREGISTERED_SHOP ? 'This place' : shopName} was already visited ${again.length === 1 ? 'once' : `${again.length} times`} in the previous ${s.repeatVisitHours} hours.`,
      );
  }

  /**
   * Works out how long the employee stayed at each visit and whether the route agrees with it. Runs
   * again whenever points arrive, because the phone may send them after the photo.
   */
  async refreshStays(
    employeeProfileId: string,
    from: Date,
    to: Date,
  ): Promise<void> {
    const visits = await this.prisma.fieldVisitCapture.findMany({
      where: {
        employeeProfileId,
        capturedAt: {
          gte: new Date(from.getTime() - 3 * HOUR),
          lte: new Date(to.getTime() + 3 * HOUR),
        },
      },
      orderBy: { capturedAt: 'asc' },
    });
    if (!visits.length) return;
    const s = await this.settings.get();
    const points = (
      await this.prisma.fieldLocationPoint.findMany({
        where: {
          session: { employeeProfileId },
          recordedAt: {
            gte: new Date(visits[0].capturedAt.getTime() - 3 * HOUR),
            lte: new Date(
              visits[visits.length - 1].capturedAt.getTime() + 3 * HOUR,
            ),
          },
        },
        orderBy: { recordedAt: 'asc' },
        select: {
          recordedAt: true,
          lat: true,
          lng: true,
          accuracy: true,
          status: true,
        },
      })
    )
      .map((p): TrackPoint => ({
        at: p.recordedAt,
        lat: p.lat,
        lng: p.lng,
        accuracy: p.accuracy,
        mocked: p.status === 'MOCKED',
      }))
      .filter((p) => isUsable(p, s.maxAccuracyMeters));
    for (const v of visits) {
      const stay = stayAround(
        { lat: v.lat, lng: v.lng, at: v.capturedAt },
        points,
        Math.max(75, v.geofenceMeters),
        s.interruptionMinutes * 60_000,
      );
      if (
        stay &&
        (stay.arrivedAt.getTime() !== v.arrivedAt?.getTime() ||
          stay.departedAt.getTime() !== v.departedAt?.getTime())
      )
        await this.prisma.fieldVisitCapture.update({
          where: { visitId: v.visitId },
          data: stay,
        });
      const gap = (p: TrackPoint) =>
        Math.abs(p.at.getTime() - v.capturedAt.getTime());
      const nearest = points.reduce<TrackPoint | null>(
        (best, p) => (!best || gap(p) < gap(best) ? p : best),
        null,
      );
      if (nearest && gap(nearest) <= 90_000) {
        // Generous: at city-traffic speed someone can be this far away one update earlier.
        const allowed =
          300 +
          (gap(nearest) / 1000) * 15 +
          v.accuracy +
          (nearest.accuracy ?? 0);
        const metres = metersBetween(nearest, v);
        if (metres > allowed)
          await this.flag(
            v,
            'ROUTE_MISMATCH',
            'HIGH',
            `The tracked route was ${metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`} away from the visit location at that time.`,
          );
      }
    }
  }

  /** Reads the salon's name from the photo and compares it with FastQue's records. */
  async readName(visitId: string): Promise<void> {
    try {
      const row = await this.prisma.fieldVisitCapture.findUnique({
        where: { visitId },
        include: { visit: true, salon: true },
      });
      if (!row?.photoKey || row.ocrStatus !== 'PENDING') return;
      const photo = await this.storage.get(row.photoKey);
      if (!photo) throw new Error('photo missing');
      const read = await this.ocr.read(photo);
      const words = fieldNameTokens(read.text).filter((t) => t.length >= 4);
      if (!words.length) {
        await this.prisma.fieldVisitCapture.update({
          where: { visitId },
          data: {
            ocrStatus: 'NO_TEXT',
            ocrText: read.text.slice(0, 1000) || null,
          },
        });
        return;
      }
      const near = await this.salonsNear(row, 2_000);
      const scored = near
        .map((n) => ({ ...n, score: fieldNameMatch(n.name, read.text) }))
        .sort((a, b) => b.score - a.score || a.metres - b.metres);
      const inside = scored.find(
        (n) => n.metres <= row.geofenceMeters && n.score >= NAME_YES,
      );
      let match = row.salon ? fieldNameMatch(row.salon.name, read.text) : null;
      let salonId = row.salonId;
      let shopName = row.visit.shopName;
      let leadId = row.visit.leadId;
      let distance = row.distanceMeters;
      if (inside && inside.id !== row.salonId && (match ?? 0) < NAME_YES) {
        // Next-door salons share a geofence: the board decides which one it is.
        salonId = inside.id;
        shopName = inside.name;
        match = inside.score;
        distance = inside.metres;
        leadId =
          (
            await this.leadFor(
              row.employeeProfileId,
              inside.id,
              row,
              row.geofenceMeters,
            )
          )?.id ?? null;
      } else if (!row.salonId) {
        if (leadId) match = fieldNameMatch(shopName, read.text);
        else {
          const leads = await this.prisma.employeeCrmLead.findMany({
            where: {
              employeeProfileId: row.employeeProfileId,
              onboardedSalonId: null,
              latitude: null,
              status: { not: CrmLeadStatus.LOST },
            },
            select: { id: true, shopName: true },
            orderBy: { updatedAt: 'desc' },
            take: 500,
          });
          const best = leads
            .map((l) => ({
              ...l,
              score: fieldNameMatch(l.shopName, read.text),
            }))
            .sort((a, b) => b.score - a.score)[0];
          if (best && best.score >= NAME_YES) {
            leadId = best.id;
            shopName = best.shopName;
            match = best.score;
          } else {
            const outside = scored.find((n) => n.score >= 0.85);
            if (outside)
              await this.flag(
                row,
                'OUTSIDE_GEOFENCE',
                'MEDIUM',
                `The board seems to read "${outside.name}", but the photo was taken ${Math.round(outside.metres)} m from that salon (limit ${row.geofenceMeters} m).`,
              );
          }
        }
      }
      await this.prisma.$transaction([
        this.prisma.employeeCrmVisit.update({
          where: { id: visitId },
          data: { shopName, leadId },
        }),
        this.prisma.fieldVisitCapture.update({
          where: { visitId },
          data: {
            ocrStatus: 'DONE',
            ocrText: read.text.slice(0, 1000),
            ocrMatch: match,
            salonId,
            withinGeofence: !!salonId,
            distanceMeters: distance,
          },
        }),
      ]);
      // Only when the board was read clearly: a blurred photo is not suspicious.
      if (match !== null && match < NAME_NO && read.confidence >= 65)
        await this.flag(
          row,
          'NAME_MISMATCH',
          'LOW',
          `The text on the photo does not contain "${shopName}". Text reading makes mistakes, so check the photo.`,
        );
      this.live.changed();
    } catch (error) {
      this.log.warn(
        `Reading a storefront photo failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.prisma.fieldVisitCapture
        .updateMany({
          where: { visitId, ocrStatus: 'PENDING' },
          data: { ocrStatus: 'FAILED' },
        })
        .catch(() => undefined);
    }
  }
}
