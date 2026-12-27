import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AI_STUDIO_PATHS } from "@barbercue/shared";
import styles from "../../../components/discovery/seo-guides.module.css";
import own from "./stories.module.css";
import { marketingAgentEnabled } from "../../../lib/dashboard-flags";
import { fetchDiscoveryOrNull } from "../../../lib/discovery-api";

export const metadata: Metadata = {
  title: "Short films for salon owners | FastQue",
  description: "Short films in Hindi, Hinglish and English about running a salon, barbershop or parlour: queues, bookings, staff and regular customers.",
  alternates: { canonical: "/salon-stories" },
};
export const dynamic = "force-dynamic";

interface Story { code: string; title: string; hook: string; language: string; seconds: number; cover: string; video: string | null; transcript: string }
const file = (token: string) => `/api/v1/${AI_STUDIO_PATHS.files}/${token}`;

/** Films a person at FastQue approved for the website. The words are here too, for people who cannot listen. */
export default async function SalonStoriesPage() {
  if (!marketingAgentEnabled()) notFound();
  const stories = (await fetchDiscoveryOrNull<Story[]>("marketing/stories", 0).catch(() => null)) ?? [];
  return (
    <main className={styles.page}>
      <header>
        <p className={styles.eyebrow}>For salon, barbershop &amp; parlour owners</p>
        <h1>Short films from the world of salons</h1>
        <p className={styles.lead}>Small stories and useful ideas for your shop. The people in them are made up.</p>
      </header>
      {!stories.length && <p>The first films are coming soon.</p>}
      <div className={own.grid}>
        {stories.map((s) => {
          const lang = s.language === "en" ? "en" : s.language === "hi" ? "hi" : "hi-Latn";
          return (
            <article key={s.code} className={own.story}>
              {/* Captions are part of the picture; the full words stand below. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s.video ? <video controls playsInline preload="none" poster={file(s.cover)} src={file(s.video)} aria-label={s.title} /> : <img src={file(s.cover)} alt={s.title} loading="lazy" />}
              <h2 lang={lang}>{s.title}</h2>
              <p lang={lang}>{s.hook}</p>
              {s.transcript && <details><summary>Read the words</summary><p lang={lang}>{s.transcript}</p></details>}
              <a href={`/go/${s.code}`} rel="nofollow">Talk to FastQue about your salon</a>
            </article>
          );
        })}
      </div>
    </main>
  );
}
