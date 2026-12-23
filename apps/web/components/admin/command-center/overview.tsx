"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ADMIN_PATHS, type AdminExecutiveOverviewDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../../lib/api";
import { Button } from "../../ui/Button";
import { formatRangeLabel } from "../shop-activity-range";
import { useAdminFilters } from "../shell/admin-filters";
import styles from "../../../app/(dashboard)/dashboard/admin/command-center/command-center.module.css";

/** GET admin/analytics/overview for the period in the admin top bar. */
export function useOverview() {
  const { range } = useAdminFilters();
  const [data, setData] = useState<AdminExecutiveOverviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Only the newest request counts: a slower answer for an earlier period must not replace it.
  const latest = useRef(0);

  const load = useCallback(async (from: string, to: string) => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to });
      const next = await apiFetch<AdminExecutiveOverviewDto>(`${ADMIN_PATHS.admin}/${ADMIN_PATHS.analytics}/${ADMIN_PATHS.overview}?${params}`);
      if (request !== latest.current) return;
      setData(next);
      setError(null);
    } catch (requestError) {
      if (request !== latest.current) return;
      setError(requestError instanceof ApiError ? requestError.message : "Could not load the command center.");
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(range.from, range.to), 0);
    return () => window.clearTimeout(timer);
  }, [load, range]);

  // Only render numbers that belong to the range on screen.
  const current = data && data.from === range.from && data.to === range.to ? data : null;
  return {
    current,
    error,
    loading,
    reload: () => void load(range.from, range.to),
    previousLabel: current ? formatRangeLabel(current.previousFrom, current.previousTo) : "",
  };
}

/** The period on screen, when it was refreshed, and Refresh. The period itself is chosen in the admin top bar. */
export function PeriodHeader({ current, previousLabel, loading, onRefresh, children }: {
  current: AdminExecutiveOverviewDto | null;
  previousLabel: string;
  loading: boolean;
  onRefresh: () => void;
  children?: ReactNode;
}) {
  const { range } = useAdminFilters();
  return (
    <header className={styles.header}>
      <div>
        {children}
        <p className={styles.period}>
          {formatRangeLabel(range.from, range.to)}
          {current && previousLabel && <> · compared with {previousLabel}</>}
        </p>
        <p className={styles.subtitle}>
          Live data · India time (IST)
          {current && ` · refreshed ${new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(current.generatedAt))}`}
        </p>
      </div>
      <div className={styles.headerActions}>
        <Button type="button" variant="outline" onClick={onRefresh} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </Button>
      </div>
    </header>
  );
}
