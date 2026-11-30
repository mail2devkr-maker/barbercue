import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { map, type Observable } from 'rxjs';
import { REFRESH_COOKIE_ISSUED } from '../refresh-cookie';

/**
 * A browser gets its refresh token only as the httpOnly cookie. Script on the page (including any
 * injected script) must never be able to read it, so when a response both issued that cookie and
 * is going to a browser, the token is removed from the JSON body. Mobile apps keep receiving it in
 * the body, which is how they store and send it.
 *
 * "Browser" means the request carries Fetch Metadata (Sec-Fetch-Site / Sec-Fetch-Mode), which every
 * current browser and Android/iOS WebView sends and native HTTP clients (the React Native app) do
 * not. A client without those headers keeps the old behaviour, so nothing that works today breaks.
 */
export function isBrowserRequest(req: Pick<Request, 'headers'>): boolean {
  return Boolean(req.headers['sec-fetch-site'] || req.headers['sec-fetch-mode']);
}

export function withoutRefreshToken(body: unknown): unknown {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const out: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  if ('refreshToken' in out) delete out.refreshToken;
  const tokens = out.tokens;
  if (tokens && typeof tokens === 'object' && !Array.isArray(tokens) && 'refreshToken' in tokens) {
    const { refreshToken: _omit, ...rest } = tokens as Record<string, unknown>;
    out.tokens = rest;
  }
  return out;
}

@Injectable()
export class WebRefreshTokenInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    return next.handle().pipe(
      map((body) => (res.locals?.[REFRESH_COOKIE_ISSUED] && isBrowserRequest(req) ? withoutRefreshToken(body) : body)),
    );
  }
}
