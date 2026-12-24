import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTH_PATHS,
  type AppleLoginInput,
  type AuthTokens,
  type EmployeeLoginInput,
  type GoogleLoginInput,
  type MeResponse,
  type OtpVerifyInput,
  type OwnerSignupInput,
  type StaffLoginInput,
  employeeLoginSchema,
} from '@barbercue/shared';
import { apiFetch, clearPersistedRefreshToken, getPersistedRefreshToken, persistRefreshToken, setAccessToken } from './api';
import { unregisterCurrentPushDevice } from './push-notifications';
import { isAuthorizedEmployeeSession } from './auth-routing';
import { stopField } from './field/field-tracking';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  user: MeResponse | null;
  status: AuthStatus;
  verifyCustomerOtp: (input: OtpVerifyInput) => Promise<MeResponse>;
  googleLogin: (input: GoogleLoginInput) => Promise<MeResponse>;
  appleLogin: (input: AppleLoginInput) => Promise<MeResponse>;
  // Same POST auth/staff/login endpoint web's own /owner/login and /staff/login pages call —
  // it accepts either SALON_OWNER or SALON_STAFF accounts and returns MeResponse.roles, which
  // callers use to route to the right shell. Not customer-facing; never exposed from the
  // customer login screen.
  staffLogin: (input: StaffLoginInput) => Promise<MeResponse>;
  // Employee IDs use the backend's separate EMPLOYEE audience and FIELD_EXECUTIVE role. This
  // never shares the salon staff login endpoint or accepts a role chosen by the client.
  employeeLogin: (input: EmployeeLoginInput) => Promise<MeResponse>;
  ownerSignup: (input: OwnerSignupInput) => Promise<MeResponse>;
  // Same POST auth/staff/google contract as staffLogin above, but via Google Sign-In — verified
  // server-side, restricted to accounts that already hold SALON_OWNER/SALON_STAFF (see
  // auth.service.ts's staffGoogleLogin doc comment). Never creates a user, never elevates a
  // customer-only account. Reuses the exact same GoogleOneTapSignIn flow the customer login
  // screen uses to obtain the ID token — this method only differs in which backend endpoint the
  // token is sent to.
  staffGoogleLogin: (input: GoogleLoginInput) => Promise<MeResponse>;
  staffAppleLogin: (input: AppleLoginInput) => Promise<MeResponse>;
  logout: () => Promise<void>;
  // Reloads auth/me and applies the result to state — used after a change that doesn't rotate
  // tokens (e.g. PATCH auth/language), mirroring apps/web/lib/auth-context.tsx's own refreshMe.
  refreshMe: () => Promise<void>;
  // Applies a {user, tokens} result exactly like a fresh login would. Shop registration uses this
  // to move a CUSTOMER-audience session into the genuinely new STAFF-audience one POST /salons
  // returns — there is no "upgrade this session in place" endpoint (TokenService.rotateRefreshToken
  // deliberately preserves a token's original audience forever), so this is the same
  // apply-a-fresh-session path verifyCustomerOtp/staffLogin/etc. already use internally, just
  // exposed for a non-login endpoint that also mints a session.
  applySession: (result: { user: MeResponse; tokens: AuthTokens }) => Promise<MeResponse>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function authPath(p: string): string {
  return `auth/${p}`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MeResponse | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  // A mount-time auth/me restore can finish after a login succeeds. Without a mutation version,
  // that stale null result can overwrite the authenticated state and make ordinary navigation
  // (including returning Home) look like a logout.
  const authMutationVersionRef = useRef(0);

  // fetchMe never touches state itself — callers apply the result, mirroring apps/web/lib/auth-context.tsx.
  const fetchMe = useCallback(async (): Promise<MeResponse | null> => {
    const persisted = await getPersistedRefreshToken();
    if (!persisted) return null; // skip a doomed network round-trip when there's nothing to restore
    return apiFetch<MeResponse>(authPath(AUTH_PATHS.me)).catch(() => null);
  }, []);

  // "Restore session on app restart": apiFetch('auth/me') 401s (no access token in memory yet
  // after a fresh launch), which triggers apiFetch's built-in silent-refresh-and-retry using the
  // persisted refresh token — no separate restore code path needed.
  useEffect(() => {
    let cancelled = false;
    const startedAtVersion = authMutationVersionRef.current;
    fetchMe().then((me) => {
      if (cancelled || authMutationVersionRef.current !== startedAtVersion) return;
      setUser(me);
      setStatus(me ? 'authenticated' : 'unauthenticated');
    });
    return () => {
      cancelled = true;
    };
  }, [fetchMe]);

  const refreshMe = useCallback(async () => {
    const startedAtVersion = ++authMutationVersionRef.current;
    const me = await fetchMe();
    if (authMutationVersionRef.current !== startedAtVersion) return;
    setUser(me);
    setStatus(me ? 'authenticated' : 'unauthenticated');
  }, [fetchMe]);

  const applyAuthResult = useCallback(async (result: { user: MeResponse; tokens: AuthTokens }) => {
    authMutationVersionRef.current += 1;
    setAccessToken(result.tokens.accessToken);
    await persistRefreshToken(result.tokens.refreshToken);
    setUser(result.user);
    setStatus('authenticated');
    return result.user;
  }, []);

  const verifyCustomerOtp = useCallback(
    async (input: OtpVerifyInput): Promise<MeResponse> => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.otpVerify), {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const googleLogin = useCallback(
    async (input: GoogleLoginInput): Promise<MeResponse> => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.google), {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const appleLogin = useCallback(
    async (input: AppleLoginInput): Promise<MeResponse> => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.apple), {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const ownerSignup = useCallback(
    async (input: OwnerSignupInput): Promise<MeResponse> => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.ownerSignup), {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const staffGoogleLogin = useCallback(
    async (input: GoogleLoginInput): Promise<MeResponse> => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.staffGoogle), {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const staffAppleLogin = useCallback(
    async (input: AppleLoginInput): Promise<MeResponse> => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.staffApple), {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const staffLogin = useCallback(
    async (input: StaffLoginInput): Promise<MeResponse> => {
      // twoFactorRequired is always false in V1 (reserved for a future admin-style TOTP step on
      // staff/owner accounts — see auth.service.ts) — every successful call already returns full
      // tokens, so there is nothing else to branch on here.
      const result = await apiFetch<{
        user: MeResponse;
        tokens: AuthTokens;
        twoFactorRequired: boolean;
      }>(authPath(AUTH_PATHS.staffLogin), {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const employeeLogin = useCallback(
    async (input: EmployeeLoginInput): Promise<MeResponse> => {
      const parsed = employeeLoginSchema.safeParse(input);
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Enter a valid Employee ID and password.');

      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.employeeLogin), {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });

      // The employee login endpoint is a distinct server-issued audience. Check both the scoped
      // role and audience before persisting refresh credentials or making the session visible to
      // the rest of the app. Never infer employee access from the requested login screen.
      if (!isAuthorizedEmployeeSession(result.user)) {
        if (result.tokens?.refreshToken) {
          try {
            await apiFetch(authPath(AUTH_PATHS.logout), {
              method: 'POST',
              body: JSON.stringify({ refreshToken: result.tokens.refreshToken }),
            });
          } catch {
            // The invalid session is never stored locally; revocation is best effort if a
            // misconfigured server returned a token with the wrong audience or role.
          }
        }
        throw new Error('Employee access could not be verified. Please try again.');
      }

      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const logout = useCallback(async () => {
    authMutationVersionRef.current += 1;
    const refreshToken = await getPersistedRefreshToken();
    try {
      // Work location stops first, whatever happens to the network calls below.
      await stopField().catch(() => undefined);
      // Push-device removal is deliberately best effort and caller-scoped. It happens while the
      // access token still exists, then never prevents an explicit logout from completing.
      await unregisterCurrentPushDevice();
      await apiFetch(authPath(AUTH_PATHS.logout), {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      });
    } finally {
      setAccessToken(null);
      await clearPersistedRefreshToken();
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      verifyCustomerOtp,
      googleLogin,
      appleLogin,
      staffLogin,
      employeeLogin,
      ownerSignup,
      staffGoogleLogin,
      staffAppleLogin,
      logout,
      refreshMe,
      applySession: applyAuthResult,
    }),
    [user, status, verifyCustomerOtp, googleLogin, appleLogin, staffLogin, employeeLogin, ownerSignup, staffGoogleLogin, staffAppleLogin, logout, refreshMe, applyAuthResult],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
