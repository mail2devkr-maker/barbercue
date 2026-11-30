import { lastValueFrom, of } from 'rxjs';
import type { ExecutionContext } from '@nestjs/common';
import { refreshCookieSecure, REFRESH_COOKIE_ISSUED } from '../refresh-cookie';
import { isBrowserRequest, WebRefreshTokenInterceptor, withoutRefreshToken } from './web-refresh-token.interceptor';

function ctx(headers: Record<string, string>, issued: boolean): ExecutionContext {
  const req = { headers };
  const res = { locals: issued ? { [REFRESH_COOKIE_ISSUED]: true } : {} };
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ExecutionContext;
}

const body = { user: { id: 'u1' }, tokens: { accessToken: 'a', refreshToken: 'r', expiresIn: 900 } };
const run = (headers: Record<string, string>, issued: boolean) =>
  lastValueFrom(new WebRefreshTokenInterceptor().intercept(ctx(headers, issued), { handle: () => of(body) }));

describe('WebRefreshTokenInterceptor (H1)', () => {
  it('removes the refresh token from a browser response that set the cookie', async () => {
    const out = (await run({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }, true)) as typeof body;
    expect(out.tokens).toEqual({ accessToken: 'a', expiresIn: 900 });
    expect(out.user).toEqual({ id: 'u1' });
    expect(body.tokens.refreshToken).toBe('r'); // original object untouched
  });

  it('keeps it for the mobile app (no Fetch Metadata headers)', async () => {
    expect(await run({ 'user-agent': 'okhttp/4.12.0' }, true)).toBe(body);
  });

  it('leaves responses that did not issue a cookie alone', async () => {
    expect(await run({ 'sec-fetch-site': 'same-origin' }, false)).toBe(body);
  });

  it('handles top-level refreshToken and non-object bodies', () => {
    expect(withoutRefreshToken({ refreshToken: 'x', ok: true })).toEqual({ ok: true });
    expect(withoutRefreshToken(null)).toBeNull();
    expect(withoutRefreshToken([1])).toEqual([1]);
    expect(isBrowserRequest({ headers: { 'sec-fetch-mode': 'navigate' } })).toBe(true);
    expect(isBrowserRequest({ headers: {} })).toBe(false);
  });
});

describe('refreshCookieSecure (M2)', () => {
  it('is Secure in production and plain only outside it', () => {
    expect(refreshCookieSecure({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toBe(true);
    expect(refreshCookieSecure({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)).toBe(false);
    expect(refreshCookieSecure({} as NodeJS.ProcessEnv)).toBe(false);
  });
});
