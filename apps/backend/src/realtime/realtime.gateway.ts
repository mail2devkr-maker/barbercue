import { Logger, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import {
  FIELD_ADMIN_ROLES,
  SessionAudience,
  UserStatus,
  type AuthenticatedUser,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtPayload } from '../auth/services/token.service';
import { resolveCorsOrigins } from '../common/cors-origins';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';

/**
 * In-process copy of a booking/queue emit, for features that react to those events (FastQue
 * Connect). Ids only, published after the same committed change the socket event announces.
 * Listeners run fire-and-forget: one failing can never affect the emit or the caller.
 */
export interface RealtimeDomainEvent {
  type: string;
  salonId: string;
  bookingId?: string;
  queueEntryId?: string;
  customerId?: string | null;
}
type RealtimeDomainListener = (event: RealtimeDomainEvent) => void;

/**
 * API.md's `/realtime` namespace. JWT verified at handshake (`client.handshake.auth.token`),
 * mirroring JwtStrategy's own re-check of the user's live status rather than trusting the token's
 * claims for the whole connection lifetime. Every connection auto-joins `customer:{userId}`.
 * `salon:{salonId}` rooms are joined on request via `join:salon` — per API.md, this room serves
 * BOTH the staff/owner dashboard AND "a customer viewing a specific salon's live queue," and every
 * event payload is ids-only (no PII), so no additional salon-membership check gates the join
 * itself; the real access control lives on the REST endpoints (`SalonAccessService`), which is
 * what actually returns entry details/customer phone numbers/etc.
 */
@WebSocketGateway({
  namespace: '/realtime',
  // Same explicit allowlist as the HTTP API (main.ts) — this previously had its own independent
  // `origin: true`, missed when the HTTP CORS fix landed. The socket handshake here is
  // JWT-in-payload authenticated, not cookie-authenticated, so this is defense-in-depth (no
  // browser-CORS-bypassable cookie to protect) rather than the same direct exposure the HTTP fix
  // closed — but there is no reason for this gateway to accept connection attempts from an
  // arbitrary origin either.
  cors: { origin: resolveCorsOrigins(), credentials: true },
})
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  private readonly domainListeners = new Set<RealtimeDomainListener>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    @Optional() private readonly deadlineScheduler?: DbDeadlineSchedulerService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = client.handshake.auth?.token as string | undefined;
      if (!token) throw new Error('missing token');
      const payload = this.jwtService.verify<JwtPayload>(token);
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
      });
      if (!user || user.status !== UserStatus.ACTIVE)
        throw new Error('inactive user');

      const authenticatedUser: AuthenticatedUser = {
        id: user.id,
        roles: payload.roles,
        audience: payload.audience,
      };

      (client.data as { user: AuthenticatedUser }).user = authenticatedUser;
      await client.join(`customer:${user.id}`);
    } catch (err) {
      this.logger.debug(
        `Rejected socket connection: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      client.disconnect(true);
    }
  }

  @SubscribeMessage('join:salon')
  async handleJoinSalon(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { salonId?: string },
  ): Promise<{ ok: boolean }> {
    if (!body?.salonId) return { ok: false };
    await client.join(`salon:${body.salonId}`);
    return { ok: true };
  }

  /**
   * Visitor Intelligence live dashboard: internal admin roles only. The room only ever receives a
   * revision number ("something changed, refetch"), never visitor data; the REST endpoint enforces scope.
   */
  @SubscribeMessage('join:visitor-intel')
  async handleJoinVisitorIntel(
    @ConnectedSocket() client: Socket,
  ): Promise<{ ok: boolean }> {
    const user = (client.data as { user?: AuthenticatedUser }).user;
    const allowed = [
      'PLATFORM_ADMIN',
      'CO_FOUNDER',
      'PLATFORM_VIEWER',
      'SALES_ADMIN',
      'HR_ADMIN',
    ];
    if (!user || !user.roles.some((r) => allowed.includes(r)))
      return { ok: false };
    await client.join('vi:live');
    return { ok: true };
  }

  /**
   * Field Intelligence live map: the roles that may open it. The room only ever hears "something
   * changed, refetch", never a position; the REST endpoint decides what the caller may see.
   */
  @SubscribeMessage('join:field-intel')
  async handleJoinFieldIntel(
    @ConnectedSocket() client: Socket,
  ): Promise<{ ok: boolean }> {
    const user = (client.data as { user?: AuthenticatedUser }).user;
    if (
      user?.audience !== SessionAudience.ADMIN ||
      !FIELD_ADMIN_ROLES.some((r) => user.roles.includes(r))
    )
      return { ok: false };
    await client.join('field:live');
    return { ok: true };
  }

  emitFieldLive(): void {
    this.server
      ?.to('field:live')
      .emit('field.live.updated', { revision: Date.now() });
  }

  /** Registers a listener for booking/queue events. Returns the unsubscribe function. */
  onDomainEvent(listener: RealtimeDomainListener): () => void {
    this.domainListeners.add(listener);
    return () => this.domainListeners.delete(listener);
  }

  private publish(event: RealtimeDomainEvent): void {
    for (const listener of this.domainListeners) {
      try {
        listener(event);
      } catch (err) {
        this.logger.warn(
          `Domain listener failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      }
    }
  }

  /**
   * One user's own room (every connection of that user auto-joins it at handshake). Used by
   * FastQue Connect, whose payloads are ids only; the client refetches over authorised REST.
   */
  emitToUser(
    userId: string,
    event: string,
    payload: Record<string, unknown>,
  ): void {
    this.server?.to(`customer:${userId}`).emit(event, payload);
  }

  emitQueueUpdated(salonId: string): void {
    this.publish({ type: 'queue.updated', salonId });
    this.deadlineScheduler?.signal('queue');
    this.deadlineScheduler?.signal('booking');
    // `revision` (server clock, ms) lets a client skip a refetch it has already satisfied and never
    // let an older snapshot overwrite a newer one. Additive: clients that read only `salonId` work.
    this.server
      .to(`salon:${salonId}`)
      .emit('queue.updated', { salonId, revision: Date.now() });
  }

  /**
   * Owner-reported (13 Nov): a customer joined the Live Queue. Lets every owner screen (web shell,
   * mobile app) announce the join without the Live Queue page being open. Ids, token number and
   * service name only - never the customer's name or phone.
   */
  emitQueueEntryJoined(
    salonId: string,
    queueEntryId: string,
    tokenNumber: number | null,
    serviceName: string | null,
  ): void {
    this.publish({ type: 'queue.entry.joined', salonId, queueEntryId });
    this.server.to(`salon:${salonId}`).emit('queue.entry.joined', {
      salonId,
      queueEntryId,
      tokenNumber,
      serviceName,
    });
  }

  emitQueueEntryReassigned(salonId: string, queueEntryId: string): void {
    this.server
      .to(`salon:${salonId}`)
      .emit('queue.entry.reassigned', { salonId, queueEntryId });
  }

  emitEntryCalled(
    salonId: string,
    queueEntryId: string,
    customerId: string | null,
  ): void {
    this.publish({
      type: 'queue.entry.called',
      salonId,
      queueEntryId,
      customerId,
    });
    const payload = { salonId, queueEntryId };
    this.server.to(`salon:${salonId}`).emit('queue.entry.called', payload);
    if (customerId)
      this.server
        .to(`customer:${customerId}`)
        .emit('queue.entry.called', payload);
  }

  // Smart Queue (Phase 5) — "your turn is approaching" / "your wait changed a lot". Customer-room
  // only (not the salon room QueueService's other emits use): this is guidance for one specific
  // customer, not operational data the owner dashboard needs. Ids-only, same convention as every
  // other emit here — the client refetches GET queue-entries/mine/active for the actual numbers.
  emitQueueEntryWaitAlert(
    salonId: string,
    customerId: string,
    queueEntryId: string,
  ): void {
    this.server
      .to(`customer:${customerId}`)
      .emit('queue.entry.wait_alert', { salonId, queueEntryId });
  }

  emitStaffStatusChanged(salonId: string, staffId: string): void {
    this.server
      .to(`salon:${salonId}`)
      .emit('staff.status.changed', { salonId, staffId });
  }

  // Fired once, after a booking transaction commits successfully — never on a failed/rolled-back
  // create. Ids-only payload (same convention as emitEntryCalled): the owner dashboard refetches
  // authoritative booking data via the existing owner bookings API rather than trusting a payload
  // shape here, so this event can never leak customer details by itself.
  emitBookingCreated(salonId: string, bookingId: string): void {
    this.publish({ type: 'booking.created', salonId, bookingId });
    this.deadlineScheduler?.signal('booking');
    this.server
      .to(`salon:${salonId}`)
      .emit('booking.created', { salonId, bookingId });
  }

  emitBookingCancelled(salonId: string, bookingId: string): void {
    this.publish({ type: 'booking.cancelled', salonId, bookingId });
    this.deadlineScheduler?.signal('booking');
    this.server
      .to(`salon:${salonId}`)
      .emit('booking.cancelled', { salonId, bookingId });
  }

  emitBookingRescheduled(salonId: string, bookingId: string): void {
    this.publish({ type: 'booking.rescheduled', salonId, bookingId });
    this.deadlineScheduler?.signal('booking');
    this.server
      .to(`salon:${salonId}`)
      .emit('booking.rescheduled', { salonId, bookingId });
  }

  // System-triggered sweeps (BookingExpiryService/BookingNoShowService) — same ids-only shape as
  // every other booking emit, so the owner dashboard and the customer's own bookings page refetch
  // exactly like they already do for a customer-initiated cancellation.
  emitBookingNoShow(salonId: string, bookingId: string): void {
    this.publish({ type: 'booking.no_show', salonId, bookingId });
    this.deadlineScheduler?.signal('booking');
    this.server
      .to(`salon:${salonId}`)
      .emit('booking.no_show', { salonId, bookingId });
  }

  emitBookingExpired(salonId: string, bookingId: string): void {
    this.publish({ type: 'booking.expired', salonId, bookingId });
    this.deadlineScheduler?.signal('booking');
    this.server
      .to(`salon:${salonId}`)
      .emit('booking.expired', { salonId, bookingId });
  }

  // P0 follow-up — a NO_SHOW booking was corrected to COMPLETED. Deliberately its own event, never
  // `booking.no_show`: owner dashboards and the affected customer must refetch, and nothing may
  // read this as a new no-show. Salon room for operator surfaces, customer room so the customer's
  // own bookings view can refetch. Ids-only, same convention as every emit here.
  emitBookingCorrected(
    salonId: string,
    bookingId: string,
    customerId: string | null,
  ): void {
    this.publish({ type: 'booking.corrected', salonId, bookingId, customerId });
    this.deadlineScheduler?.signal('booking');
    const payload = { salonId, bookingId };
    this.server.to(`salon:${salonId}`).emit('booking.corrected', payload);
    if (customerId)
      this.server
        .to(`customer:${customerId}`)
        .emit('booking.corrected', payload);
  }

  /** The customer said "I'm coming": the shop's booking lists show it. */
  emitBookingComing(salonId: string, bookingId: string): void {
    this.server
      .to(`salon:${salonId}`)
      .emit('booking.coming', { salonId, bookingId });
  }

  /**
   * The shop answered "Did the customer come?". Every open list reads the booking again, over the event
   * clients already refetch on; deliberately not published to Connect, whose text would tell the customer
   * that something was corrected.
   */
  emitBookingVisitAnswered(
    salonId: string,
    bookingId: string,
    customerId: string | null,
  ): void {
    this.deadlineScheduler?.signal('booking');
    const payload = { salonId, bookingId };
    this.server.to(`salon:${salonId}`).emit('booking.corrected', payload);
    if (customerId)
      this.server
        .to(`customer:${customerId}`)
        .emit('booking.corrected', payload);
  }

  // P0 arrival-alert mission — the one-shot "a booking just crossed T-5" nudge for any connected
  // owner/staff dashboard. Ids-only, same convention as every other emit here: the client's own
  // GET .../arrival-alerts is the source of truth this just tells it to re-fetch, so a client that
  // missed this event (reconnect, hard refresh) still recovers the correct eligible set on its own.
  emitBookingArrivalAlert(salonId: string, bookingId: string): void {
    this.server
      .to(`salon:${salonId}`)
      .emit('booking.arrival_alert', { salonId, bookingId });
  }

  // QueueEntryExpiryService's automatic CALLED->NO_SHOW sweep — same shape as emitEntryCalled,
  // ids-only, client refetches. Not the customer-room too: unlike emitEntryCalled (which needs to
  // wake a specific customer's device), a no-show is something the OWNER dashboard needs to see
  // update live; the affected customer's own "my active queue entry" view already stops showing it
  // on their next poll/refetch since the entry is no longer WAITING/CALLED/IN_SERVICE.
  emitQueueEntryNoShow(salonId: string, queueEntryId: string): void {
    this.publish({ type: 'queue.entry.no_show', salonId, queueEntryId });
    this.server
      .to(`salon:${salonId}`)
      .emit('queue.entry.no_show', { salonId, queueEntryId });
  }

  // Same rationale as emitQueueEntryNoShow above, for the WAITING-day-rollover sweep.
  emitQueueEntryExpired(salonId: string, queueEntryId: string): void {
    this.publish({ type: 'queue.entry.expired', salonId, queueEntryId });
    this.server
      .to(`salon:${salonId}`)
      .emit('queue.entry.expired', { salonId, queueEntryId });
  }
}
