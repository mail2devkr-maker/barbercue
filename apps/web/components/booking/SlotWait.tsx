"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { SLOT_WAITS_PATH, type SlotWaitDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { Button } from "../ui/Button";
import styles from "./booking.module.css";

/** "Tell me when a time opens": below the times of a day that has booked ones. */
export function SlotWait({ salonId, date, serviceIds, staffId, full, signedIn }: {
  salonId: string;
  date: string;
  serviceIds: string[];
  staffId: string | null;
  /** Nothing is free on this day. */
  full: boolean;
  signedIn: boolean;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const [waits, setWaits] = useState<SlotWaitDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!signedIn) return undefined;
    let left = false;
    apiFetch<SlotWaitDto[]>(`${SLOT_WAITS_PATH}?salonId=${salonId}`)
      .then((list) => { if (!left) setWaits(list); })
      .catch(() => undefined);
    return () => { left = true; };
  }, [salonId, signedIn]);

  const same = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));
  // Another service or barber than before is a new wish: asking again replaces the old one for this day.
  const mine = waits.find((w) => w.date === date && w.staffId === staffId && same(w.serviceIds, serviceIds));

  async function run(work: () => Promise<SlotWaitDto[]>) {
    setBusy(true);
    setError(null);
    try {
      setWaits(await work());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That did not work. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  // Back from signing in, the page opens on the same services, barber and day.
  const back = new URLSearchParams(search?.toString());
  back.set("serviceId", serviceIds.join(","));
  back.set("date", date);
  if (staffId) back.set("staffId", staffId);
  else back.delete("staffId");

  const others = waits.filter((w) => w.date !== date);
  const join = () => run(async () => [...others, await apiFetch<SlotWaitDto>(SLOT_WAITS_PATH, {
    method: "POST",
    body: JSON.stringify({ salonId, date, serviceIds, ...(staffId ? { staffId } : {}) }),
  })]);
  const leave = (id: string) => run(async () => {
    await apiFetch<void>(`${SLOT_WAITS_PATH}/${id}`, { method: "DELETE" });
    return others;
  });

  return (
    <section className={styles.stepCard}>
      <h2 className={styles.stepHeading}>{mine ? "You are on the list" : full ? "This day is full" : "No time that suits you?"}</h2>
      <p className={styles.waitText}>
        {mine
          ? "If a time opens on this day, we send you a message. The first to book gets it."
          : "If someone cancels or moves a booking on this day, we can tell you."}
      </p>
      {error && <p role="alert" className={styles.waitText}>{error}</p>}
      {mine ? (
        <Button variant="secondary" disabled={busy} onClick={() => void leave(mine.id)}>Leave the list</Button>
      ) : signedIn ? (
        <Button disabled={busy} onClick={() => void join()}>Tell me when a time opens</Button>
      ) : (
        <p className={styles.waitText}><Link href={`/login?next=${encodeURIComponent(`${pathname}?${back.toString()}`)}`}>Sign in</Link> to be told when a time opens.</p>
      )}
    </section>
  );
}
