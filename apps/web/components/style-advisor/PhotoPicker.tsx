"use client";

import { useEffect, useMemo, useRef, type ChangeEvent, type RefObject } from "react";
import { photoProblem } from "../../lib/style-advisor-api";
import styles from "./style-advisor.module.css";

/** One photo of the customer, kept in the browser only until a look is made. */
export function PhotoPicker({ id, file, onFile, onError, disabled }: { id: string; file: File | null; onFile: (f: File | null) => void; onError: (m: string | null) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  // Shared by the gallery input and the camera input: same size/type checks, same one photo kept.
  function take(e: ChangeEvent<HTMLInputElement>, ref: RefObject<HTMLInputElement | null>) {
    const f = e.target.files?.[0] ?? null;
    const problem = f ? photoProblem(f) : null;
    onError(problem);
    onFile(problem ? null : f);
    if (problem && ref.current) ref.current.value = "";
  }
  return (
    <div className={styles.photoPicker}>
      <input
        ref={input}
        id={id}
        type="file"
        disabled={disabled}
        accept="image/jpeg,image/png,image/webp"
        className={styles.fileInputWrap}
        onChange={(e) => take(e, input)}
      />
      {/* capture="user" opens the front camera straight away on phones (a live photo); on a computer the
          browser shows its normal picker. The shot never leaves the browser until a look is made. */}
      <input
        ref={camera}
        id={`${id}-camera`}
        type="file"
        disabled={disabled}
        accept="image/*"
        capture="user"
        className={styles.fileInputWrap}
        onChange={(e) => take(e, camera)}
      />
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
        <img src={url} alt="Your photo" className={styles.previewImg} />
      ) : (
        <p className={styles.hint}>A clear, front-facing photo works best. JPEG, PNG or WebP, up to 5 MB.</p>
      )}
      <label htmlFor={`${id}-camera`} className={styles.chooseButton}>📷 Take a live photo</label>
      <label htmlFor={id} className={styles.chooseButton}>{file ? "Change photo" : "+ Choose from gallery"}</label>
    </div>
  );
}
