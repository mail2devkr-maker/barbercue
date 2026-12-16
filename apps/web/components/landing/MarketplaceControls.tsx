"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CityDto } from "@barbercue/shared";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { BoltIcon, CalendarCheckIcon } from "./icons";
import css from "./marketplace-landing.module.css";

export function MarketplaceSearch({ cities, services }: {
  cities: CityDto[];
  services: { label: string; query: string }[];
}) {
  const router = useRouter();
  return (
    <form id="landing-search" className={css.search} onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      const visit = submitter instanceof HTMLButtonElement ? submitter.value : "";
      const city = cities.find((item) => item.id === values.get("location"));
      const service = values.get("service");
      const query = new URLSearchParams();
      if (city) { query.set("city", city.slug); query.set("countryCode", city.countryCode); }
      if (typeof service === "string" && service) query.set("service", service);
      if (visit === "book" || visit === "queue") query.set("visit", visit);
      if (visit === "queue") query.set("openNow", "true");
      router.push(query.size ? `/search?${query}` : "/search");
    }}>
      <select name="location" aria-label="Location" id="landing-location">
        <option value="">All locations</option>
        {cities.map((city) => <option key={city.id} value={city.id}>{city.name}, {city.state}</option>)}
      </select>
      <select name="service" aria-label="Service">
        <option value="">All services</option>
        {services.map(({ label, query }) => <option key={query} value={query}>{label}</option>)}
      </select>
      <button className={css.cta}>Search Salons <span aria-hidden="true">→</span></button>
      <div className={css.visitActions}>
        <button type="submit" value="book" className={`${css.cta} ${css.visitButton} ${css.bookCta}`}><CalendarCheckIcon /> Book Now</button>
        <button type="submit" value="queue" className={`${css.cta} ${css.visitButton} ${css.queueCta}`}><BoltIcon /> Join Live Queue</button>
      </div>
    </form>
  );
}

/** Blend length in seconds. The next clip starts this long before the current one ends and fades in over it. */
const REEL_BLEND_SECONDS = 0.6;

/**
 * Plays the landing clips back to back so it looks like one continuous video.
 * Two stacked <video> elements: the visible one plays, the hidden one already holds the next clip (preloaded).
 * Just before the visible clip ends, the hidden one starts and fades in over it, so there is never a blank frame.
 */
export function LandingReel({ videos }: { videos: { id: string; url: string; backdrop?: string }[] }) {
  const players = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)];
  const [front, setFront] = useState(0); // which element is visible
  const [slots, setSlots] = useState<[number, number]>([0, videos.length > 1 ? 1 : 0]); // clip index held by each element
  const switching = useRef(false);
  const [paused, setPaused] = useState(false);
  // The clips are muted, short, and always have a visible Pause button. They therefore play even when the device
  // reports "reduce motion" (a Windows laptop with animations switched off reported it and showed a frozen frame
  // with no way to start it, 14 Dec 2026). The Pause button is the accessible control; it is never hidden.
  const shouldPlay = !paused;
  const many = videos.length > 1;

  useEffect(() => {
    const visible = players[front].current;
    if (!visible) return;
    if (shouldPlay) void visible.play().catch(() => undefined);
    else { visible.pause(); players[1 - front].current?.pause(); }
  }, [front, shouldPlay]); // eslint-disable-line react-hooks/exhaustive-deps

  function advance() {
    if (!many || switching.current) return;
    switching.current = true;
    const next = 1 - front;
    const incoming = players[next].current;
    if (incoming) { incoming.currentTime = 0; void incoming.play().catch(() => undefined); }
    setFront(next);
    // After the blend, park the old element on the clip after the new one so it is preloaded for the next switch.
    setTimeout(() => {
      players[front].current?.pause();
      setSlots((old) => {
        const copy: [number, number] = [old[0], old[1]];
        copy[front] = (old[next] + 1) % videos.length;
        return copy;
      });
      switching.current = false;
    }, REEL_BLEND_SECONDS * 1000 + 100);
  }

  const clipFor = (slot: number) => videos[slots[slot] % videos.length]; // safe if the list shrinks
  const first = clipFor(front);
  return (
    <div className={css.reel}>
      {first && <>
        <div aria-hidden="true" className={css.reelBackdrop}
          style={{ backgroundImage: `url(${first.backdrop ?? "/landing/fastque-salon-diorama.webp"})` }} />
        {([0, 1] as const).map((slot) => {
          const clip = clipFor(slot);
          if (!clip || (!many && slot === 1)) return null;
          const visible = slot === front;
          return (
            <video key={slot} ref={players[slot]} src={clip.url} muted playsInline preload="auto"
              className={visible ? css.reelFront : css.reelBack}
              autoPlay={visible && shouldPlay} loop={!many} aria-hidden={visible ? undefined : true}
              aria-label={visible ? "FastQue highlights" : undefined}
              onTimeUpdate={visible && many ? (event) => {
                const v = event.currentTarget;
                if (v.duration && v.duration - v.currentTime <= REEL_BLEND_SECONDS) advance();
              } : undefined}
              onEnded={visible && many ? advance : undefined} />
          );
        })}
        <button type="button" className={css.reelControl} onClick={() => setPaused((value) => !value)}>
          {paused ? "Resume motion" : "Pause motion"}
        </button>
      </>}
    </div>
  );
}

