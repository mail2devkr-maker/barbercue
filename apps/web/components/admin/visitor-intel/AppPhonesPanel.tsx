"use client";

import { SITE_METRICS_PATHS, type AppPhonesDto } from "@barbercue/shared";
import { useVi } from "./vi-api";

const box = { padding: 12, border: "1px solid var(--bc-border)", borderRadius: 12 } as const;
const muted = { margin: 0, color: "var(--bc-muted)", fontSize: ".85rem" } as const;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
/** The stores do not give us their numbers by themselves: read by hand in Google Play Console. */
const STORES = "Google Play Console: 117 downloads on 108 phones from September to 28 December 2026.";

/** On how many phones the FastQue app is used (owner request, 29 Dec 2026). */
export function AppPhonesPanel() {
  const res = useVi<AppPhonesDto>(`${SITE_METRICS_PATHS.siteMetrics}/${SITE_METRICS_PATHS.appPhones}`, "app-phones", { pollMs: 300_000 });
  const d = res.data;
  const most = Math.max(1, ...(d?.byDay.map((x) => x.android + x.ios) ?? []));
  return (
    <section aria-label="Phones with the FastQue app" style={{ marginTop: 16, padding: 16, border: "1px solid var(--bc-border)", borderRadius: 16 }}>
      <h3 style={{ margin: "0 0 4px" }}>Phones with the FastQue app</h3>
      <p style={{ ...muted, marginBottom: 12 }}>
        Each phone is counted once, when the app opens on it{d?.since ? `. Counted since ${day(d.since)}` : ""}. Phones that already had the app are counted the next time it is opened. An Android phone counts again if the app is installed on it again.
      </p>
      {res.error && <p role="alert">{res.error}</p>}
      {!d ? (
        !res.error && <p aria-busy="true">Loading…</p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
            {([["Android", d.android], ["iPhone", d.ios], ["New today", d.today], ["New in the last 7 days", d.week]] as const).map(([label, n]) => (
              <div key={label} style={box}>
                <div style={{ fontSize: ".8rem", color: "var(--bc-muted)" }}>{label}</div>
                <div style={{ fontSize: "1.4rem", fontWeight: 700 }}>{n}</div>
              </div>
            ))}
          </div>
          {d.android + d.ios > 0 && (
            <ol aria-label="New phones each day" style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 80, margin: "16px 0 4px", padding: 0, listStyle: "none" }}>
              {d.byDay.map((x) => {
                const n = x.android + x.ios;
                const text = `${day(x.day)}: ${x.android} Android, ${x.ios} iPhone`;
                return <li key={x.day} title={text} aria-label={text} style={{ flex: 1, minWidth: 0, height: `${Math.max(3, (n / most) * 100)}%`, borderRadius: 3, background: n ? "#be315c" : "var(--bc-border)" }} />;
              })}
            </ol>
          )}
        </>
      )}
      <p style={{ ...muted, marginTop: 12 }}>{STORES}</p>
    </section>
  );
}
