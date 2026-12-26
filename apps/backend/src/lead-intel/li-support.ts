import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SetMetadata, createParamDecorator } from '@nestjs/common';
import { createHmac } from 'crypto';
import type { AuthenticatedUser } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { IdleGate } from '../common/idle-gate/idle-gate';
import { CrmAccessService, type CrmActor } from '../crm/crm-access.service';

export const liFail = (
  code: string,
  message: string,
  status: HttpStatus = HttpStatus.BAD_REQUEST,
  details?: Record<string, unknown>,
) => new AppException(`LEAD_INTEL_${code}`, message, status, details);

export type LeadFlag =
  | 'LEAD_INTEL_ENABLED'
  | 'LEAD_INTEL_SCHEDULER_ENABLED'
  | 'LEAD_INTEL_AI_ENABLED'
  | 'LEAD_INTEL_ENQUIRY_ENABLED'
  | 'LEAD_INTEL_ADS_ENABLED';

/** Off unless exactly "true"; LEAD_INTEL_ENABLED gates every other switch. */
export function leadFlag(name: LeadFlag): boolean {
  return (
    process.env.LEAD_INTEL_ENABLED === 'true' && process.env[name] === 'true'
  );
}

export type LeadPermission = 'view' | 'manage' | 'configure' | 'export';
/**
 * Permissions follow the existing CRM roles, read again from the database on every request:
 *   PLATFORM_ADMIN, CO_FOUNDER  everything
 *   SALES_ADMIN                 work with leads, start runs; no settings, spending or bulk export
 *   PLATFORM_VIEWER             look only
 *   field employees             nothing here: assigned leads reach them in the CRM
 */
export function leadPermissions(a: CrmActor): Record<LeadPermission, boolean> {
  const admin = a.kind === 'ADMIN';
  return {
    view: a.team,
    manage: a.team && a.manage,
    configure: admin,
    export: admin,
  };
}

const PERMISSION = 'leadIntelPermission';
export const LeadPermit = (p: LeadPermission) => SetMetadata(PERMISSION, p);

interface LeadRequest {
  user?: AuthenticatedUser;
  leadActor?: CrmActor;
}

/** 404 while the feature is off, then the caller's own permission. */
@Injectable()
export class LeadIntelGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: CrmAccessService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!leadFlag('LEAD_INTEL_ENABLED'))
      throw liFail('DISABLED', 'Not available.', HttpStatus.NOT_FOUND);
    const needed =
      this.reflector.getAllAndOverride<LeadPermission | undefined>(PERMISSION, [
        ctx.getHandler(),
        ctx.getClass(),
      ]) ?? 'configure';
    const req = ctx.switchToHttp().getRequest<LeadRequest>();
    if (!req.user)
      throw liFail('FORBIDDEN', 'Not allowed.', HttpStatus.FORBIDDEN);
    const actor = await this.access.actor(req.user);
    if (!leadPermissions(actor)[needed])
      throw liFail(
        'FORBIDDEN',
        'Your account may not do this in Lead Intelligence.',
        HttpStatus.FORBIDDEN,
      );
    req.leadActor = actor;
    return true;
  }
}

export const LeadActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): CrmActor =>
    ctx.switchToHttp().getRequest<LeadRequest>().leadActor as CrmActor,
);

/** Lets the agent's timer leave the database asleep until something is due. */
export const leadAgentGate = new IdleGate();

const hashKey = () =>
  process.env.LEAD_INTEL_HASH_KEY?.trim() ||
  process.env.CONTACT_LEDGER_HASH_KEY?.trim() ||
  '';
export const canSuppress = () => hashKey().length >= 16;
/** Keyed hash of a phone number, domain or listing, for the "forget me" list. */
export const suppressionHash = (kind: string, value: string): string =>
  createHmac('sha256', hashKey()).update(`${kind}:${value}`).digest('hex');

export const clip = (
  v: string | null | undefined,
  max: number,
): string | null => {
  const t = v
    // eslint-disable-next-line no-control-regex
    ?.replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t ? t.slice(0, max) : null;
};
/** Only ordinary web links are ever stored or shown. */
export const webUrl = (v: string | null | undefined): string | null => {
  if (!v) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
      return null;
    const text = u.toString();
    return text.length <= 500 ? text : null;
  } catch {
    return null;
  }
};
