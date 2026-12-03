"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  AUTH_PATHS,
  type AdminGoogleLoginInput,
  type AdminLoginInput,
  type AuthTokens,
  type GoogleLoginInput,
  type InitialPasswordInput,
  type EmployeeLoginInput,
  type MeResponse,
  type OtpRequestInput,
  type OtpVerifyInput,
  type OwnerPhoneLinkVerifyInput,
  type OwnerSignupInput,
  type StaffLoginInput,
} from "@barbercue/shared";
import { apiFetch, getAccessToken, setAccessToken, tryRefresh } from "./api";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  user: MeResponse | null;
  status: AuthStatus;
  verifyCustomerOtp: (input: OtpVerifyInput) => Promise<MeResponse>;
  requestOwnerOtp: (input: OtpRequestInput) => Promise<{ expiresInSeconds: number }>;
  verifyOwnerOtp: (input: OtpVerifyInput) => Promise<MeResponse>;
  requestOwnerPhoneLinkOtp: (input: OtpRequestInput) => Promise<{ expiresInSeconds: number }>;
  verifyOwnerPhoneLink: (input: OwnerPhoneLinkVerifyInput) => Promise<MeResponse>;
  googleLogin: (input: GoogleLoginInput) => Promise<MeResponse>;
  staffLogin: (input: StaffLoginInput) => Promise<MeResponse>;
  ownerSignup: (input: OwnerSignupInput) => Promise<MeResponse>;
  employeeLogin: (input: EmployeeLoginInput) => Promise<MeResponse>;
  staffGoogleLogin: (input: GoogleLoginInput) => Promise<MeResponse>;
  adminLogin: (input: AdminLoginInput) => Promise<MeResponse>;
  adminGoogleLogin: (input: AdminGoogleLoginInput) => Promise<MeResponse>;
  setInitialPassword: (input: InitialPasswordInput) => Promise<MeResponse>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  // Rotates the refresh token to mint a fresh access token, then reloads /auth/me. Cannot upgrade
  // a session to a NEW audience — TokenService.rotateRefreshToken deliberately preserves whatever
  // audience the token already has forever (see its own doc comment); it only re-scopes roles
  // WITHIN that audience against the DB's current state. Use applySession below for any endpoint
  // that mints a genuinely new session (a different audience), e.g. shop registration.
  refreshSession: () => Promise<void>;
  // Applies a {user, tokens} result exactly like a fresh login would — the shared endpoint for
  // any action that mints a brand-new session rather than reusing/rotating the current one. Shop
  // registration uses this to move a CUSTOMER-audience session into the STAFF-audience one its
  // response returns, since refreshSession() above can never do that upgrade itself.
  applySession: (result: { user: MeResponse; tokens: AuthTokens }) => MeResponse;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function authPath(p: string): string {
  return `auth/${p}`;
}

