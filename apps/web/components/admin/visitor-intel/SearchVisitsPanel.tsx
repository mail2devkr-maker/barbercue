"use client";

import { SITE_METRICS_PATHS, type SearchEngine, type SearchVisitsDto } from "@barbercue/shared";
import { useVi } from "./vi-api";

const ENGINE: Record<SearchEngine, string> = { GOOGLE: "Google", GOOGLE_ADS: "Google Ads", BING: "Bing", OTHER: "Other search engines" };
const box = { padding: 12, border: "1px solid var(--bc-border)", borderRadius: 12 } as const;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** How many visits come from Google and other search engines, and to which pages (owner request, 29 Dec 2026). */
export function SearchVisitsPanel() {
  const res = useVi<SearchVisitsDto>(`${SITE_METRICS_PATHS.siteMetrics}/${SITE_METRICS_PATHS.searchVisits}?days=28`, "search-visits-28", { pollMs: 300_000 });
  const d = res.data;
  const most = Math.max(1, ...(d?.byDay.map((x) => x.visits) ?? []));
  return (
    <section aria-label="Visits from Google and other search" style={{ marginTop: 16, padding: 16, border: "1px solid var(--bc-border)", borderRadius: 16 }}>
      <h3 style={{ margin: "0 0 4px" }}>Visits from Google and other search</h3>
      <p style={{ margin: "0 0 12px", color: "var(--bc-muted)", fontSize: ".85rem" }}>
        Visits that start from a search result{d?.since ? `, counted since ${day(d.since)}` : ""}. One person can visit more than once.
      </p>
      {res.error && <p role="alert">{res.error}</p>}
      {!d ? (
        !res.error && <p aria-busy="true">Loading…</p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
            {([["Today", d.today], ["Last 7 days", d.week], [`Last ${d.days} days`, d.total]] as const).map(([label, n]) => (
              <div key={label} style={box}>
                <div style={{ fontSize: ".8rem", color: "var(--bc-muted)" }}>{label}</div>
                <div style={{ fontSize: "1.4rem", fontWeight: 700 }}>{n}</div>
              </div>
            ))}
          </div>
          {d.total === 0 ? (
            <p>No visits from search counted yet.</p>
          ) : (
            <>
              <ol aria-label="Visits each day" style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 80, margin: "16px 0 4px", padding: 0, listStyle: "none" }}>
                {d.byDay.map((x) => (
                  <li key={x.day} title={`${day(x.day)}: ${x.visits}`} aria-label={`${day(x.day)}: ${x.visits}`} style={{ flex: 1, minWidth: 0, height: `${Math.max(3, (x.visits / most) * 100)}%`, borderRadius: 3, background: x.visits ? "#be315c" : "var(--bc-border)" }} />
                ))}
              </ol>
              <p style={{ margin: 0, fontSize: ".85rem" }}>{d.byEngine.map((e) => `${ENGINE[e.engine]}: ${e.visits}`).join(" · ")}</p>
              <h4 style={{ margin: "16px 0 6px" }}>Pages people open from search</h4>
              <table style={{ width: "100%", fontSize: ".85rem" }}>
                <tbody>
                  {d.pages.map((p) => (
                    <tr key={p.path}>
                      <td style={{ wordBreak: "break-all" }}>{p.path}</td>
                      <td style={{ textAlign: "right" }}>{p.visits}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </section>
  );
}
