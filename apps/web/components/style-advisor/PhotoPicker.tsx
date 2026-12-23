"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type RefObject } from "react";
import { photoProblem } from "../../lib/style-advisor-api";
import styles from "./style-advisor.module.css";

/** One photo of the customer, kept in the browser only until a look is made. */
export function PhotoPicker({ id, file, onFile, onError, disabled }: { id: string; file: File | null; onFile: (f: File | null) => void; onError: (m: string | null) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  // Shared by the gallery input and the camera input: same size/type checks, same one photo kept.
  function accept(f: File | null) {
    const problem = f ? photoProblem(f) : null;
    onError(problem);
    onFile(problem ? null : f);
    return problem;
  }
  function take(e: ChangeEvent<HTMLInputElement>, ref: RefObject<HTMLInputElement | null>) {
    if (accept(e.target.files?.[0] ?? null) && ref.current) ref.current.value = "";
  }

  // Live camera on a computer: capture="user" is ignored there (the browser just opens its file picker),
  // so on a non-touch device we open the camera ourselves with getUserMedia and take the shot from a <video>.
  const [live, setLive] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  function stopStream() { stream.current?.getTracks().forEach((tr) => tr.stop()); stream.current = null; }
  useEffect(() => stopStream, []);
  async function openCamera() {
    const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    if (touch || !navigator.mediaDevices?.getUserMedia) { camera.current?.click(); return; } // phones: native camera
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      onError(null);
      setLive(true);
    } catch {
      onError("Camera could not be opened. Allow camera access for this site, or choose a photo from the gallery.");
    }
  }
  useEffect(() => {
    if (live && video.current && stream.current) { video.current.srcObject = stream.current; void video.current.play().catch(() => {}); }
  }, [live]);
  function closeCamera() { stopStream(); setLive(false); }
  function snap() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    c.toBlob((blob) => {
      if (blob) accept(new File([blob], `live-photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
      closeCamera();
    }, "image/jpeg", 0.92);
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
      <button type="button" className={styles.chooseButton} disabled={disabled} onClick={() => void openCamera()}>📷 Take a live photo</button>
      <label htmlFor={id} className={styles.chooseButton}>{file ? "Change photo" : "+ Choose from gallery"}</label>
      {live ? (
        <div className={styles.cameraOverlay} role="dialog" aria-modal="true" aria-label="Take a live photo">
          <div className={styles.cameraBox}>
            <video ref={video} className={styles.cameraVideo} autoPlay playsInline muted />
            <div className={styles.cameraActions}>
              <button type="button" className={styles.chooseButton} onClick={snap}>📸 Capture</button>
              <button type="button" className={styles.chooseButton} onClick={closeCamera}>Cancel</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
