import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Prisma } from '@prisma/client';
import type { AuthenticatedUser } from '@barbercue/shared';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { AppException } from '../common/exceptions/app.exception';
import { CrmAccessService, type CrmActor } from '../crm/crm-access.service';

/**
 * FastQue AI Sales Agent (docs/sales-agent/).
 *   SALES_AGENT_ENABLED=true        shows it; it can only practise
 *   SALES_AGENT_LIVE_ENABLED=true   an admin may then leave simulation, after the go-live checks
 */
export const salesOn = () => process.env.SALES_AGENT_ENABLED === 'true';
export const salesLive = () =>
  salesOn() && process.env.SALES_AGENT_LIVE_ENABLED === 'true';

export const saFail = (
  code: string,
  message: string,
  status: HttpStatus = HttpStatus.BAD_REQUEST,
  details?: Record<string, unknown>,
) => new AppException(`SALES_AGENT_${code}`, message, status, details);
export const saNotFound = (what = 'Page') =>
  saFail('NOT_FOUND', `${what} not found.`, HttpStatus.NOT_FOUND);

export type SalesPermission = 'view' | 'manage' | 'configure' | 'field';
/**
 * The existing CRM roles, read from the database on every request:
 *   PLATFORM_ADMIN, CO_FOUNDER  everything
 *   SALES_ADMIN                 conversations, approvals, handover; no switches, budgets or playbook release
 *   PLATFORM_VIEWER             look only
 *   FIELD_EXECUTIVE             only the leads assigned to them, in the employee portal
 */
export function salesPermissions(
  a: CrmActor,
): Record<SalesPermission, boolean> {
  return {
    view: a.team,
    manage: a.team && a.manage,
    configure: a.kind === 'ADMIN',
    field: a.write && !!a.employeeProfileId,
  };
}
const PERMISSION = 'salesAgentPermission';
export const SalesPermit = (p: SalesPermission) => SetMetadata(PERMISSION, p);
interface SalesRequest {
  user?: AuthenticatedUser;
  salesActor?: CrmActor;
}
@Injectable()
export class SalesAgentGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: CrmAccessService,
  ) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!salesOn()) throw saNotFound();
    const needed =
      this.reflector.getAllAndOverride<SalesPermission | undefined>(
        PERMISSION,
        [ctx.getHandler(), ctx.getClass()],
      ) ?? 'configure';
    const req = ctx.switchToHttp().getRequest<SalesRequest>();
    if (!req.user)
      throw saFail('FORBIDDEN', 'Not allowed.', HttpStatus.FORBIDDEN);
    const actor = await this.access.actor(req.user);
    if (!salesPermissions(actor)[needed])
      throw saFail(
        'FORBIDDEN',
        'Your account may not do this in the AI Sales Agent.',
        HttpStatus.FORBIDDEN,
      );
    req.salesActor = actor;
    // Personal data: neither the browser nor a proxy keeps a copy.
    ctx
      .switchToHttp()
      .getResponse<{ setHeader(k: string, v: string): void }>()
      .setHeader('Cache-Control', 'no-store');
    return true;
  }
}
export const SalesActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): CrmActor =>
    ctx.switchToHttp().getRequest<SalesRequest>().salesActor as CrmActor,
);

export const sha256 = (v: string) =>
  createHash('sha256').update(v).digest('hex');
export const sameText = (a: string, b: string) => {
  const x = Buffer.from(sha256(a));
  return timingSafeEqual(x, Buffer.from(sha256(b)));
};
export const signedBy = (
  secret: string | undefined,
  raw: Buffer | undefined,
  signature: string | undefined,
) =>
  !!secret &&
  !!raw &&
  !!signature &&
  sameText(
    signature,
    `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`,
  );

export const json = (v: unknown) => v as Prisma.InputJsonValue;
export const clean = (
  v: string | null | undefined,
  max: number,
): string | null => {
  // eslint-disable-next-line no-control-regex
  const t = v?.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};
/** An Indian mobile number: the only kind WhatsApp and calls go to. */
export const isMobile = (p: string | null | undefined): p is string =>
  !!p && /^\+91[6-9]\d{9}$/.test(p);
export const maskPhone = (p: string | null) =>
  p ? `${p.slice(0, 4)}••••${p.slice(-3)}` : null;

const IST = 5.5 * 3600_000;
export const istHour = (d: Date) =>
  Math.floor(((d.getTime() + IST) % 86_400_000) / 3600_000);
/** The next moment inside [start, end) o'clock in India, or null when `now` is already inside. */
export function nextOpen(now: Date, start: number, end: number): Date | null {
  const h = istHour(now);
  if (h >= start && h < end) return null;
  const midnight =
    Math.floor((now.getTime() + IST) / 86_400_000) * 86_400_000 - IST;
  return new Date(midnight + (h < start ? 0 : 86_400_000) + start * 3600_000);
}
export const publicSite = () =>
  (process.env.WEB_BASE_URL?.trim() || 'https://fastque.com').replace(
    /\/+$/,
    '',
  );
