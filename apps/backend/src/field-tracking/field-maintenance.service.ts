import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { fieldTrackingEnabled, logEvent, raiseFlag } from './field-common';
import { FieldLiveService } from './field-live.service';
import { FieldOcrService } from './field-ocr.service';
import { FieldSessionsService } from './field-sessions.service';
import { FieldSettingsService } from './field-settings.service';
import { FieldVisitsService } from './field-visits.service';

const DAY = 86_400_000;

/** Ends finished working days, notices silent phones, and deletes old location data. */
@Injectable()
export class FieldMaintenanceService {
  private readonly log = new Logger(FieldMaintenanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: FieldSettingsService,
    private readonly sessions: FieldSessionsService,
    private readonly visits: FieldVisitsService,
    private readonly live: FieldLiveService,
    private readonly ocr: FieldOcrService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  @Cron('*/5 * * * *')
  async everyFiveMinutes(): Promise<void> {
    if (!fieldTrackingEnabled() || !this.live.mayHaveWork) return;
    await this.safely('sweep', () => this.sweep());
  }

  @Cron('10 21 * * *') // 02:40 IST
  async nightly(): Promise<void> {
    if (!fieldTrackingEnabled()) return;
    await this.safely('retention', () => this.purge());
  }

  private async safely(what: string, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (error) {
      this.log.warn(
        `Field tracking ${what} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async sweep(now = new Date()): Promise<void> {
    const s = await this.settings.get();
    const open = await this.prisma.fieldTrackingSession.findMany({
      where: { endedAt: null },
    });
    for (const session of open) {
      if (session.scheduledEndAt <= now) {
        await this.sessions.close(this.prisma, session, 'WORK_HOURS_END', now);
        this.live.changed();
        continue;
      }
      const silent = now.getTime() - session.lastSeenAt.getTime();
      if (session.interruptedAt || silent < s.interruptionMinutes * 60_000)
        continue;
      // Only if the phone has still not been heard from: an upload may have arrived meanwhile.
      const marked = await this.prisma.fieldTrackingSession.updateMany({
        where: {
          id: session.id,
          endedAt: null,
          interruptedAt: null,
          lastSeenAt: session.lastSeenAt,
        },
        data: { interruptedAt: now },
      });
      if (!marked.count) continue;
      const minutes = Math.round(silent / 60_000);
      const known =
        !session.gpsEnabled || session.permission === 'DENIED'
          ? ' Location was already switched off on the phone.'
          : '';
      await logEvent(
        this.prisma,
        session.employeeProfileId,
        'INTERRUPTED',
        now,
        session.id,
        `No contact with the phone for ${minutes} minutes.${known}`,
      );
      if (!known)
        await raiseFlag(this.prisma, {
          employeeProfileId: session.employeeProfileId,
          sessionId: session.id,
          type: 'TRACKING_INTERRUPTED',
          severity: 'MEDIUM',
          occurredAt: now,
          detail: `No contact with the phone for ${minutes} minutes during working hours. Common harmless reasons: no internet, flat battery, or the phone's battery saver closed the app.`,
          key: `${session.id}:${now.toISOString()}`,
        });
      this.live.changed();
    }
    // Photos whose text was not read because the server restarted.
    const unread = this.ocr.enabled
      ? await this.prisma.fieldVisitCapture.findMany({
          where: {
            ocrStatus: 'PENDING',
            receivedAt: { lt: new Date(now.getTime() - 10 * 60_000) },
          },
          select: { visitId: true },
          take: 20,
        })
      : [];
    for (const v of unread) await this.visits.readName(v.visitId);
    this.live.mayHaveWork =
      unread.length > 0 ||
      (await this.prisma.fieldTrackingSession.count({
        where: { endedAt: null },
      })) > 0;
  }

  /** Deletes location history and photos past the retention period. Totals per day (hours, distance, visits) stay. */
  async purge(now = new Date()): Promise<{ points: number; photos: number }> {
    const s = await this.settings.get();
    const oldest = new Date(now.getTime() - s.locationRetentionDays * DAY);
    const { count: points } = await this.prisma.fieldLocationPoint.deleteMany({
      where: { recordedAt: { lt: oldest } },
    });
    await this.prisma.fieldTrackingEvent.deleteMany({
      where: { occurredAt: { lt: oldest } },
    });
    await this.prisma.fieldTrackingSession.updateMany({
      where: { startedAt: { lt: oldest }, lastLat: { not: null } },
      data: {
        lastLat: null,
        lastLng: null,
        anchorLat: null,
        anchorLng: null,
      },
    });
    let photos = 0;
    for (;;) {
      const old = await this.prisma.fieldVisitCapture.findMany({
        where: {
          photoKey: { not: null },
          capturedAt: {
            lt: new Date(now.getTime() - s.photoRetentionDays * DAY),
          },
        },
        select: { visitId: true, photoKey: true },
        take: 200,
      });
      for (const v of old) {
        await this.storage.delete(v.photoKey!);
        await this.prisma.fieldVisitCapture.update({
          where: { visitId: v.visitId },
          data: { photoKey: null, ocrText: null },
        });
        photos++;
      }
      if (old.length < 200) break;
    }
    return { points, photos };
  }
}
