"use client";

// Owner decision (10 Dec 2026): a few platform-admin pages are also open to named co-founders
// (see apps/backend/src/auth/delegated-access.ts). This only decides what the menu shows; the
// backend checks every request.
import { useEffect, useState } from "react";
import { Role } from "@barbercue/shared";
import { apiFetch } from "./api";

export type DelegatedAccessKey = "crmAnalytics" | "customerCredits";

const NONE: DelegatedAccessKey[] = [];
let cache: { userId: string; keys: DelegatedAccessKey[] } | null = null;

/** The delegated keys the user holds; null while they are still loading for a co-founder. */
export function useDelegatedAccess(user: { id?: string; roles: Role[] } | null | undefined): DelegatedAccessKey[] | null {
  const userId = user?.id ?? null;
  const eligible = !!userId && !!user && user.roles.includes(Role.CO_FOUNDER) && !user.roles.includes(Role.PLATFORM_ADMIN);
  const cached = eligible && cache?.userId === userId ? cache.keys : null;
  const [loaded, setLoaded] = useState<{ userId: string; keys: DelegatedAccessKey[] } | null>(null);

  // Depends on the user id only (not the user object), so a re-render never refetches.
  useEffect(() => {
    if (!eligible || !userId || cache?.userId === userId) return;
    let cancelled = false;
    apiFetch<{ keys: DelegatedAccessKey[] }>("admin/delegated-access")
      .then((res) => {
        cache = { userId, keys: Array.isArray(res?.keys) ? res.keys : NONE };
        if (!cancelled) setLoaded(cache);
      })
      .catch(() => {
        if (!cancelled) setLoaded({ userId, keys: NONE });
      });
    return () => {
      cancelled = true;
    };
  }, [eligible, userId]);

  if (!eligible) return NONE;
  if (cached) return cached;
  return loaded?.userId === userId ? loaded.keys : null;
}
