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

const looks = [
  { id: "pompadour", name: "Textured pompadour" },
  { id: "crop", name: "Textured crop" },
] as const;

const motionQuery = "(prefers-reduced-motion: reduce)";
function subscribeToMotion(callback: () => void) {
  const media = matchMedia(motionQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

export function StyleComparison() {
  const [look, setLook] = useState<(typeof looks)[number]>(looks[0]);
  const [split, setSplit] = useState(50);
  const [paused, setPaused] = useState(false);
  const portrait = useRef<HTMLDivElement>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion, () => matchMedia(motionQuery).matches, () => true,
  );
  const isAnimating = !paused && !reducedMotion;

  useEffect(() => {
    const element = portrait.current;
    if (!isAnimating || !element) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer);
      if (!entry?.isIntersecting) return;
      const startedAt = performance.now();
      timer = window.setInterval(() => {
        const phase = (performance.now() - startedAt) * Math.PI / 3700;
        setSplit(Math.round(50 + 32 * Math.sin(phase)));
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
        <Image src="/landing/original.webp" alt="Original curly hairstyle" fill sizes="(max-width: 540px) 44vw, 310px" />
        <Image src={`/landing/${look.id}.webp`} alt={look.name} fill sizes="(max-width: 540px) 44vw, 310px" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />
        <span className={css.split} style={{ left: `${split}%` }} aria-hidden="true"><span>‹ ›</span></span>
        <span className={css.before}>Before</span><span className={css.after}>After</span>
        <input className={css.scrubber} type="range" min="0" max="100" aria-label="Compare before and after hairstyle"
          value={split} onFocus={() => setPaused(true)} onChange={(event) => {
            setPaused(true);
            setSplit(Number(event.target.value));
          }} />
      </div>
      <div className={css.looks}>
        {looks.map((item) => <button key={item.id} type="button" aria-label={item.name} aria-pressed={item.id === look.id} onClick={() => setLook(item)}>
          <Image src={`/landing/${item.id}.webp`} alt="" width={44} height={44} />
        </button>)}
        {!reducedMotion && <button className={css.motionToggle} type="button" onClick={() => setPaused((value) => !value)}>
          {isAnimating ? "Pause" : "Play"}
        </button>}
      </div>
    </div>
  );
}
