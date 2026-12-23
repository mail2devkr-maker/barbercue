"use client";

import { useEffect, useRef, useState } from "react";
import { DASHBOARD_PATHS, SALON_VIDEO_UPLOAD, type SalonVideoDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { Button } from "../ui/Button";
import { fileLabelStyle, visuallyHiddenInput } from "./ShopPhotoManager";
import styles from "./dashboard.module.css";

const { maxPerSalon, maxTotalBytes, allowedExtensions, accept } = SALON_VIDEO_UPLOAD;
const MAX_MB = maxTotalBytes / (1024 * 1024);

/** Rounded up, so a file that is a little over the limit never reads as exactly the limit. */
const mb = (bytes: number) => (Math.ceil((bytes / (1024 * 1024)) * 100) / 100).toFixed(2);

/** A courtesy check before uploading; the server checks the real content and the limits again. */
function problemWith(file: File, usedBytes: number): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!(allowedExtensions as readonly string[]).includes(extension)) {
    return "That file is not a supported video. Please choose an MP4, MOV or WebM video.";
  }
  if (usedBytes + file.size > maxTotalBytes) {
    return usedBytes === 0
      ? `That video is ${mb(file.size)} MB. Your videos can be up to ${MAX_MB} MB in total, so please choose a shorter or smaller one.`
      : `That video is ${mb(file.size)} MB, but all your videos together can be up to ${MAX_MB} MB. Remove one or choose a smaller video.`;
  }
  return null;
}

/** Upload, preview and delete for the shop's videos: at most three, and 3 MB for all together. */
export function ShopVideoManager({ salonId }: { salonId: string }) {
  const base = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.videos}`;
  const [videos, setVideos] = useState<SalonVideoDto[] | null>(null);
  const [chosen, setChosen] = useState<{ file: File; previewUrl: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<SalonVideoDto[]>(base)
      .then((list) => {
        if (!cancelled) setVideos(list);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load your videos.");
      });
    return () => {
      cancelled = true;
    };
  }, [base]);

  useEffect(() => {
    if (!chosen) return;
    return () => URL.revokeObjectURL(chosen.previewUrl);
  }, [chosen]);

  const usedBytes = (videos ?? []).reduce((sum, v) => sum + v.sizeBytes, 0);
  const full = (videos?.length ?? 0) >= maxPerSalon;
  const canAdd = videos !== null && !full && !busy;

  function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Cleared so that choosing the same file again still fires a change event.
    e.target.value = "";
    if (!file || !canAdd) return;
    setSuccess(null);
    const problem = problemWith(file, usedBytes);
    setError(problem);
    setChosen(problem ? null : { file, previewUrl: URL.createObjectURL(file) });
  }

  async function upload() {
    if (!chosen || busy) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const form = new FormData();
      form.append("video", chosen.file);
      const created = await apiFetch<SalonVideoDto>(base, { method: "POST", body: form });
      setVideos((prev) => [...(prev ?? []), created]);
      setChosen(null);
      setSuccess("Video added.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not upload that video. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(video: SalonVideoDto) {
    if (busy || !window.confirm("Delete this video from your shop? This cannot be undone.")) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`${base}/${video.id}`, { method: "DELETE" });
      setVideos((prev) => (prev ?? []).filter((v) => v.id !== video.id));
      setSuccess("Video deleted.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete that video.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ margin: "20px 0 28px" }} aria-labelledby="shop-videos-heading">
      <h2 id="shop-videos-heading" className={styles.sectionHeading} style={{ fontSize: 15 }}>Videos</h2>
      <p className={styles.hint} style={{ marginTop: 0, marginBottom: 12 }}>
        Add up to {maxPerSalon} short videos, {MAX_MB} MB in total. MP4, MOV or WebM. For now, videos are shown only
        here in your dashboard, not on your public shop page.
      </p>

      {error && <p className={`${styles.banner} ${styles.bannerError}`} role="alert">{error}</p>}
      {success && <p className={`${styles.banner} ${styles.bannerNotice}`} role="status">{success}</p>}
      {videos === null && !error && <p className={styles.loadingText}>Loading…</p>}

      {videos && videos.length > 0 && (
        <ul className={styles.photoGrid}>
          {videos.map((video, index) => (
            <li key={video.id} className={styles.photoGridItem}>
              {/* #t: phones and some browsers otherwise show a black box until it is played. */}
              <video src={`${video.url}#t=0.1`} controls playsInline preload="metadata" aria-label={`Shop video ${index + 1}`} style={videoStyle} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 6 }}>
                <span className={styles.rowMeta}>Video {index + 1} · {mb(video.sizeBytes)} MB</span>
                <Button type="button" variant="outline" onClick={() => void remove(video)} disabled={busy} aria-label={`Delete video ${index + 1}`}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {chosen ? (
        <div style={{ marginTop: 12, maxWidth: 300 }}>
          <video src={chosen.previewUrl} controls playsInline preload="metadata" aria-label="Preview of the video you selected" style={videoStyle} />
          <p className={styles.hint} style={{ wordBreak: "break-all" }}>
            {chosen.file.name} · {mb(chosen.file.size)} MB
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
            <Button type="button" variant="secondary" onClick={() => void upload()} disabled={busy}>
              {busy ? "Uploading…" : "Upload video"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setChosen(null)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 12 }}>
          <input ref={inputRef} type="file" accept={accept} onChange={choose} style={visuallyHiddenInput} tabIndex={-1} aria-hidden="true" />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={!canAdd}
            style={{ ...fileLabelStyle, opacity: canAdd ? 1 : 0.5, cursor: canAdd ? "pointer" : "not-allowed" }}
          >
            Choose video
          </button>
        </div>
      )}
      {videos && (
        <p className={styles.hint}>
          {videos.length} of {maxPerSalon} videos added, {mb(usedBytes)} of {MAX_MB} MB used.
          {full && " Delete one to add another."}
        </p>
      )}
    </section>
  );
}

const videoStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  aspectRatio: "4 / 3",
  objectFit: "contain",
  background: "#000",
  borderRadius: "var(--bc-radius-md)",
};
