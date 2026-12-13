"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { StyleLookDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../../../lib/api";
import { LOOKS_PATH, lookImagePath, setLookForNextVisit } from "../../../../lib/style-looks";
import { BringBackLook } from "../../../../components/style-advisor/GoogleLookMaker";
import { LookImage } from "../../../../components/style-advisor/LookImage";
import { Button, LinkButton } from "../../../../components/ui/Button";
import styles from "../../../../components/style-advisor/style-gallery.module.css";

/**
 * My Looks (was "AI Style Gallery" until 9 Dec, when that name moved to the 49-look page at
 * /style-gallery): every look the customer saved. One tap on "Use this picture in my next
 * booking" and the salon sees it with their next booking or queue join.
 */
export default function StyleGalleryPage() {
  const [looks, setLooks] = useState<StyleLookDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<{ looks: StyleLookDto[] }>(LOOKS_PATH)
      .then((r) => setLooks(r.looks))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load your looks."));
  }, []);
  useEffect(load, [load]);

  async function act(id: string, run: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    try {
      await run();
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  const next = looks?.find((l) => l.useNext) ?? null;

  return (
    <main className={styles.page}>
      <h1 className={styles.pageTitle}>My Looks</h1>
      <p className={styles.cardText}>
        Looks you saved. Pick one for your next visit and the salon will see it when you book or join the queue.{" "}
        <Link href="/style-advisor">AI Style Advisor</Link> · <Link href="/style-gallery">AI Style Gallery</Link>
      </p>

      {next && (
        <div className={styles.savedNote} role="status">
          <p>✨ Your next booking or queue join will show the salon: <strong>{next.label ?? "your chosen look"}</strong>.</p>
          <LinkButton href="/search" variant="secondary">Book now</LinkButton>
        </div>
      )}

      {error && <p className={styles.error}>{error}</p>}

      {looks === null ? (
        <p className={styles.hint}>Loading your looks…</p>
      ) : looks.length === 0 ? (
        <p className={styles.hint}>No looks yet. Make one in the AI Style Advisor or the AI Style Gallery and tap “Show to my salon”.</p>
      ) : (
        <ul className={styles.grid}>
          {looks.map((look) => (
            <li key={look.id} className={look.useNext ? styles.tileOn : styles.tile}>
              <LookImage path={lookImagePath(look.id)} alt={look.label ?? "Saved look"} className={styles.tileImage} />
              <div className={styles.tileBody}>
                <p className={styles.tileName}>{look.label ?? "Saved look"}</p>
                {look.useNext ? (
                  <>
                    <p className={styles.badge}>For my next booking</p>
                    <Button type="button" variant="outline" disabled={busyId === look.id} onClick={() => void act(look.id, () => setLookForNextVisit(look.id, false))}>
                      Don&apos;t use
                    </Button>
                  </>
                ) : (
                  <Button type="button" variant="secondary" disabled={busyId === look.id} onClick={() => void act(look.id, () => setLookForNextVisit(look.id, true))}>
                    Use this picture in my next booking
                  </Button>
                )}
                <button
                  type="button"
                  className={styles.deleteLink}
                  disabled={busyId === look.id}
                  onClick={() => {
                    if (window.confirm("Delete this look? Salons you shared it with will no longer see it.")) {
                      void act(look.id, () => apiFetch(`${LOOKS_PATH}/${look.id}`, { method: "DELETE" }));
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <BringBackLook onSaved={load} />
    </main>
  );
}
