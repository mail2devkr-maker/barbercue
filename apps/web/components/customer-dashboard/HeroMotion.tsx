"use client";

import { useEffect, useState } from "react";
import styles from "./premium.module.css";

const POSTER = "/dashboard/hero_poster.jpg";
// v2: the old clip ended on a frozen still; a new name keeps browsers from replaying their cached copy.
const VIDEO = "/dashboard/hero_motion_v2.mp4";

/** "Good evening" -> ["Good", "evening"]; a one-word greeting keeps everything on the first line. */
export function splitGreeting(greeting: string): [string, string] {
  const space = greeting.indexOf(" ");
  return space === -1 ? [greeting, ""] : [greeting.slice(0, space), greeting.slice(space + 1)];
}

type NetworkInfo = { saveData?: boolean; effectiveType?: string };

/**
 * Video only when the connection can afford it: no data saver, no 2G.
 * Owner (6 Dec): "video is not working on web" — Windows with "Animation effects" off (a common
 * default) makes every browser report reduced motion, which hid the video for those viewers. The
 * hero clip is a short, slow, muted ambient loop, so it now plays there too; reducedMotion is kept
 * in the signature for callers but no longer blocks it.
 */
export function shouldPlayHeroVideo(
  _reducedMotion: boolean,
  connection: NetworkInfo | undefined,
): boolean {
  if (connection?.saveData) return false;
  if (connection?.effectiveType && /(^|-)2g$/.test(connection.effectiveType)) return false;
  return true;
}

/**
 * Decorative hero motion (muted, looped, inline). The poster image is always painted first, so the
 * page never waits on the video; the video is only mounted after hydration and is dropped again on
 * any load or playback error, leaving the static poster.
 * `className` replaces the dashboard's own layer box (size, position, fade) so the landing page and
 * the search page can place the same clip in their heroes (owner, 8 Dec).
 */
export function HeroMotion({ className }: { className?: string } = {}) {
  const [playVideo, setPlayVideo] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const connection = (navigator as Navigator & { connection?: NetworkInfo }).connection;
    setPlayVideo(shouldPlayHeroVideo(reduced, connection));
  }, []);

  return (
    <div className={className ?? styles.heroMedia} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- small static poster, also the fallback when video can't play */}
      <img className={styles.heroPoster} src={POSTER} alt="" width={480} height={518} decoding="async" fetchPriority="high" />
      {playVideo && (
        <video
          className={styles.heroVideo}
          src={VIDEO}
          poster={POSTER}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
          onError={() => setPlayVideo(false)}
          data-testid="hero-motion-video"
        />
      )}
    </div>
  );
}