const motionQuery = "(prefers-reduced-motion: reduce)";
function subscribeToMotion(callback: () => void) {
  const media = matchMedia(motionQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

const styleExamples = [
  { service: "Textured pompadour", before: "original", after: "pompadour" },
  { service: "Salon blowout", before: "blowout-before", after: "blowout-after" },
  { service: "Warm balayage", before: "balayage-before", after: "balayage-after" },
  { service: "Layered haircut", before: "layered-cut-before", after: "layered-cut-after" },
] as const;

export function StyleComparison() {
  const [{ exampleIndex, split }, setComparison] = useState({ exampleIndex: 0, split: 0 });
  const [scrubbing, setScrubbing] = useState(false);
  const [stopped, setStopped] = useState(false);
  const elapsedRef = useRef(0); // where the timeline is, so Play resumes where Pause left it
  const portrait = useRef<HTMLDivElement>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion, () => matchMedia(motionQuery).matches, () => true,
  );
  const isAnimating = !stopped && !scrubbing && !reducedMotion;

  useEffect(() => {
    const element = portrait.current;
    if (!isAnimating || !element) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer);
      if (!entry?.isIntersecting) return;
      const startedAt = performance.now() - elapsedRef.current;
      timer = window.setInterval(() => {
        const timeline = performance.now() - startedAt;
        elapsedRef.current = timeline;
        const elapsed = timeline % 5200;
        const nextIndex = Math.floor(timeline / 5200) % styleExamples.length;
        const progress = Math.min(1, Math.max(0, (elapsed - 650) / 3300));
        const eased = progress * progress * (3 - 2 * progress);
        const nextSplit = Math.round(100 * eased);
        setComparison((current) => current.exampleIndex === nextIndex && current.split === nextSplit
          ? current
          : { exampleIndex: nextIndex, split: nextSplit });
      }, 40);
    }, { threshold: 0.35 });
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [isAnimating]);

  return (
    <div className={css.comparison}>
      <div className={css.portrait} ref={portrait}>
        {styleExamples.map((example, index) => (
          <div key={example.service} hidden={index !== exampleIndex}>
            <Image src={`/landing/${example.before}.webp`} alt={`Before the ${example.service.toLowerCase()}`}
              fill loading="eager" sizes="(max-width: 540px) 44vw, 310px" />
            <Image src={`/landing/${example.after}.webp`} alt={`After the ${example.service.toLowerCase()}`}
              fill loading="eager" sizes="(max-width: 540px) 44vw, 310px"
              style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
          </div>
        ))}
        <span className={css.split} style={{ left: `${split}%` }} aria-hidden="true"><span>‹ ›</span></span>
        {split <= 82 && <span className={css.before}>Before</span>}
        {split >= 18 && <span className={css.after}>After</span>}
        <input className={css.scrubber} type="range" min="0" max="100" aria-label="Compare before and after hairstyle"
          value={split} onFocus={() => setScrubbing(true)} onBlur={() => setScrubbing(false)}
          onPointerUp={(event) => event.currentTarget.blur()}
          onChange={(event) => {
            const nextSplit = Number(event.target.value);
            setComparison((current) => ({ ...current, split: nextSplit }));
          }} />
      </div>
      {!reducedMotion && (
        <button className={css.motionToggle} type="button" onClick={() => setStopped((value) => !value)}>
          {stopped ? "Play" : "Pause"}
        </button>
      )}
    </div>
  );
}
