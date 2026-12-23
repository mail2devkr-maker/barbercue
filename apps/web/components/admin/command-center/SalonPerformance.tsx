"use client";

import { useState } from "react";
import { Button } from "../../ui/Button";
import { formatRangeLabel } from "../shop-activity-range";
import { ADOPTION_LABELS, formatCount, formatInr, saveCsv, shopsCsv } from "./format";
import { PeriodHeader, useOverview } from "./overview";
import styles from "../../../app/(dashboard)/dashboard/admin/command-center/command-center.module.css";

/** Dashboard > Salon performance: one row per salon with activity in the period, searchable and exportable. */
export function SalonPerformance() {
  const { current, error, loading, reload } = useOverview();
  const [search, setSearch] = useState("");

  const query = search.trim().toLowerCase();
  const shops = (current?.shops ?? []).filter((s) => !query || `${s.name} ${s.publicId} ${s.city}`.toLowerCase().includes(query));

  function downloadCsv() {
    if (current) saveCsv(shopsCsv(current), `fastque-salon-performance-${current.from}-to-${current.to}.csv`);
  }

  return (
    <main className={styles.page}>
      <PeriodHeader current={current} previousLabel="" loading={loading} onRefresh={reload}>
        <h1>Salon performance</h1>
      </PeriodHeader>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {!current && !error && <p className={styles.muted} role="status">Loading salon performance…</p>}

      {current && (
        <section className={styles.card} aria-labelledby="cc-shops">
          <div className={styles.tableHeader}>
            <div>
              <h2 id="cc-shops">Salons</h2>
              <p className={styles.muted}>
                {current.shopsTotal > current.shopsLimit
                  ? `Top ${current.shopsLimit} of ${formatCount(current.shopsTotal)} salons with activity`
                  : `${formatCount(current.shopsTotal)} salons with activity`} · most completed visits first
              </p>
            </div>
            <div className={styles.tableTools}>
              <label htmlFor="cc-search" className={styles.visuallyHidden}>Search salons</label>
              <input id="cc-search" type="search" placeholder="Search salon, ID or city" value={search} onChange={(event) => setSearch(event.target.value)} />
              <Button type="button" variant="outline" onClick={downloadCsv} disabled={current.shops.length === 0}>Export CSV</Button>
            </div>
          </div>
          <div className={styles.tableWrap}>
            <table>
              <caption className={styles.visuallyHidden}>Salon performance, {formatRangeLabel(current.from, current.to)}</caption>
              <thead>
                <tr>
                  <th scope="col">Salon</th>
                  <th scope="col">City</th>
                  <th scope="col">Adoption</th>
                  <th scope="col">Completed visits</th>
                  <th scope="col">Appointments</th>
                  <th scope="col">Walk-ins</th>
                  <th scope="col">Cancelled</th>
                  <th scope="col">No-show</th>
                  <th scope="col">Service value</th>
                </tr>
              </thead>
              <tbody>
                {shops.map((s) => (
                  <tr key={s.id}>
                    <th scope="row"><strong>{s.name}</strong><small>{s.publicId}</small></th>
                    <td>{s.city}</td>
                    <td><span className={styles.badge}>{ADOPTION_LABELS[s.adoption]}</span></td>
                    <td>{formatCount(s.completedVisits)}</td>
                    <td>{formatCount(s.appointmentsCompleted)}</td>
                    <td>{formatCount(s.walkInsServed)}</td>
                    <td>{formatCount(s.cancelled)}</td>
                    <td>{formatCount(s.noShow)}</td>
                    <td>{formatInr(s.serviceValuePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shops.length === 0 && (
            <p className={styles.empty}>
              {current.shops.length === 0 ? "No salon had appointments or walk-ins in this period." : "No salons match this search."}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