// Perf (3 Dec 2026): a small hint of whether this browser had a session last time, so a page load
// does not always start with a doomed /auth/me (401) -> /auth/refresh -> /auth/me chain.
//   "in"  -> refresh first, then /auth/me (2 calls instead of 3)
//   "out" -> known signed out: no auth calls at all on public pages
//   null  -> unknown (first visit after this change): the old self-healing path, then remember.
// It is only a hint, never a security decision: the server cookie stays the source of truth.
const SESSION_HINT_KEY = "fq_session_hint";
function readSessionHint(): "in" | "out" | null {
  try {
    const v = window.localStorage.getItem(SESSION_HINT_KEY);
    return v === "in" || v === "out" ? v : null;
  } catch {
    return null;
  }
}
export function writeSessionHint(v: "in" | "out"): void {
  try {
    window.localStorage.setItem(SESSION_HINT_KEY, v);
  } catch {
    /* storage blocked: fall back to the unknown path next time */
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MeResponse | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");

  // Guards the initial session-restore request against racing with an explicit auth action.
  // On a cold login page the mount-time /auth/me may still be completing its 401 -> refresh
  // fallback when a Google/password/OTP login succeeds. Without a version check that stale
  // bootstrap result can arrive last and overwrite the newly authenticated user with null,
  // which looks exactly like an automatic logout on the next Home/BarberCue navigation.
  const authMutationVersionRef = useRef(0);

  // fetchMe never touches state itself — the effect below and refreshMe() each apply the result
  // to state in their own `.then()`, which is what keeps the mount effect's setState calls
  // directly (textually) inside the effect body rather than hidden behind an external callback.
  const fetchMe = useCallback((): Promise<MeResponse | null> => {
    return apiFetch<MeResponse>(authPath(AUTH_PATHS.me)).catch(() => null);
  }, []);

  // On mount: apiFetch('auth/me') will 401 (no access token in memory yet after a page reload),
  // which triggers apiFetch's built-in silent-refresh-and-retry using the httpOnly cookie — this
  // is "restore session on app restart" for web, with no separate code path needed.
  useEffect(() => {
    let cancelled = false;
    const startedAtVersion = authMutationVersionRef.current;
    const hint = readSessionHint();
    const restore = async (): Promise<MeResponse | null> => {
      if (hint === "out" && !getAccessToken()) return null;
      if (hint === "in" && !getAccessToken()) {
        if (!(await tryRefresh())) return null;
      }
      return fetchMe();
    };
    void restore().then((me) => {
      if (cancelled || authMutationVersionRef.current !== startedAtVersion) return;
      writeSessionHint(me ? "in" : "out");
      setUser(me);
      setStatus(me ? "authenticated" : "unauthenticated");
    });
    return () => {
      cancelled = true;
    };
  }, [fetchMe]);

  const refreshMe = useCallback(async () => {
    // An explicit refresh is authoritative over any still-pending mount bootstrap.
    authMutationVersionRef.current += 1;
    const me = await fetchMe();
    writeSessionHint(me ? "in" : "out");
    setUser(me);
    setStatus(me ? "authenticated" : "unauthenticated");
  }, [fetchMe]);

  const handleAuthResult = useCallback((result: { user: MeResponse; tokens: AuthTokens }) => {
    // Invalidate any stale mount-time /auth/me before publishing the successful login state.
    authMutationVersionRef.current += 1;
    setAccessToken(result.tokens.accessToken);
    writeSessionHint("in");
    setUser(result.user);
    setStatus("authenticated");
    return result.user;
  }, []);

  const verifyCustomerOtp = useCallback(
    async (input: OtpVerifyInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.otpVerify), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const requestOwnerOtp = useCallback(
    (input: OtpRequestInput) =>
      apiFetch<{ expiresInSeconds: number }>(authPath(AUTH_PATHS.ownerOtpRequest), {
        method: "POST",
        body: JSON.stringify(input),
      }),
    [],
  );

  const verifyOwnerOtp = useCallback(
    async (input: OtpVerifyInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.ownerOtpVerify), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const requestOwnerPhoneLinkOtp = useCallback(
    (input: OtpRequestInput) =>
      apiFetch<{ expiresInSeconds: number }>(authPath(AUTH_PATHS.ownerPhoneLinkRequest), {
        method: "POST",
        body: JSON.stringify(input),
      }),
    [],
  );

  const verifyOwnerPhoneLink = useCallback(
    async (input: OwnerPhoneLinkVerifyInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.ownerPhoneLinkVerify), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const googleLogin = useCallback(
    async (input: GoogleLoginInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.google), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const staffLogin = useCallback(
    async (input: StaffLoginInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.staffLogin), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const ownerSignup = useCallback(
    async (input: OwnerSignupInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.ownerSignup), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const employeeLogin = useCallback(
    async (input: EmployeeLoginInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.employeeLogin), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const staffGoogleLogin = useCallback(
    async (input: GoogleLoginInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.staffGoogle), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const adminLogin = useCallback(
    async (input: AdminLoginInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.adminLogin), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const adminGoogleLogin = useCallback(
    async (input: AdminGoogleLoginInput) => {
      const result = await apiFetch<{ user: MeResponse; tokens: AuthTokens }>(authPath(AUTH_PATHS.adminGoogle), {
        method: "POST",
        body: JSON.stringify(input),
      });
      return handleAuthResult(result);
    },
    [handleAuthResult],
  );

  const setInitialPassword = useCallback(
    async (input: InitialPasswordInput) => {
      const me = await apiFetch<MeResponse>(authPath(AUTH_PATHS.initialPassword), {
        method: "POST",
        body: JSON.stringify(input),
      });
      setUser(me);
      return me;
    },
    [],
  );

  const refreshSession = useCallback(async () => {
    // Prevent a stale bootstrap response from winning while token rotation is in flight.
    authMutationVersionRef.current += 1;
    const tokens = await apiFetch<AuthTokens>(authPath(AUTH_PATHS.refresh), {
      method: "POST",
      body: "{}",
    });
    setAccessToken(tokens.accessToken);
    await refreshMe();
  }, [refreshMe]);

  const logout = useCallback(async () => {
    // Explicit logout is authoritative over every older session-restore request.
    authMutationVersionRef.current += 1;
    try {
      await apiFetch(authPath(AUTH_PATHS.logout), { method: "POST", body: "{}" });
    } finally {
      setAccessToken(null);
      writeSessionHint("out");
      setUser(null);
      setStatus("unauthenticated");
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      verifyCustomerOtp,
      requestOwnerOtp,
      verifyOwnerOtp,
      requestOwnerPhoneLinkOtp,
      verifyOwnerPhoneLink,
      googleLogin,
      staffLogin,
      ownerSignup,
      employeeLogin,
      staffGoogleLogin,
      adminLogin,
      adminGoogleLogin,
      setInitialPassword,
      logout,
      refreshMe,
      refreshSession,
      applySession: handleAuthResult,
    }),
    [user, status, verifyCustomerOtp, requestOwnerOtp, verifyOwnerOtp, requestOwnerPhoneLinkOtp, verifyOwnerPhoneLink, googleLogin, staffLogin, ownerSignup, employeeLogin, staffGoogleLogin, adminLogin, adminGoogleLogin, setInitialPassword, logout, refreshMe, refreshSession, handleAuthResult],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
