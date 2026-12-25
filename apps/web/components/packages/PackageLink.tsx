"use client";

import { useEffect, useState } from "react";
import { MY_PACKAGES_PATH, type SoldPackageDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import dash from "../customer-dashboard/dash.module.css";
import { PackageCard } from "./MyPackages";

/** The package behind the link a shop sent on WhatsApp. */
export function PackageLink({ id }: { id: string }) {
  const [pack, setPack] = useState<SoldPackageDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let left = false;
    apiFetch<SoldPackageDto>(`${MY_PACKAGES_PATH}/card/${encodeURIComponent(id)}`)
      .then((p) => { if (!left) setPack(p); })
      .catch((err) => {
        if (!left) setError(err instanceof ApiError && err.status < 500 ? "This package was not found. Ask the shop for a new link." : "Could not load your packages.");
      });
    return () => { left = true; };
  }, [id]);
  return (
    <main style={{ display: "grid", gap: 12, width: "min(640px, 100%)", margin: "0 auto", padding: "24px 16px" }}>
      <h1 className={dash.title} style={{ margin: 0 }}>Your package</h1>
      {error && <p role="alert" className={dash.error}>{error}</p>}
      {!pack && !error && <p>Loading…</p>}
      {pack && <PackageCard pack={pack} />}
      {pack && <p className={dash.meta}>Keep this link to yourself. Show it at the shop when you use a service.</p>}
    </main>
  );
}
