"use client";

import { useEffect, useState } from "react";
import { apiFetchBlob } from "../../lib/api";
import { salonLookImagePath } from "../../lib/style-looks";
import styles from "./style-gallery.module.css";

/**
 * A private look picture: fetched with the signed-in session and shown from a temporary object URL
 * (the bytes are never put in a link that could be shared).
 */
export function LookImage({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setFailed(false);
    apiFetchBlob(path)
      .then(({ blob }) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  if (failed) return <div className={`${styles.imageMissing} ${className ?? ""}`}>Picture not available</div>;
  if (!url) return <div className={`${styles.imageLoading} ${className ?? ""}`} aria-busy="true" />;
  // eslint-disable-next-line @next/next/no-img-element -- private object URL, not an optimizable remote asset
  return <img src={url} alt={alt} className={className} />;
}

/** The salon's view of the look a customer chose for this visit (booking or Live Queue card). */
export function SalonLookThumb({ salonId, lookId }: { salonId: string; lookId: string }) {
  const [open, setOpen] = useState(false);
  const path = salonLookImagePath(salonId, lookId);
  return (
    <div className={styles.salonLook}>
      <button type="button" className={styles.salonLookButton} onClick={() => setOpen(true)} aria-label="Open the customer's chosen look">
        <LookImage path={path} alt="Customer's chosen look" className={styles.salonLookThumb} />
        <span>Customer&apos;s look ✨</span>
      </button>
      {open && (
        <div className={styles.lightbox} role="dialog" aria-modal="true" aria-label="Customer's chosen look">
          <LookImage path={path} alt="Customer's chosen look" className={styles.lightboxImage} />
          <button type="button" className={styles.lightboxClose} onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </div>
  );
}
