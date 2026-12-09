"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { HairstylePreviewDto, StyleAdvisorAllowanceDto } from "@barbercue/shared";
import { getAllowance, keepLookForSalon, lookError, makeLooks } from "../../lib/style-advisor-api";
import { Button, LinkButton } from "../ui/Button";
import { SalonImage } from "../ui/SalonImage";
import { PhotoPicker } from "./PhotoPicker";
import styles from "./style-advisor.module.css";

/**
 * AI Style Advisor (split from the gallery 9 Dec): the customer's photo goes to Gemini (through
 * FastQue) and comes back as 3 new hairstyles on their own face. Free looks per day; any look can
 * be shown to the salon at the next booking or queue join, or used to find a salon.
 */
export function StyleAdvisorFlow() {
  const [allowance, setAllowance] = useState<StyleAdvisorAllowanceDto | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<HairstylePreviewDto[]>([]);
  const [kept, setKept] = useState<string | null>(null);
  const [keeping, setKeeping] = useState<string | null>(null);

  useEffect(() => {
    getAllowance().then(setAllowance).catch(() => setAllowance({ available: false, freePerDay: 0, freeLeftToday: 0, advisorRunImages: 3 }));
  }, []);

  async function make() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setKept(null);
    try {
      const out = await makeLooks(file);
      setResults(out.results);
      if (allowance && typeof out.freeLeftToday === "number") setAllowance({ ...allowance, freeLeftToday: out.freeLeftToday });
    } catch (err) {
      setError(lookError(err));
    } finally {
      setBusy(false);
    }
  }

  async function keep(r: HairstylePreviewDto) {
    setKeeping(r.styleId);
    setError(null);
    try {
      await keepLookForSalon(r.previewUrl, r.styleName);
      setKept(r.styleId);
    } catch (err) {
      setError(lookError(err));
    } finally {
      setKeeping(null);
    }
  }

  if (!allowance) return <p className={styles.loadingText}>Getting the AI Style Advisor ready…</p>;

  if (!allowance.available) {
    return (
      <div className={styles.gateCard}>
        <p className={styles.gateTitle}>AI looks are paused right now</p>
        <p className={styles.gateText}>Please try again a little later. You can still browse ready looks.</p>
        <LinkButton href="/style-gallery" variant="secondary">Open AI Style Gallery</LinkButton>
      </div>
    );
  }

  const enough = allowance.freeLeftToday >= allowance.advisorRunImages;

  if (results.length > 0) {
    return (
      <div>
        <p className={styles.resultsIntro}>Your new looks, made by AI on your own photo. The real cut depends on your hair and your barber.</p>
        <div className={styles.resultsGrid}>
          {results.map((r) => (
            <div key={r.styleId} className={styles.resultCard}>
              <SalonImage url={r.previewUrl} alt={`You with a ${r.styleName}`} aspectRatio="1 / 1" rounded={0} />
              <div className={styles.resultBody}>
                <p className={styles.resultName}>{r.styleName}</p>
                {kept === r.styleId ? (
                  <p className={styles.keptNote} role="status">✓ Your salon will see this at your next visit</p>
                ) : (
                  <Button type="button" variant="secondary" disabled={keeping !== null} onClick={() => void keep(r)}>
                    {keeping === r.styleId ? "Saving…" : "Show to my salon"}
                  </Button>
                )}
                <LinkButton href={`/search?style=${encodeURIComponent(r.styleName)}`} variant="outline">Book this look</LinkButton>
              </div>
            </div>
          ))}
        </div>
        {error && <p className={styles.errorBanner}>{error}</p>}
        <div className={styles.startOverWrap}>
          <Button type="button" variant="outline" onClick={() => { setResults([]); setKept(null); }}>Make more looks</Button>
          <LinkButton href="/account/style-gallery" variant="outline">My Looks</LinkButton>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.uploadCard}>
      <PhotoPicker id="style-advisor-file" file={file} onFile={setFile} onError={setError} />
      {error && <p className={styles.errorBanner}>{error}</p>}
      <p className={styles.creditsNote}>
        Free today: <strong>{allowance.freeLeftToday}</strong> of {allowance.freePerDay} AI pictures. One go makes {allowance.advisorRunImages} looks.
      </p>
      {enough ? (
        <Button type="button" variant="secondary" onClick={() => void make()} disabled={!file || busy}>
          {busy ? "Making your looks… (about 30 seconds)" : `Make ${allowance.advisorRunImages} looks for me`}
        </Button>
      ) : (
        <p className={styles.hint}>
          {allowance.freeLeftToday > 0 ? (
            <>Only {allowance.freeLeftToday} free {allowance.freeLeftToday === 1 ? "picture" : "pictures"} left today: try single looks in the <Link href="/style-gallery">AI Style Gallery</Link>.</>
          ) : (
            <>Today&apos;s free looks are used up. Come back tomorrow for more.</>
          )}
        </p>
      )}
      <p className={styles.privacyNote}>Your photo is sent to Google Gemini only to make these looks. FastQue does not store it unless you save a look.</p>
    </div>
  );
}
