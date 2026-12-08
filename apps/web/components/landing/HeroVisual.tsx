"use client";

import { useEffect, useState } from "react";
import styles from "./landing.module.css";

/** Landing hero slideshow (owner, 8 Dec): FastQue's own Runway editorial photos, 1920 px WebP. */
export const HERO_SLIDES = [
  "hero-01-barber-luxury-cut",
  "hero-02-barber-editorial-chair",
  "hero-03-barber-beard-grooming",
  "hero-04-barber-editorial-wide",
  "hero-05-barber-beard-wash",
  "hero-06-salon-hair-styling",
  "hero-07-barber-fade",
  "hero-08-barber-head-massage",
  "hero-09-salon-head-massage",
  "hero-10-barber-clipper-cut",
  "hero-11-salon-bridal",
  "hero-12-salon-hair-colour",
  "hero-13-salon-facial",
  "hero-14-salon-makeup",
  "hero-15-salon-spa",
].map((name) => `/landing/hero/${name}.webp`);

export const HERO_SLIDE_MS = 6000;

/**
 * The background behind the landing headline: a slow cross-fading slideshow. On wide screens each
 * photo is shown whole (never cropped) on the right, over a blurred, darkened copy of itself that
 * fills the rest of the hero; phones use a full-bleed crop. Only the current and next photos are
 * mounted, so the page downloads one picture at a time instead of all fifteen up front.
 */
export function HeroVisual() {
  const [active, setActive] = useState(0);
  const [mounted, setMounted] = useState(1);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActive((i) => (i + 1) % HERO_SLIDES.length);
    }, HERO_SLIDE_MS);
    return () => window.clearInterval(timer);
  }, []);

  // Mount the next photo one step ahead so it is loaded before it fades in.
  useEffect(() => {
    setMounted((m) => Math.min(HERO_SLIDES.length, Math.max(m, active + 2)));
  }, [active]);

  return (
    <div className={`${styles.heroMedia} ${styles.heroMediaSlides}`} aria-hidden="true">
      {HERO_SLIDES.slice(0, mounted).map((src, i) => (
        <div key={src} className={i === active ? `${styles.heroSlide} ${styles.heroSlideOn}` : styles.heroSlide} data-testid="hero-slide">
          {/* eslint-disable-next-line @next/next/no-img-element -- decorative fill, same file as the photo */}
          <img className={styles.heroSlideFill} src={src} alt="" decoding="async" />
          {/* eslint-disable-next-line @next/next/no-img-element -- static hero photo, first one is high priority */}
          <img
            className={styles.heroSlideImg}
            src={src}
            alt=""
            width={1920}
            height={1072}
            decoding="async"
            fetchPriority={i === 0 ? "high" : "low"}
          />
        </div>
      ))}
      <div className={styles.heroScrim} />
    </div>
  );
}
