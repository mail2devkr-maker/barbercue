"use client";

import { useState } from "react";
import Link from "next/link";
import { ApiError } from "../../lib/api";
import { STYLE_CATALOG, catalogImageBlob, catalogImagePath, type CatalogStyle } from "../../lib/style-catalog";
import { saveLook, setLookForNextVisit } from "../../lib/style-looks";
import { Button } from "../ui/Button";
import styles from "./style-gallery.module.css";

type Filter = "all" | "hair" | "beard";

/**
 * FastQue Style Gallery: 49 ready looks. "Try on me" hands the look to GoogleLookMaker (the
 * customer's own photo, Google on their own device). "Show to my salon" saves the picture to the
 * customer's AI Style Gallery and marks it for the next booking / queue join.
 */
export function StyleCatalog({ onTry }: { onTry: (style: CatalogStyle) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shown = filter === "all" ? STYLE_CATALOG : STYLE_CATALOG.filter((s) => s.kind === filter);

  async function showToSalon(style: CatalogStyle) {
    setBusyId(style.id);
    setError(null);
    try {
      const look = await saveLook(await catalogImageBlob(style.id), style.name);
      await setLookForNextVisit(look.id, true);
      setDoneId(style.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save this look. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="style-catalog-title">
      <h2 id="style-catalog-title" className={styles.cardTitle}>Style Gallery ({STYLE_CATALOG.length} looks)</h2>
      <p className={styles.cardText}>
        Pick a look. Try it on your own photo with Google, or send the picture to your salon for your next visit.
      </p>
      <div className={styles.kindRow} role="radiogroup" aria-label="Show">
        {(["all", "hair", "beard"] as const).map((f) => (
          <button key={f} type="button" role="radio" aria-checked={filter === f} className={filter === f ? styles.chipOn : styles.chip} onClick={() => setFilter(f)}>
            {f === "all" ? "All" : f === "hair" ? "Hairstyles" : "Beard & moustache"}
          </button>
        ))}
      </div>
      {error && <p className={styles.error}>{error}</p>}
      <ul className={styles.catalogGrid}>
        {shown.map((s) => (
          <li key={s.id} className={doneId === s.id ? styles.tileOn : styles.tile}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small static gallery JPGs */}
            <img src={catalogImagePath(s.id)} alt={`${s.name} example`} className={styles.tileImage} loading="lazy" width={400} height={400} />
            <div className={styles.tileBody}>
              <p className={styles.tileName}>{s.name}</p>
              <p className={styles.hint}>{s.note}</p>
              <Button type="button" onClick={() => onTry(s)}>Try on me (Google)</Button>
              {doneId === s.id ? (
                <p className={styles.badge} role="status">✓ Salon will see this at your next visit</p>
              ) : (
                <Button type="button" variant="outline" onClick={() => void showToSalon(s)} disabled={busyId !== null}>
                  {busyId === s.id ? "Saving…" : "Show to my salon"}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {doneId && (
        <p className={styles.hint}>
          <Link href="/account/style-gallery">Open AI Style Gallery</Link> · <Link href="/search">Book now</Link>
        </p>
      )}
      <p className={styles.hint}>Gallery pictures are AI-made examples, not real customers.</p>
    </section>
  );
}
