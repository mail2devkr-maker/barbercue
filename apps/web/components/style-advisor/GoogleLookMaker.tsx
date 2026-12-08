"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { HAIRSTYLE_CATALOG, type StyleLookDto } from "@barbercue/shared";
import { ApiError } from "../../lib/api";
import {
  BEARD_STYLES,
  copyPhotoToClipboard,
  copyTextToClipboard,
  googleAiModeUrl,
  googleLookPrompt,
  googleNextLookPrompt,
  imageFromPaste,
  readClipboardImage,
  saveLook,
  setLookForNextVisit,
  toPngBlob,
  type LookKind,
} from "../../lib/style-looks";
import { Button } from "../ui/Button";
import styles from "./style-gallery.module.css";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const HAIR = HAIRSTYLE_CATALOG.map((s) => s.name);

/**
 * Step 1: the customer's photo + one style -> "Generate with Google Nano Banana". Their own
 * browser opens Google AI Mode with the prompt ready and their photo on the clipboard to paste.
 * More looks: "Copy next look" puts a one-line follow-up on the clipboard for the same Google chat
 * (Google returned no image when asked for 3 at once). FastQue's servers never send anything to Google.
 */
export function GoogleLookMaker() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [kind, setKind] = useState<LookKind>("hair");
  const [picked, setPicked] = useState<string>(HAIR[1]);
  const [opened, setOpened] = useState<null | { copied: boolean }>(null);
  const [nextCopied, setNextCopied] = useState<null | boolean>(null);
  const [error, setError] = useState<string | null>(null);
  const png = useRef<Promise<Blob> | null>(null);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const options = kind === "hair" ? HAIR : [...BEARD_STYLES];

  function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setError(null);
    setOpened(null);
    if (file && !ACCEPTED.includes(file.type)) {
      setError("Please choose a JPG, PNG or WebP photo.");
      return;
    }
    setPhoto(file);
    setPreview(file ? URL.createObjectURL(file) : null);
    // Prepared now, so the click below can put it on the clipboard without waiting.
    png.current = file ? toPngBlob(file) : null;
  }

  function switchKind(next: LookKind) {
    setKind(next);
    setPicked(next === "hair" ? HAIR[1] : BEARD_STYLES[0]);
    setNextCopied(null);
  }

  function pick(style: string) {
    setPicked(style);
    setNextCopied(null);
  }

  async function generate() {
    if (!photo || !png.current || !picked) return;
    setError(null);
    setNextCopied(null);
    // Both happen inside this click, which browsers require for the clipboard and the new tab.
    const copying = copyPhotoToClipboard(png.current);
    window.open(googleAiModeUrl(googleLookPrompt(picked, kind)), "_blank", "noopener");
    setOpened({ copied: await copying });
  }

  async function copyNextLook() {
    setNextCopied(await copyTextToClipboard(googleNextLookPrompt(picked, kind)));
  }

  return (
    <section className={styles.card} aria-labelledby="google-look-title">
      <h2 id="google-look-title" className={styles.cardTitle}>Make your look with Google Nano Banana (free)</h2>
      <p className={styles.cardText}>
        Google AI makes the pictures in your own browser. FastQue does not send your photo anywhere.
      </p>

      <input ref={inputRef} id="google-look-photo" type="file" accept={ACCEPTED.join(",")} onChange={choose} className={styles.hiddenInput} />
      <label htmlFor="google-look-photo" className={styles.pickButton}>{photo ? "Choose a different photo" : "+ Choose your photo"}</label>
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
        <img src={preview} alt="Your photo" className={styles.photoPreview} />
      )}

      <div className={styles.kindRow} role="radiogroup" aria-label="What to change">
        {(["hair", "beard"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? styles.chipOn : styles.chip} onClick={() => switchKind(k)}>
            {k === "hair" ? "Hairstyle" : "Beard"}
          </button>
        ))}
      </div>
      <p className={styles.hint}>Pick a look (Google makes one picture per look):</p>
      <div className={styles.chipRow} role="radiogroup" aria-label="Look">
        {options.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={picked === s} className={picked === s ? styles.chipOn : styles.chip} onClick={() => pick(s)}>
            {s}
          </button>
        ))}
      </div>

      {error && <p className={styles.error}>{error}</p>}
      <Button type="button" onClick={() => void generate()} disabled={!photo || !picked}>
        Generate with Google Nano Banana 2
      </Button>

      {opened && (
        <ol className={styles.steps}>
          <li>
            {opened.copied
              ? "Google AI Mode opened in a new tab and your photo is copied."
              : "Google AI Mode opened in a new tab. Your browser did not allow copying the photo, so attach it with the + button there."}
          </li>
          <li>{opened.copied ? "Paste it there (Ctrl+V, or long-press → Paste) and press Enter." : "Attach your photo and press Enter."}</li>
          <li>When the picture appears: long-press (or right-click) → <strong>Copy image</strong>, then come back here.</li>
          <li>
            Want another look? Pick it above, tap <strong>Copy next look</strong>, paste it in the same Google chat and press Enter.
          </li>
        </ol>
      )}
      {opened && (
        <div className={styles.actionRow}>
          <Button type="button" variant="outline" onClick={() => void copyNextLook()}>
            Copy next look ({picked})
          </Button>
        </div>
      )}
      {nextCopied !== null && (
        <p className={nextCopied ? styles.hint : styles.error} role="status">
          {nextCopied
            ? "Copied. Paste it in the Google chat and press Enter."
            : `Copy was blocked. In the Google chat, type: make one more picture with a ${picked} ${kind === "beard" ? "beard" : "hairstyle"}.`}
        </p>
      )}
    </section>
  );
}

