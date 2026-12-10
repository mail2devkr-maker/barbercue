"use client";

// Owner decision (10 Dec 2026): a few platform-admin pages are also open to named co-founders
// (see apps/backend/src/auth/delegated-access.ts). This only decides what the menu shows; the
// backend checks every request.
import { useEffect, useState } from "react";
import { Role } from "@barbercue/shared";
import { apiFetch } from "./api";

export type DelegatedAccessKey = "crmAnalytics" | "customerCredits";

let cache: { userId: string; keys: DelegatedAccessKey[] } | null = null;

/** The delegated keys the user holds; null while they are still loading for a co-founder. */
export function useDelegatedAccess(user: { id: string; roles: Role[] } | null | undefined): DelegatedAccessKey[] | null {
  const eligible = !!user && user.roles.includes(Role.CO_FOUNDER) && !user.roles.includes(Role.PLATFORM_ADMIN);
  const [keys, setKeys] = useState<DelegatedAccessKey[] | null>(() => (!eligible ? [] : cache?.userId === user?.id ? cache.keys : null));

  useEffect(() => {
    if (!eligible || !user) {
      setKeys([]);
      return;
    }
    if (cache?.userId === user.id) {
      setKeys(cache.keys);
      return;
    }
    let cancelled = false;
    apiFetch<{ keys: DelegatedAccessKey[] }>("admin/delegated-access")
      .then((res) => {
        cache = { userId: user.id, keys: res.keys ?? [] };
        if (!cancelled) setKeys(cache.keys);
      })
      .catch(() => {
        if (!cancelled) setKeys([]);
      });
    return () => {
      cancelled = true;
    };
  }, [eligible, user]);

  return keys;
}
