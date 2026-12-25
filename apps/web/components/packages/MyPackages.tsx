"use client";

import { useEffect, useState } from "react";
import { MY_PACKAGES_PATH, type SoldPackageDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { formatMoney } from "../owner/format";
import dash from "../customer-dashboard/dash.module.css";
import styles from "./packages.module.css";

export const PACKAGE_STATE: Record<SoldPackageDto["state"], string> = {
  ACTIVE: "Active",
  USED_UP: "All used",
  EXPIRED: "Expired",
  LEFT: "Closed early",
};

export function packageDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** One package as its customer sees it. */
export function PackageCard({ pack: p }: { pack: SoldPackageDto }) {
  return (
    <article className={dash.card}>
      <div className={dash.cardHead} style={{ flexWrap: "wrap" }}>
        <div className={dash.rowMain}>
          <h2 className={dash.rowTitle}>{p.packageName}</h2>
          <p className={dash.meta}>{p.shopName}</p>
          <p className={dash.meta}>{`Bought on ${packageDay(p.soldAt)}`}</p>
          <p className={dash.meta}>{`Valid until ${packageDay(p.expiresAt)}`}</p>
        </div>
        <div className={dash.actions}>
          <span className={`${dash.badge} ${p.state === "ACTIVE" ? dash.badgeGreen : dash.badgeAmber}`}>{PACKAGE_STATE[p.state]}</span>
          <strong className={dash.amount}>{formatMoney(p.paid, p.currency)}</strong>
        </div>
      </div>
      <ul className={styles.items}>
        {p.items.map((i) => (
          <li key={i.serviceId} className={styles.item}><span>{i.name}</span><strong>{`${i.left} of ${i.times} left`}</strong></li>
        ))}
      </ul>
      {p.uses.length > 0 && (
        <details>
          <summary>Used services</summary>
          <ul className={styles.items}>
            {p.uses.map((u) => <li key={u.id} className={styles.item}><span>{u.name}</span><span>{packageDay(u.usedAt)}</span></li>)}
          </ul>
        </details>
      )}
      {p.refundNow !== null && <p className={dash.meta}>{`If you leave now, the shop pays back ${formatMoney(p.refundNow, p.currency)}.`}</p>}
      {p.refunded !== null && <p className={dash.meta}>{`Paid back by the shop: ${formatMoney(p.refunded, p.currency)}`}</p>}
    </article>
  );
}

export function MyPackages() {
  const [items, setItems] = useState<SoldPackageDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let left = false;
    apiFetch<SoldPackageDto[]>(MY_PACKAGES_PATH)
      .then((list) => { if (!left) setItems(list); })
      .catch((err) => { if (!left) setError(err instanceof ApiError ? err.message : "Could not load your packages."); });
    return () => { left = true; };
  }, []);

  if (error) return <p role="alert" className={dash.error}>{error}</p>;
  if (!items) return <div className={dash.list} aria-busy="true"><div className={dash.skeleton} style={{ height: 120 }} /></div>;
  if (items.length === 0) {
    return (
      <div className={dash.empty}>
        <h2>You have no packages yet</h2>
        <p>Some shops sell several visits for one price. You buy a package at the shop. It appears here if you signed in with the phone number you gave the shop. The link the shop sent you on WhatsApp works too.</p>
      </div>
    );
  }
  return (
    <div className={dash.list}>
      {items.map((p) => (
        <PackageCard key={p.id} pack={p} />
      ))}
      <p className={dash.meta}>Something wrong here? Tell the shop first. If that does not help, use Issue DropBox.</p>
    </div>
  );
}