/**
 * Step 2: bring a Google look back with one tap ("Paste look from Google"), or Ctrl+V anywhere on
 * the page, or upload a saved picture. Then one more tap marks it for the next booking.
 */
export function BringBackLook({ onSaved }: { onSaved?: (look: StyleLookDto) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<StyleLookDto | null>(null);
  const [label, setLabel] = useState("");

  async function save(image: Blob) {
    setBusy(true);
    setError(null);
    try {
      const look = await saveLook(image, label.trim() || null);
      setSaved(look);
      setLabel("");
      onSaved?.(look);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the picture. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // Ctrl+V / long-press Paste anywhere on the page also works.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      const image = imageFromPaste(e);
      if (image) {
        e.preventDefault();
        void save(image);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  async function pasteFromGoogle() {
    const result = await readClipboardImage();
    if ("error" in result) setError(result.error);
    else await save(result.blob);
  }

  async function useNext() {
    if (!saved) return;
    try {
      setSaved(await setLookForNextVisit(saved.id, true));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update. Please try again.");
    }
  }

  return (
    <section className={styles.card} aria-labelledby="bring-back-title">
      <h2 id="bring-back-title" className={styles.cardTitle}>Bring your look back to FastQue</h2>
      <p className={styles.cardText}>Copied a look in Google? One tap saves it to your AI Style Gallery.</p>
      <input
        className={styles.labelInput}
        value={label}
        maxLength={80}
        onChange={(e) => setLabel(e.target.value)}
        placeholder="Name this look (optional), e.g. Textured crop"
        aria-label="Look name"
      />
      <div className={styles.actionRow}>
        <Button type="button" onClick={() => void pasteFromGoogle()} disabled={busy}>
          {busy ? "Saving…" : "Paste look from Google"}
        </Button>
        <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={busy}>
          Upload a saved picture
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED.join(",")}
          className={styles.hiddenInput}
          aria-label="Upload a saved look picture"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void save(file);
          }}
        />
      </div>
      {error && <p className={styles.error}>{error}</p>}
      {saved && (
        <div className={styles.savedNote} role="status">
          {saved.useNext ? (
            <p>✅ This look will be shown to the salon at your next booking or queue join.</p>
          ) : (
            <>
              <p>✅ Saved to your AI Style Gallery.</p>
              <Button type="button" variant="secondary" onClick={() => void useNext()}>
                Use this picture in my next booking
              </Button>
            </>
          )}
          <p>
            <Link href="/account/style-gallery">Open AI Style Gallery</Link>
            {saved.useNext && (
              <>
                {" · "}
                <Link href="/search">Book now</Link>
              </>
            )}
          </p>
        </div>
      )}
    </section>
  );
}
