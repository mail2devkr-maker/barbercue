import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { CrmAccessService, type CrmActor } from '../crm/crm-access.service';

export const srFail = (
  code: string,
  message: string,
  status: HttpStatus = HttpStatus.BAD_REQUEST,
) => new AppException(`SALON_REQUEST_${code}`, message, status);

/** The team's calling screen. Off unless exactly "true". */
export const srDeskOn = () => process.env.SALON_REQUESTS_ENABLED === 'true';
/** The customers' side: opens only after enough salons have agreed on the phone. */
export const srPublicOn = () =>
  srDeskOn() && process.env.SALON_REQUESTS_PUBLIC_ENABLED === 'true';

/** The information pages for people who come from Google. They do not need the customers' side. */
export const srInfoOn = () =>
  srDeskOn() && process.env.SALON_INFO_PAGES_ENABLED === 'true';

export type DeskRequest = Request & {
  user?: AuthenticatedUser;
  deskActor?: CrmActor;
};

/** Admins and co-founders: only they see the all-India list and the salons taken from it. */
export const seesAllIndia = (req: DeskRequest): boolean =>
  req.deskActor?.kind === 'ADMIN';

/**
 * The same people who work with salon leads: platform admin, co-founder and sales admin. A platform
 * viewer may look, not record. Roles are read again from the database on every request.
 */
@Injectable()
export class SalonDeskGuard implements CanActivate {
  constructor(private readonly access: CrmAccessService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!srDeskOn())
      throw srFail('DISABLED', 'Not available.', HttpStatus.NOT_FOUND);
    const req = ctx.switchToHttp().getRequest<DeskRequest>();
    if (!req.user)
      throw srFail('FORBIDDEN', 'Not allowed.', HttpStatus.FORBIDDEN);
    const actor = await this.access.actor(req.user);
    const reading = req.method === 'GET';
    if (!actor.team || (!reading && !actor.manage))
      throw srFail(
        'FORBIDDEN',
        'Your account may not do this.',
        HttpStatus.FORBIDDEN,
      );
    req.deskActor = actor;
    return true;
  }
}

@Injectable()
export class SalonDeskOnGuard implements CanActivate {
  canActivate(): boolean {
    if (!srDeskOn())
      throw srFail('DISABLED', 'Not available.', HttpStatus.NOT_FOUND);
    return true;
  }
}

@Injectable()
export class SalonRequestsPublicGuard implements CanActivate {
  canActivate(): boolean {
    if (!srPublicOn())
      throw srFail('DISABLED', 'Not available.', HttpStatus.NOT_FOUND);
    return true;
  }
}

@Injectable()
export class SalonInfoGuard implements CanActivate {
  canActivate(): boolean {
    if (!srInfoOn())
      throw srFail('DISABLED', 'Not available.', HttpStatus.NOT_FOUND);
    return true;
  }
}
