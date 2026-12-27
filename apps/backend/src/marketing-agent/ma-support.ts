import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedUser } from '@barbercue/shared';
import { randomInt } from 'crypto';
import { AppException } from '../common/exceptions/app.exception';
import { CrmAccessService, type CrmActor } from '../crm/crm-access.service';
import {
  clean,
  json,
  publicSite,
  sha256,
  signedBy,
  sameText,
} from '../sales-agent/sa-support';

export { clean, json, publicSite, sha256, signedBy, sameText };

/**
 * FastQue AI Marketing Agent (docs/marketing-agent/).
 *   MARKETING_AGENT_ENABLED=true        shows it; it drafts, renders and simulates
 *   MARKETING_AGENT_LIVE_ENABLED=true   an admin may then switch on real publishing
 */
export const marketingOn = () => process.env.MARKETING_AGENT_ENABLED === 'true';
export const marketingLive = () =>
  marketingOn() && process.env.MARKETING_AGENT_LIVE_ENABLED === 'true';

export const maFail = (
  code: string,
  message: string,
  status: HttpStatus = HttpStatus.BAD_REQUEST,
  details?: Record<string, unknown>,
) => new AppException(`MARKETING_AGENT_${code}`, message, status, details);
export const maNotFound = (what = 'Page') =>
  maFail('NOT_FOUND', `${what} not found.`, HttpStatus.NOT_FOUND);
export const maConflict = (
  message: string,
  details?: Record<string, unknown>,
) => maFail('NOT_NOW', message, HttpStatus.CONFLICT, details);

export type MarketingPermission = 'view' | 'manage' | 'configure';
/**
 * The existing CRM roles, read from the database on every request:
 *   PLATFORM_ADMIN, CO_FOUNDER  everything, including switches, brand, budgets and going live
 *   SALES_ADMIN                 ideas, videos, approvals, calendar, comments
 *   PLATFORM_VIEWER             look only
 */
export const marketingPermissions = (
  a: CrmActor,
): Record<MarketingPermission, boolean> => ({
  view: a.team,
  manage: a.team && a.manage,
  configure: a.kind === 'ADMIN',
});
const PERMISSION = 'marketingAgentPermission';
export const MarketingPermit = (p: MarketingPermission) =>
  SetMetadata(PERMISSION, p);
interface MarketingRequest {
  user?: AuthenticatedUser;
  marketingActor?: CrmActor;
}

@Injectable()
export class MarketingAgentGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: CrmAccessService,
  ) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!marketingOn()) throw maNotFound();
    // Anything without a mark needs the highest right.
    const needed =
      this.reflector.getAllAndOverride<MarketingPermission | undefined>(
        PERMISSION,
        [ctx.getHandler(), ctx.getClass()],
      ) ?? 'configure';
    const req = ctx.switchToHttp().getRequest<MarketingRequest>();
    if (!req.user)
      throw maFail('FORBIDDEN', 'Not allowed.', HttpStatus.FORBIDDEN);
    const actor = await this.access.actor(req.user);
    if (!marketingPermissions(actor)[needed])
      throw maFail(
        'FORBIDDEN',
        'Your account may not do this in the marketing studio.',
        HttpStatus.FORBIDDEN,
      );
    req.marketingActor = actor;
    ctx
      .switchToHttp()
      .getResponse<{ setHeader(k: string, v: string): void }>()
      .setHeader('Cache-Control', 'no-store');
    return true;
  }
}
export const MarketingActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): CrmActor =>
    ctx.switchToHttp().getRequest<MarketingRequest>()
      .marketingActor as CrmActor,
);

/** Short code for links and WhatsApp messages; no letters that look alike. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () =>
  `M${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;
export const CODE = /\bFQ-(M[A-HJKMNP-Z2-9]{6})\b/i;
export const isCode = (s: string | null | undefined): s is string =>
  !!s && /^M[A-HJKMNP-Z2-9]{6}$/.test(s);
/** The address of a post's own link; the QR code holds the same. */
export const goLink = (code: string) => `${publicSite()}/go/${code}`;
export const usd = (micro: bigint | number) =>
  Math.round(Number(micro) / 100) / 10_000;
