"use client";

import { useSyncExternalStore } from "react";
import { BrandLockup } from "../ui/BrandLockup";
import { QueueFeedbackCard } from "./QueueFeedbackCard";
import styles from "./queue.module.css";

const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/** The page a shop's "Ask for feedback" link opens. The key is after "#", so only the browser sees it. */
export function FeedbackLinkPage({ entryId }: { entryId: string }) {
  const token = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => null);
  return (
    <main className={styles.publicWrap}>
      <div className={styles.publicCard}>
        <BrandLockup compact canonicalArtwork className={styles.publicWordmark} />
        {token === null ? null : token ? (
          <QueueFeedbackCard entryId={entryId} linkToken={token} />
        ) : (
          <p className={styles.ticketDetail} role="alert">This feedback link is incomplete. Please open it again from the message.</p>
        )}
      </div>
    </main>
  );
}
