"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Role, type SalonSubscriptionDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { SubscriptionPanel, subscriptionUrl } from "./SubscriptionPanel";

/**
 * Shows the payment screen in place of the dashboard when the server says the shop is locked.
 * Presentation only: the server refuses the other calls by itself. Admins are never gated.
 */
export function SubscriptionGate({ salonId, children }: { salonId: string; children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [locked, setLocked] = useState(false);
  const admin = !!user?.roles.some((r) => r === Role.PLATFORM_ADMIN || r === Role.CO_FOUNDER);

  useEffect(() => {
    if (!user || admin) return;
    let alive = true;
    apiFetch<SalonSubscriptionDto>(subscriptionUrl(salonId))
      .then((d) => alive && setLocked(d.locked))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [salonId, user, admin, pathname]);

  if (locked && !admin && !pathname?.endsWith("/subscription")) return <SubscriptionPanel salonId={salonId} />;
  return <>{children}</>;
}
